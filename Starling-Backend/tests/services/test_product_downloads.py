
from pathlib import Path
from unittest.mock import patch, MagicMock
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent.parent.parent / ".env.local")

from services.product_downloads_repo import get_product_downloads_repo
from services.component_files_repo import get_component_files_repo

MOCK_PRODUCTS = [
    {"product_id": "Test-H274-0", "components": ["comp1", "comp2"]},
    {"product_id": "A434-0", "components": ["comp3"]},
]

MOCK_COMPONENTS = [
    {
        "componentId": "comp1",
        "file_metadata": {"folders": {"v1.0": [{"name": "file1.bin", "path": "/path/1"}]}},
    },
    {
        "componentId": "comp2",
        "file_metadata": {"folders": {"v1.0": [{"name": "file2.bin", "path": "/path/2"}]}},
    },
]


def test_get_all_products():
    repo = get_product_downloads_repo()
    with patch.object(repo, "scan_all", return_value=MOCK_PRODUCTS):
        results = repo.get_all_products()
        assert isinstance(results, list)
        assert len(results) == 2


def test_get_products_page_uses_cursor_and_search_fields():
    repo = get_product_downloads_repo()
    repo.table.scan = MagicMock(return_value={
        "Items": [{
            "product_id": "A434-0",
            "product_name": "Product A",
            "product_line": "ARC",
            "product_family": "Tools",
            "components": ["comp3"],
        }],
        "LastEvaluatedKey": {"product_id": "A434-0"},
    })
    last_key = {"product_id": "A279-0"}
    result = repo.get_products_page(limit=1, last_evaluated_key=last_key, query=" ARC ")
    assert result["items"][0]["product_id"] == "A434-0"
    assert result["last_evaluated_key"] == {"product_id": "A434-0"}
    scan_kwargs = repo.table.scan.call_args.kwargs
    assert scan_kwargs["ExclusiveStartKey"] == last_key
    assert "FilterExpression" in scan_kwargs
    assert scan_kwargs["Limit"] == 1


def test_get_products_page_projects_only_the_fields_the_list_route_uses():
    """Scans read just the five rendered attributes, filtered or not."""
    repo = get_product_downloads_repo()
    repo.table.scan = MagicMock(return_value={"Items": [{"product_id": "A1-0"}]})
    repo.get_products_page(limit=10)
    assert repo.table.scan.call_args.kwargs["ProjectionExpression"] == (
        "product_id, product_name, product_line, product_family, components"
    )
    repo.table.scan.reset_mock()
    repo.table.scan = MagicMock(return_value={"Items": [{"product_id": "A1-0"}]})
    repo.get_products_page(limit=10, query="ARC")
    assert repo.table.scan.call_args.kwargs["ProjectionExpression"] == (
        "product_id, product_name, product_line, product_family, components"
    )


def test_get_products_page_uses_exact_limit_when_unfiltered():
    repo = get_product_downloads_repo()
    repo.table.scan = MagicMock(return_value={
        "Items": [{"product_id": "A1-0"}, {"product_id": "A2-0"}],
        "LastEvaluatedKey": {"product_id": "A2-0"},
    })
    result = repo.get_products_page(limit=2)
    assert repo.table.scan.call_count == 1
    scan_kwargs = repo.table.scan.call_args.kwargs
    assert scan_kwargs["Limit"] == 2
    assert "FilterExpression" not in scan_kwargs
    assert result["last_evaluated_key"] == {"product_id": "A2-0"}

def test_get_products_page_bounds_filtered_scans_by_remaining_slots():
    repo = get_product_downloads_repo()
    repo.table.scan = MagicMock(side_effect=[
        {
            "Items": [{"product_id": "A1-0"}],
            "LastEvaluatedKey": {"product_id": "A1-0"},
        },
        {
            "Items": [{"product_id": "A2-0"}],
            "LastEvaluatedKey": {"product_id": "A2-0"},
        },
    ])
    result = repo.get_products_page(limit=2, query="A")
    assert [item["product_id"] for item in result["items"]] == ["A1-0", "A2-0"]
    assert result["last_evaluated_key"] == {"product_id": "A2-0"}
    assert repo.table.scan.call_args_list[0].kwargs["Limit"] == 2
    assert repo.table.scan.call_args_list[1].kwargs["Limit"] == 1


def test_get_products_page_scans_until_it_fills_match_limit_or_reaches_end():
    repo = get_product_downloads_repo()
    repo.table.scan = MagicMock(side_effect=[
        {
            "Items": [{"product_id": "A441-1", "product_name": "ASIP Programmer Flex"}],
            "LastEvaluatedKey": {"product_id": "J503-1"},
        },
        {
            "Items": [],
            "LastEvaluatedKey": {"product_id": "K100-0"},
        },
        {
            "Items": [{"product_id": "A441-0", "product_name": "ASIP Programmer Flex"}],
        },
    ])
    result = repo.get_products_page(limit=50, query="441")
    assert [item["product_id"] for item in result["items"]] == ["A441-1", "A441-0"]
    assert result["last_evaluated_key"] is None
    assert repo.table.scan.call_count == 3
    assert repo.table.scan.call_args_list[0].kwargs["Limit"] == 50
    assert repo.table.scan.call_args_list[1].kwargs["Limit"] == 49
    assert repo.table.scan.call_args_list[1].kwargs["ExclusiveStartKey"] == {
        "product_id": "J503-1"
    }
    assert repo.table.scan.call_args_list[2].kwargs["ExclusiveStartKey"] == {
        "product_id": "K100-0"
    }


def test_get_products_page_returns_cursor_when_match_limit_is_reached():
    repo = get_product_downloads_repo()
    repo.table.scan = MagicMock(side_effect=[
        {
            "Items": [{"product_id": "A441-1"}],
            "LastEvaluatedKey": {"product_id": "J503-1"},
        },
        {
            "Items": [{"product_id": "A441-0"}],
            "LastEvaluatedKey": {"product_id": "K100-0"},
        },
    ])
    result = repo.get_products_page(limit=2, query="441")
    assert [item["product_id"] for item in result["items"]] == ["A441-1", "A441-0"]
    assert result["last_evaluated_key"] == {"product_id": "K100-0"}
    assert repo.table.scan.call_count == 2
def test_get_products_page_matches_products_by_component_ids():
    repo = get_product_downloads_repo()
    repo.table.scan = MagicMock(return_value={"Items": [{"product_id": "A1-0"}]})
    result = repo.get_products_page(limit=10, query="Core", component_ids=["16", "24"])
    assert result["items"] == [{"product_id": "A1-0"}]
    from boto3.dynamodb.conditions import ConditionExpressionBuilder
    built = ConditionExpressionBuilder().build_expression(
        repo.table.scan.call_args.kwargs["FilterExpression"]
    )
    assert "components" in built.attribute_name_placeholders.values()
    assert {"Core", "16", "24"} <= set(built.attribute_value_placeholders.values())


def test_search_filter_also_matches_the_upper_cased_query():
    """Typing `arc` must still find values stored as `ARC` (case-sensitive contains)."""
    from boto3.dynamodb.conditions import ConditionExpressionBuilder
    repo = get_product_downloads_repo()
    expression = repo._build_search_filter("arc", component_ids=[])
    built = ConditionExpressionBuilder().build_expression(expression)
    values = set(built.attribute_value_placeholders.values())
    assert "arc" in values
    assert "ARC" in values
    # An already-upper-case query does not duplicate the conditions.
    expression = repo._build_search_filter("ARC", component_ids=[])
    built = ConditionExpressionBuilder().build_expression(expression)
    assert set(built.attribute_value_placeholders.values()) == {"ARC"}


def test_search_filter_matches_line_and_family_exactly_but_name_and_id_partially():
    from boto3.dynamodb.conditions import ConditionExpressionBuilder
    repo = get_product_downloads_repo()

    expression = repo._build_search_filter("Tools", component_ids=[])
    built = ConditionExpressionBuilder().build_expression(expression)

    assert "Tools" in set(built.attribute_value_placeholders.values())
    assert "ARC-Classic" not in set(built.attribute_value_placeholders.values())


def test_search_filter_combines_query_lmd_and_lmd_conflicts():
    from boto3.dynamodb.conditions import ConditionExpressionBuilder
    repo = get_product_downloads_repo()

    expression = repo._build_search_filter("MIPS", component_ids=[], lmd="MIPS")
    built = ConditionExpressionBuilder().build_expression(expression)
    assert len(set(built.attribute_value_placeholders.values())) == 1
    assert "-1" in built.attribute_value_placeholders.values()

    expression = repo._build_search_filter("MIPS", component_ids=[], lmd="SNPS")
    built = ConditionExpressionBuilder().build_expression(expression)
    assert "-1" in built.attribute_value_placeholders.values()
    assert "-0" in built.attribute_value_placeholders.values()


def test_find_component_ids_by_name_is_case_insensitive_live_and_projects_fields():
    comp_repo = get_component_files_repo()
    comp_repo.table.scan = MagicMock(side_effect=[
        {
            "Items": [
                {"componentId": "16", "component_friendly_name": "ARC Core"},
                {"componentId": "17", "component_friendly_name": "Other"},
            ],
            "LastEvaluatedKey": {"componentId": "17"},
        },
        {"Items": [{"componentId": "24", "component_friendly_name": "arc debug"}]},
    ])
    assert comp_repo.find_component_ids_by_name("ARC") == ["16", "24"]
    first_kwargs = comp_repo.table.scan.call_args_list[0].kwargs
    assert first_kwargs["ProjectionExpression"] == "componentId, component_friendly_name"
    assert comp_repo.table.scan.call_args_list[1].kwargs["ExclusiveStartKey"] == {"componentId": "17"}
    # Blank queries never hit the table.
    assert comp_repo.find_component_ids_by_name("  ") == []
    assert comp_repo.table.scan.call_count == 2


def test_find_component_ids_by_name_always_reads_current_data():
    comp_repo = get_component_files_repo()
    comp_repo.table.scan = MagicMock(side_effect=[
        {"Items": [{"componentId": "1", "component_friendly_name": "Old"}]},
        {"Items": [
            {"componentId": "1", "component_friendly_name": "Old"},
            {"componentId": "2", "component_friendly_name": "Old Newer"},
        ]},
    ])
    assert comp_repo.find_component_ids_by_name("old") == ["1"]
    # A component added afterwards is found by the very next search (no caching).
    assert comp_repo.find_component_ids_by_name("old") == ["1", "2"]


def test_find_component_ids_by_name_returns_all_matches():
    comp_repo = get_component_files_repo()
    comp_repo.table.scan = MagicMock(return_value={
        "Items": [
            {"componentId": str(i), "component_friendly_name": "ARC"}
            for i in range(60)
        ]
    })
    assert comp_repo.find_component_ids_by_name("arc") == [str(i) for i in range(60)]

def test_get_products_page_post_filters_when_component_ids_exceed_expression_budget():
    from services.product_downloads_repo import MAX_FILTER_COMPONENT_IDS
    repo = get_product_downloads_repo()
    large_component_ids = [str(i) for i in range(MAX_FILTER_COMPONENT_IDS + 5)]
    repo.table.scan = MagicMock(return_value={
        "Items": [
            {"product_id": "A1-0", "components": ["0"]},
            {"product_id": "A2-0", "components": ["999"]},
            {"product_id": "A3-0", "product_name": "needle", "components": []},
        ],
    })
    result = repo.get_products_page(
        limit=10,
        query="needle",
        component_ids=large_component_ids,
    )
    assert [item["product_id"] for item in result["items"]] == ["A1-0", "A3-0"]
    assert "FilterExpression" not in repo.table.scan.call_args.kwargs
    assert repo.table.scan.call_args.kwargs["Limit"] == 10


def test_get_products_page_post_filter_rejects_conflicting_lmd():
    repo = get_product_downloads_repo()
    repo.table.scan = MagicMock(return_value={
        "Items": [
            {"product_id": "MIPS-1", "components": ["1"]},
            {"product_id": "SNPS-0", "components": ["1"]},
        ],
    })
    result = repo.get_products_page(
        limit=10,
        query="MIPS",
        component_ids=["1"] * 41,
        lmd="SNPS",
    )
    assert result["items"] == []


def test_count_products_sums_all_parallel_segments():
    """Parallel segmented COUNT: one full pass, exact total across segments."""
    import threading
    repo = get_product_downloads_repo()
    # Segment 0 spans two scan pages (2 + 1); segments 1 and 2 are single-page.
    segment_counts = {0: [2, 1], 1: [10], 2: [20]}
    page_seen = {segment: 0 for segment in segment_counts}
    seen_kwargs = []
    lock = threading.Lock()
    def fake_scan(**kwargs):
        assert kwargs["Select"] == "COUNT"
        assert "FilterExpression" not in kwargs
        segment = kwargs["Segment"]
        assert kwargs["TotalSegments"] == 3
        with lock:
            page_index = page_seen[segment]
            page_seen[segment] += 1
            seen_kwargs.append(dict(kwargs))
        pages = segment_counts[segment]
        response = {"Count": pages[page_index]}
        if page_index + 1 < len(pages):
            response["LastEvaluatedKey"] = {"product_id": f"cursor-{segment}-{page_index}"}
        return response
    with patch.object(repo, "table") as table:
        table.scan.side_effect = fake_scan
        assert repo.count_products(segments=3) == 33
    # Segment 0 continued from its own cursor; others needed no follow-up page.
    segment_zero_followups = [
        kwargs for kwargs in seen_kwargs
        if kwargs["Segment"] == 0 and "ExclusiveStartKey" in kwargs
    ]
    assert segment_zero_followups == [
        {"Select": "COUNT", "Segment": 0, "TotalSegments": 3,
         "ExclusiveStartKey": {"product_id": "cursor-0-0"}}
    ]


def test_count_products_single_segment_follows_the_cursor():
    """segments=1 keeps the old sequential behaviour, cursor chained."""
    repo = get_product_downloads_repo()
    with patch.object(repo, "table") as table:
        table.scan.side_effect = [
            {"Count": 2, "LastEvaluatedKey": {"product_id": "A441-1"}},
            {"Count": 1},
        ]
        assert repo.count_products(segments=1) == 3
        assert table.scan.call_args_list[1].kwargs["ExclusiveStartKey"] == {
            "product_id": "A441-1"
        }


def test_count_products_is_live_not_cached():
    """A record added afterwards shows on the very next call (no cache)."""
    import threading
    repo = get_product_downloads_repo()
    totals = iter([3, 9])
    lock = threading.Lock()
    def fake_scan(**kwargs):
        assert kwargs["Segment"] in (0, 1)
        assert kwargs["TotalSegments"] == 2
        # Each call to count_products sums two single-page segments, so each
        # segment reports half the round's total (odd splits are fine too).
        with lock:
            return {"Count": next(totals) if kwargs["Segment"] == 0 else 0}
    with patch.object(repo, "table") as table:
        table.scan.side_effect = fake_scan
        assert repo.count_products(segments=2) == 3
        assert repo.count_products(segments=2) == 9


def test_count_products_propagates_scan_errors():
    repo = get_product_downloads_repo()
    with patch.object(repo, "table") as table:
        table.scan.side_effect = RuntimeError("DynamoDB unavailable")
        try:
            repo.count_products(segments=2)
        except RuntimeError as err:
            assert str(err) == "DynamoDB unavailable"
        else:
            raise AssertionError("count_products should propagate scan errors")
        

def test_get_downloads_by_product():
    repo = get_product_downloads_repo()
    with patch.object(repo, "get_item", return_value=MOCK_PRODUCTS[0]):
        results = repo.get_product_by_id("Test-H274-0")
        assert results is not None
        assert results["product_id"] == "Test-H274-0"
        assert "components" in results
        assert isinstance(results["components"], list)


def test_get_components_by_ids():
    """Verify component resolution from product's component IDs."""
    repo = get_product_downloads_repo()
    comp_repo = get_component_files_repo()
    with patch.object(repo, "get_item", return_value=MOCK_PRODUCTS[0]), \
         patch.object(comp_repo, "get_components_by_ids", return_value=MOCK_COMPONENTS):
        product = repo.get_product_by_id("Test-H274-0")
        assert product is not None

        component_ids = product.get("components", [])
        assert len(component_ids) > 0

        components = comp_repo.get_components_by_ids(component_ids)
        assert len(components) == len(component_ids)
        for comp in components:
            assert "componentId" in comp
            assert "file_metadata" in comp
            folders = comp["file_metadata"].get("folders", {})
            assert len(folders) > 0
            for version, files in folders.items():
                assert isinstance(files, list)
                for f in files:
                    assert "name" in f
                    assert "path" in f


def test_get_product_by_id_suffix_fallback():
    """Verify that requesting -1 falls back to -0 when only -0 is present in DB."""
    repo = get_product_downloads_repo()
    def fake_get_item(key):
        if key.get("product_id") == "Test-H274-0":
            return dict(MOCK_PRODUCTS[0])
        return None

    with patch.object(repo, "get_item", side_effect=fake_get_item):
        results = repo.get_product_by_id("Test-H274-1")
        assert results is not None
        assert results["product_id"] == "Test-H274-1"
        assert "components" in results
        assert len(results["components"]) > 0


def test_get_downloads_by_product_ids_fallback():
    """Verify batch get resolves -1 items falling back to -0 in DB."""
    repo = get_product_downloads_repo()
    def fake_batch_get(keys):
        res = []
        for k in keys:
            pid = k.get("product_id")
            if pid == "A434-0":
                res.append(dict(MOCK_PRODUCTS[1]))
            elif pid == "Test-H274-0":
                res.append(dict(MOCK_PRODUCTS[0]))
        return res

    with patch.object(repo, "batch_get_items", side_effect=fake_batch_get):
        results = repo.get_downloads_by_product_ids(["Test-H274-1", "A434-0"])
        pids = [r["product_id"] for r in results]
        assert "Test-H274-1" in pids
        assert "A434-0" in pids


def test_fetch_downloads_for_part_ids_with_fallback():
    """Verify fetch_downloads_for_part_ids returns items under requested part IDs."""
    from utils.fno_client import fetch_downloads_for_part_ids
    repo = get_product_downloads_repo()
    comp_repo = get_component_files_repo()
    def fake_batch_get(keys):
        res = []
        for k in keys:
            pid = k.get("product_id")
            if pid == "A434-0":
                res.append(dict(MOCK_PRODUCTS[1]))
            elif pid == "Test-H274-0":
                res.append(dict(MOCK_PRODUCTS[0]))
        return res

    with patch.object(repo, "batch_get_items", side_effect=fake_batch_get), \
         patch.object(comp_repo, "get_components_by_ids", return_value=MOCK_COMPONENTS):
        downloads = fetch_downloads_for_part_ids(["Test-H274-1", "A434-0"])
        assert "Test-H274-1" in downloads
        assert "A434-0" in downloads


def test_find_component_ids_by_name_supports_partial_matches():
    comp_repo = get_component_files_repo()
    comp_repo.table.scan = MagicMock(return_value={
        "Items": [
            {"componentId": "16", "component_friendly_name": "DW ARC MetaWare Debugger"},
            {"componentId": "17", "component_friendly_name": "Debounce Controller"},
        ]
    })

    assert comp_repo.find_component_ids_by_name("Debug") == ["16"]
    assert comp_repo.find_component_ids_by_name("ware") == ["16"]