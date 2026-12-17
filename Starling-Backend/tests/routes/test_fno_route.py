import pytest
from unittest.mock import MagicMock, AsyncMock, patch
from fastapi.testclient import TestClient
from application import app
from routes.fno import (
    _unwrap_val,
    _is_agent,
    _build_product_tree,
    _get_partner_groups_site_mapping,
    _build_account_tree,
)
from utils.fno_client import FNOError

client = TestClient(app)

MOCK_SESSION = {
    "email": "user@example.com",
    "name": "Test User",
    "displayName": "Test User",
    "groups": ["group-1"],
}


# ============================================================================
# Pure Helper Function Unit Tests
# ============================================================================

def test_unwrap_val():
    assert _unwrap_val({"S": "string_val"}) == "string_val"
    assert _unwrap_val({"N": "123"}) == "123"
    assert _unwrap_val({"M": {"key": {"S": "nested"}}}) == {"key": "nested"}
    assert _unwrap_val({"L": [{"S": "a"}, {"N": "1"}]}) == ["a", "1"]
    assert _unwrap_val([{"S": "list_item"}]) == ["list_item"]
    assert _unwrap_val("raw") == "raw"


def test_is_agent_variants():
    assert _is_agent({}) is False
    assert _is_agent({"accountType": " ReadOnlyAgent "}) is True
    assert _is_agent({"email": "STAFF@MIPS.COM"}) is True
    with patch("routes.fno.settings.READONLY_AGENT_GROUP_ID", "readonly-id"):
        assert _is_agent({"groups": [" READONLY-ID "]}) is True
        assert _is_agent({"groups": ["other"]}) is False


def test_build_product_tree():
    downloads = {
        "p-1": [
            {
                "product_line": "Compute",
                "product_family": "RISC-V",
                "product_name": "Core A",
                "product_id": "p-1",
            }
        ],
        "p-2": [
            {
                "product_line": "Compute",
                "product_family": "MIPS",
                "product_name": "Core B",
                "product_id": "p-2",
            }
        ],
    }
    tree = _build_product_tree(downloads)
    assert len(tree) == 1
    assert tree[0]["name"] == "Compute"
    assert len(tree[0]["family"]) == 2


def test_get_partner_groups_site_mapping():
    with patch("services.partner_groups_repo.get_partner_groups_repo") as mock_repo_getter:
        mock_repo = MagicMock()
        mock_repo.get_all_partner_groups.return_value = [
            {"siteId": "1001", "siteName": "Acme Corp"},
            {"groupName": "partner-test-sub-1002", "siteName": "Beta Ltd"},
            {"siteId": "1003", "siteName": "N/A"},  # Ignored
        ]
        mock_repo_getter.return_value = mock_repo

        mapping = _get_partner_groups_site_mapping()
        assert mapping.get("1001") == "Acme Corp"
        assert mapping.get("1002") == "Beta Ltd"
        assert "1003" not in mapping


def test_get_partner_groups_site_mapping_uses_direct_paginated_fallback():
    table = MagicMock()
    table.scan.side_effect = [
        {
            "Items": [
                {"groupName": "partner-acme-pyrenees-SITE1", "siteName": " Site One "},
                {"groupName": "partner-acme-pyrenees-SITE2", "siteName": "N/A"},
            ],
            "LastEvaluatedKey": {"pk": "page-2"},
        },
        {
            "Items": [
                {"groupName": "not-a-partner-group", "siteName": "Ignored"},
                {"siteId": "site-3", "siteName": "Site Three"},
                {"siteId": "site-4", "siteName": "  "},
            ]
        },
    ]
    with patch("services.partner_groups_repo.get_partner_groups_repo", side_effect=RuntimeError("repo unavailable")), \
         patch("boto3.resource") as resource:
        resource.return_value.Table.return_value = table
        mapping = _get_partner_groups_site_mapping()

    assert mapping == {"SITE1": "Site One", "site-3": "Site Three"}
    assert table.scan.call_args_list[1].kwargs == {"ExclusiveStartKey": {"pk": "page-2"}}


def test_get_partner_groups_site_mapping_handles_fallback_scan_failure():
    with patch("services.partner_groups_repo.get_partner_groups_repo", side_effect=RuntimeError("repo unavailable")), \
         patch("boto3.resource", side_effect=RuntimeError("ddb unavailable")):
        assert _get_partner_groups_site_mapping() == {}


def test_build_account_tree():
    user_account_ids = ["101", "102", "103"]
    all_mappings = [
        {"id": "101", "name": "Child Site", "parentId": "200"},
        {"id": "200", "name": "Parent Corp"},
        {"id": "102", "name": "Parent User Site"},
        {"id": "301", "name": "Sub Child", "parentId": "102"},
        {"id": "103", "name": "Standalone Site"},
    ]
    tree = _build_account_tree(user_account_ids, all_mappings)
    assert len(tree) >= 3
    names = [node["name"] for node in tree]
    assert any("200-Parent Corp / 101-Child Site" in n for n in names)
    assert any("102-Parent User Site / 301-Sub Child" in n for n in names)
    assert any("103-Standalone Site" in n for n in names)


# ============================================================================
# POST /api/fno/atlas/entitlement-orders
# ============================================================================

def test_atlas_entitlement_orders_validation():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION):
        # Empty payload -> 400
        res = client.post(
            "/api/fno/atlas/entitlement-orders",
            json={"accountIds": []},
            cookies={"user_session": "val"},
        )
        assert res.status_code == 400


def test_atlas_entitlement_orders_forbidden():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock) as mock_acc:
        mock_acc.return_value = ["1001", "1002"]

        # Requesting 9999 which is not authorized
        res = client.post(
            "/api/fno/atlas/entitlement-orders",
            json={"accountIds": ["9999"]},
            cookies={"user_session": "val"},
        )
        assert res.status_code == 403


def test_atlas_entitlement_orders_mips_site():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=True), \
         patch("routes.fno.get_mips_entitlements_repo") as mock_mips_ent, \
         patch("routes.fno.get_mips_products_repo") as mock_mips_prod:
        
        ent_inst = MagicMock()
        ent_inst.get_active_product_numbers_for_site.return_value = ["PN-1"]
        mock_mips_ent.return_value = ent_inst

        prod_inst = MagicMock()
        prod_inst.get_products_by_numbers.return_value = [
            {"product_id": "P-1", "product_line": "MIPS Line", "product_family": "MIPS Fam", "product_name": "MIPS Product"}
        ]
        mock_mips_prod.return_value = prod_inst

        res = client.post(
            "/api/fno/atlas/entitlement-orders",
            json={"accountIds": ["1001"]},
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        data = res.json()
        assert len(data) == 1
        assert data[0]["name"] == "MIPS Line"


def test_atlas_entitlement_orders_fno_success():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.fno.get_fno_client") as mock_fno_getter, \
         patch("routes.fno.extract_part_ids_from_entitlement_orders", return_value=["part-1"]), \
         patch("routes.fno.fetch_downloads_for_part_ids") as mock_fetch_dl:
        
        mock_fno = MagicMock()
        mock_fno.fetch_entitlement_orders = AsyncMock(return_value={"entitlementOrder": []})
        mock_fno_getter.return_value = mock_fno

        mock_fetch_dl.return_value = {
            "p-100": [{"product_line": "RISC-V", "product_family": "Fast", "product_name": "Core 100", "product_id": "p-100"}]
        }

        res = client.post(
            "/api/fno/atlas/entitlement-orders",
            json={"accountIds": ["1001"]},
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        assert len(res.json()) >= 1


def test_atlas_entitlement_orders_error_paths():
    url = "/api/fno/atlas/entitlement-orders"
    payload = {"accountIds": ["1001"]}

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION):
        blank = client.post(url, json={"accountIds": [" "]}, cookies={"user_session": "val"})
    assert blank.status_code == 400

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, side_effect=RuntimeError("Graph unavailable")):
        auth_failure = client.post(url, json=payload, cookies={"user_session": "val"})
    assert auth_failure.status_code == 502

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=True), \
         patch("routes.fno.get_mips_entitlements_repo", side_effect=RuntimeError("DynamoDB unavailable")):
        mips_failure = client.post(url, json=payload, cookies={"user_session": "val"})
    assert mips_failure.status_code == 500

    base_patches = (
        patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION),
        patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]),
        patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False),
    )
    with base_patches[0], base_patches[1], base_patches[2], \
         patch("routes.fno.get_fno_client", return_value=None):
        unconfigured = client.post(url, json=payload, cookies={"user_session": "val"})
    assert unconfigured.status_code == 500

    fno = MagicMock()
    fno.fetch_entitlement_orders = AsyncMock(side_effect=FNOError(503, "FNO unavailable"))
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.fno.get_fno_client", return_value=fno):
        fno_error = client.post(url, json=payload, cookies={"user_session": "val"})
    assert fno_error.status_code == 503

    fno.fetch_entitlement_orders = AsyncMock(side_effect=RuntimeError("network timeout"))
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.fno.get_fno_client", return_value=fno):
        network_error = client.post(url, json=payload, cookies={"user_session": "val"})
    assert network_error.status_code == 500

    fno.fetch_entitlement_orders = AsyncMock(return_value={})
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.fno.get_fno_client", return_value=fno), \
         patch("routes.fno.extract_part_ids_from_entitlement_orders", side_effect=RuntimeError("invalid payload")):
        malformed_response = client.post(url, json=payload, cookies={"user_session": "val"})
    assert malformed_response.status_code == 500


# ============================================================================
# GET /api/fno/atlas/account-ids
# ============================================================================

def test_get_fno_account_ids_empty():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=[]):
        res = client.get("/api/fno/atlas/account-ids", cookies={"user_session": "val"})
        assert res.status_code == 404


def test_get_fno_account_ids_success():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.get_siteid_name_mapping_repo") as mock_repo_getter, \
         patch("routes.fno._get_partner_groups_site_mapping", return_value={"1001": "Partner Name"}):
        
        mock_repo = MagicMock()
        mock_repo.get_mappings_for_ids_with_children.return_value = [
            {"id": "1001", "name": "Site One", "parentId": None}
        ]
        mock_repo_getter.return_value = mock_repo

        res = client.get("/api/fno/atlas/account-ids", cookies={"user_session": "val"})
        assert res.status_code == 200
        assert "accountIds" in res.json()
        assert len(res.json()["accountIds"]) >= 1


def test_get_fno_account_ids_email_empty_and_account_id_lookup():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=[]):
        empty = client.get(
            "/api/fno/atlas/account-ids?email=other%40example.com",
            cookies={"user_session": "val"},
        )
    assert empty.status_code == 200
    assert empty.json() == {"accountIds": []}

    jira = MagicMock()
    jira.get_user_account_info = AsyncMock(return_value={"emailAddress": "other@example.com"})
    mapping_repo = MagicMock()
    mapping_repo.get_mappings_for_ids_with_children.return_value = []
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_jira_client", return_value=jira), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["2001"]), \
         patch("routes.fno.get_siteid_name_mapping_repo", return_value=mapping_repo), \
         patch("routes.fno._get_partner_groups_site_mapping", return_value={"2001": "Partner Site"}):
        by_account_id = client.get(
            "/api/fno/atlas/account-ids?account_id=acc-1",
            cookies={"user_session": "val"},
        )
    assert by_account_id.status_code == 200
    assert by_account_id.json()["accountIds"][0]["name"] == "2001-Partner Site"


def test_get_fno_account_ids_mapping_failure_returns_flat_list():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.get_siteid_name_mapping_repo", side_effect=RuntimeError("database down")):
        response = client.get("/api/fno/atlas/account-ids", cookies={"user_session": "val"})
    assert response.status_code == 200
    assert response.json()["accountIds"] == [{"id": "1001", "name": "1001", "children": []}]


def test_get_fno_account_ids_account_email_resolution_and_partner_fallbacks():
    jira = MagicMock()
    jira.get_user_account_info = AsyncMock(return_value={})
    jira.get_user_account_type = AsyncMock(return_value={"emailAddress": "target@example.com"})
    mapping_repo = MagicMock()
    mapping_repo.get_mappings_for_ids_with_children.return_value = [{"id": "1001"}]
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_jira_client", return_value=jira), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.get_siteid_name_mapping_repo", return_value=mapping_repo), \
         patch("routes.fno._get_partner_groups_site_mapping", return_value={"1001": "Partner Site"}):
        response = client.get(
            "/api/fno/atlas/account-ids?account_id=account-1",
            cookies={"user_session": "val"},
        )
    assert response.status_code == 200
    assert response.json()["accountIds"][0]["name"] == "1001-Partner Site"

    jira.get_user_account_info = AsyncMock(return_value={})
    jira.get_user_account_type = AsyncMock(return_value={})
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_jira_client", return_value=jira), \
         patch("routes.fno.DynamoDbService") as dynamo_service, \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["2001"]), \
         patch("routes.fno.get_siteid_name_mapping_repo", return_value=mapping_repo), \
         patch("routes.fno._get_partner_groups_site_mapping", side_effect=RuntimeError("partner table unavailable")):
        dynamo_service.return_value.get_agent_by_account_id = AsyncMock(
            return_value={"emailAddress": "fallback@example.com"}
        )
        fallback = client.get(
            "/api/fno/atlas/account-ids?account_id=account-2",
            cookies={"user_session": "val"},
        )
    assert fallback.status_code == 200

    with patch("routes.fno.get_user_session_data", return_value={}), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]):
        missing_email = client.get("/api/fno/atlas/account-ids", cookies={"user_session": "val"})
    assert missing_email.status_code == 401

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, side_effect=RuntimeError("Graph unavailable")):
        graph_failure = client.get("/api/fno/atlas/account-ids", cookies={"user_session": "val"})
    assert graph_failure.status_code == 502


# ============================================================================
# GET /api/fno/product/{product_id}
# ============================================================================

def test_get_atlas_products_returns_product_listing_page():
    mock_repo = MagicMock()
    mock_repo.get_products_page.return_value = {
        "items": [{
            "product_id": "A279-0",
            "product_name": "DWC ARC HS34x2 CORE",
            "product_line": "ARC-Classic",
            "product_family": "HS",
            "components": ["16", "24", "50"],
        }],
        "last_evaluated_key": {"product_id": "A279-0"},
    }
    mock_component_repo = MagicMock()
    mock_component_repo.find_component_ids_by_name.return_value = ["16"]
    mock_component_repo.get_components_by_ids.return_value = [
        {"componentId": "50", "component_friendly_name": "ARC HS processor"},
        {"componentId": "16", "component_friendly_name": "ARC ARCHitect"},
        {"componentId": "24", "component_friendly_name": "ARC debug"},
    ]
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_repo), \
         patch("routes.fno.get_component_files_repo", return_value=mock_component_repo):
        response = client.get(
            "/api/fno/atlas/products?query=ARC&limit=25",
            cookies={"user_session": "valid"},
        )
    assert response.status_code == 200
    assert response.json() == {
        "success": True,
        "count": 1,
        "products": [{
            "productId": "A279-0",
            "name": "DWC ARC HS34x2 CORE",
            "productLine": "ARC-Classic",
            "productFamily": "HS",
            "componentIds": ["16", "24", "50"],
            "componentCount": 3,
            "componentsMapped": [
                {"componentId": "16", "componentName": "ARC ARCHitect"},
                {"componentId": "24", "componentName": "ARC debug"},
                {"componentId": "50", "componentName": "ARC HS processor"},
            ],
        }],
        "lastEvaluatedKey": {"product_id": "A279-0", "_component_ids": ["16"]},
    }
    mock_component_repo.get_components_by_ids.assert_called_once_with(["16", "24", "50"])
    mock_repo.get_products_page.assert_called_once_with(
        limit=25,
        last_evaluated_key=None,
        query="ARC",
        component_ids=["16"],
        lmd=None,
    )
    mock_component_repo.find_component_ids_by_name.assert_called_once_with("ARC")

def test_get_atlas_products_reuses_component_ids_from_the_cursor_on_later_pages():
    """Page 2+ must not re-scan the components table: IDs ride the cursor."""
    import json as json_module
    mock_repo = MagicMock()
    mock_repo.get_products_page.return_value = {
        "items": [],
        "last_evaluated_key": None,
    }
    mock_component_repo = MagicMock()
    last_key = json_module.dumps(
        {"product_id": "A279-0", "_component_ids": ["16", "24"]}
    )
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_repo), \
         patch("routes.fno.get_component_files_repo", return_value=mock_component_repo):
        response = client.get(
            "/api/fno/atlas/products",
            params={"query": "ARC", "limit": 25, "last_key": last_key},
            cookies={"user_session": "valid"},
        )
    assert response.status_code == 200
    mock_component_repo.find_component_ids_by_name.assert_not_called()
    mock_repo.get_products_page.assert_called_once_with(
        limit=25,
        last_evaluated_key={"product_id": "A279-0"},
        query="ARC",
        component_ids=["16", "24"],
        lmd=None,
    )

def test_get_atlas_products_embeds_an_empty_component_match_list():
    """No component matches still means 'resolved' — page 2 must not redo it."""
    import json as json_module
    mock_repo = MagicMock()
    mock_repo.get_products_page.return_value = {
        "items": [{"product_id": "A1-0", "components": []}],
        "last_evaluated_key": {"product_id": "A1-0"},
    }
    mock_component_repo = MagicMock()
    mock_component_repo.find_component_ids_by_name.return_value = []
    mock_component_repo.get_components_by_ids.return_value = []
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_repo), \
         patch("routes.fno.get_component_files_repo", return_value=mock_component_repo):
        response = client.get(
            "/api/fno/atlas/products?query=NoSuchComponentXYZ&limit=25",
            cookies={"user_session": "valid"},
        )
    assert response.status_code == 200
    assert response.json()["lastEvaluatedKey"] == {
        "product_id": "A1-0",
        "_component_ids": [],
    }

def test_get_atlas_products_propagates_component_lookup_failures():
    mock_repo = MagicMock()
    mock_component_repo = MagicMock()
    mock_component_repo.find_component_ids_by_name.side_effect = RuntimeError("components down")
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_repo), \
         patch("routes.fno.get_component_files_repo", return_value=mock_component_repo):
        response = client.get(
            "/api/fno/atlas/products?query=ARC&limit=25",
            cookies={"user_session": "valid"},
        )
    assert response.status_code == 500
    mock_repo.get_products_page.assert_not_called()
def test_get_atlas_products_passes_lmd_filter_to_the_repo():
    mock_repo = MagicMock()
    mock_repo.get_products_page.return_value = {
        "items": [],
        "last_evaluated_key": None,
    }
    mock_component_repo = MagicMock()
    mock_component_repo.find_component_ids_by_name.return_value = []
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_repo), \
         patch("routes.fno.get_component_files_repo", return_value=mock_component_repo):
        response = client.get(
            "/api/fno/atlas/products",
            params={"query": "ARC", "lmd": "MIPS", "limit": 25},
            cookies={"user_session": "valid"},
        )
    assert response.status_code == 200
    mock_repo.get_products_page.assert_called_once_with(
        limit=25,
        last_evaluated_key=None,
        query="ARC",
        component_ids=[],
        lmd="MIPS",
    )
def test_get_atlas_products_normalizes_dynamodb_typed_component_ids():
    mock_repo = MagicMock()
    mock_repo.get_products_page.return_value = {
        "items": [{
            "product_id": "A279-0",
            "product_name": "Product",
            "product_line": "ARC",
            "product_family": "HS",
            "components": {"L": [{"S": "16"}, {"S": "24"}]},
        }],
        "last_evaluated_key": None,
    }
    mock_component_repo = MagicMock()
    mock_component_repo.find_component_ids_by_name.return_value = []
    mock_component_repo.get_components_by_ids.return_value = [
        {"componentId": "16", "component_friendly_name": "ARC Core"},
        {"componentId": "24", "component_friendly_name": "ARC debug"},
    ]
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_repo), \
         patch("routes.fno.get_component_files_repo", return_value=mock_component_repo):
        response = client.get(
            "/api/fno/atlas/products?limit=25",
            cookies={"user_session": "valid"},
        )
    assert response.status_code == 200
    body = response.json()
    assert body["products"][0]["componentIds"] == ["16", "24"]
    mock_component_repo.get_components_by_ids.assert_called_once_with(["16", "24"])

def test_get_atlas_products_count_returns_live_total():
    mock_repo = MagicMock()
    mock_repo.count_products.return_value = 42
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_repo):
        response = client.get(
            "/api/fno/atlas/products/count",
            cookies={"user_session": "valid"},
        )
    assert response.status_code == 200
    assert response.json() == {"success": True, "totalCount": 42}

def test_get_atlas_products_count_requires_session_and_reports_failures():
    unauthenticated = client.get("/api/fno/atlas/products/count")
    assert unauthenticated.status_code == 401
    mock_repo = MagicMock()
    mock_repo.count_products.side_effect = RuntimeError("dynamo down")
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_repo):
        failed = client.get(
            "/api/fno/atlas/products/count",
            cookies={"user_session": "valid"},
        )
    assert failed.status_code == 500

def test_get_atlas_products_rejects_invalid_pagination_key():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION):
        response = client.get(
            "/api/fno/atlas/products?last_key=not-json",
            cookies={"user_session": "valid"},
        )
    assert response.status_code == 400


def test_get_product_detail_component():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_component_files_repo") as mock_repo_getter:
        
        mock_repo = MagicMock()
        mock_repo.get_component_by_id.return_value = {
            "componentId": "198",
            "component_description": "MIPS Utilities",
            "component_friendly_name": "MIPS License Utilities",
            "file_metadata": {
                "folders": {
                    "MIPSLMD": {
                        "v1.0": [{"name": "tool.tar.gz", "path": "tools/tool.tar.gz"}]
                    }
                }
            },
        }
        mock_repo_getter.return_value = mock_repo

        res = client.get("/api/fno/product/MIPSLMD", cookies={"user_session": "val"})
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert data["product"]["productId"] == "MIPSLMD"


def test_get_product_detail_synopsys_mips_without_components_and_failure():
    component_repo = MagicMock()
    component_repo.get_component_by_id.return_value = {
        "componentId": "195",
        "component_friendly_name": "Synopsys Component",
        "file_metadata": {"folders": {"v2": [{"path": "tools/synopsys.bin"}]}},
    }
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_component_files_repo", return_value=component_repo):
        synopsys = client.get(
            "/api/fno/product/SNYPS",
            cookies={"user_session": "val"},
        )
    assert synopsys.status_code == 200
    assert synopsys.json()["product"]["name"] == "Synopsys License Utilities"
    assert synopsys.json()["product"]["components"][0]["folders"][0]["files"][0]["name"] == "synopsys.bin"

    mips_repo = MagicMock()
    mips_repo.get_product_by_number.return_value = {
        "product_number": "PN-1",
        "components": [],
    }
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", "mock-secret"), \
         patch("routes.fno.get_mips_products_repo", return_value=mips_repo):
        no_components = client.get("/api/fno/product/PN-1", cookies={"user_session": "val"})
    assert no_components.status_code == 200
    assert no_components.json()["product"]["components"] == []

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", "mock-secret"), \
         patch("routes.fno.get_mips_products_repo", side_effect=RuntimeError("database unavailable")):
        failure = client.get("/api/fno/product/PN-2", cookies={"user_session": "val"})
    assert failure.status_code == 500


# ============================================================================
# GET /api/fno/atlas/entitlements-by-site
# ============================================================================

def test_get_entitlements_by_site():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.get_fno_client") as mock_fno_getter, \
         patch("routes.fno.extract_entitlements_from_line_items", return_value=[{"product_name": "MIPS Pro", "part_number": "MP-100", "state": "Active"}]):
        
        mock_fno = MagicMock()
        mock_fno.fetch_entitlements_by_site = AsyncMock(return_value={"entitlements": []})
        mock_fno_getter.return_value = mock_fno

        # 1. Missing siteId -> 422
        res_missing = client.get("/api/fno/atlas/entitlements-by-site", cookies={"user_session": "val"})
        assert res_missing.status_code == 422

        # 2. Forbidden siteId -> 403
        res_forbidden = client.get("/api/fno/atlas/entitlements-by-site?siteId=9999", cookies={"user_session": "val"})
        assert res_forbidden.status_code == 403

        # 3. Success -> 200
        res_ok = client.get("/api/fno/atlas/entitlements-by-site?siteId=1001", cookies={"user_session": "val"})
        assert res_ok.status_code == 200
        assert len(res_ok.json()["entitlements"]) == 1


def test_get_entitlements_by_site_mips_and_error_fallbacks():
    url = "/api/fno/atlas/entitlements-by-site"

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]):
        blank = client.get(url + "?siteId=%20", cookies={"user_session": "val"})
    assert blank.status_code == 400

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, side_effect=RuntimeError("Graph unavailable")):
        auth_failure = client.get(url + "?siteId=1001", cookies={"user_session": "val"})
    assert auth_failure.status_code == 502

    mips_repo = MagicMock()
    mips_repo.get_active_entitlements_by_site_id.return_value = [{
        "productName": "MIPS Core",
        "partNumber": "PN-1",
        "state": "Active",
        "expirationDate": "2027-01-01",
        "maintenanceSupportEndDate": "2026-01-01",
    }]
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.get_mips_entitlements_repo", return_value=mips_repo), \
         patch("routes.fno.get_fno_client") as fno_getter:
        mips_result = client.get(url + "?siteId=1001", cookies={"user_session": "val"})
    assert mips_result.status_code == 200
    assert mips_result.json()["entitlements"][0]["product_name"] == "MIPS Core"
    fno_getter.assert_not_called()

    mips_repo.get_active_entitlements_by_site_id.side_effect = RuntimeError("DynamoDB unavailable")
    fno = MagicMock()
    fno.fetch_entitlements_by_site = AsyncMock(side_effect=FNOError(404, "not found"))
    agent_session = {**MOCK_SESSION, "accountType": "atlassian"}
    with patch("routes.fno.get_user_session_data", return_value=agent_session), \
         patch("routes.fno.get_mips_entitlements_repo", return_value=mips_repo), \
         patch("routes.fno.get_fno_client", return_value=fno):
        agent_not_found = client.get(url + "?siteId=1001", cookies={"user_session": "val"})
    assert agent_not_found.status_code == 200
    assert agent_not_found.json() == {"entitlements": []}

    fno.fetch_entitlements_by_site = AsyncMock(side_effect=RuntimeError("network timeout"))
    with patch("routes.fno.get_user_session_data", return_value=agent_session), \
         patch("routes.fno.get_mips_entitlements_repo", return_value=mips_repo), \
         patch("routes.fno.get_fno_client", return_value=fno):
        agent_network_error = client.get(url + "?siteId=1001", cookies={"user_session": "val"})
    assert agent_network_error.status_code == 200
    assert agent_network_error.json() == {"entitlements": []}

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.get_mips_entitlements_repo", return_value=mips_repo), \
         patch("routes.fno.get_fno_client", return_value=fno):
        customer_network_error = client.get(url + "?siteId=1001", cookies={"user_session": "val"})
    assert customer_network_error.status_code == 500


# ============================================================================
# POST /api/fno/atlas/entitlement-orders-paginated
# ============================================================================

def test_entitlement_orders_paginated_validation_errors():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION):
        # Empty payload
        res = client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": []},
            cookies={"user_session": "val"}
        )
        assert res.status_code == 400

        # Empty string in accountIds[0]
        res = client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": ["   "]},
            cookies={"user_session": "val"}
        )
        assert res.status_code == 400


def test_entitlement_orders_paginated_authorization():
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]):
        # Unauthorized account
        res = client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": ["9999"]},
            cookies={"user_session": "val"}
        )
        assert res.status_code == 403

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, side_effect=RuntimeError("Graph down")):
        res = client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": ["1001"]},
            cookies={"user_session": "val"}
        )
        assert res.status_code == 502


def test_entitlement_orders_paginated_error_paths():
    url = "/api/fno/atlas/entitlement-orders-paginated"
    payload = {"accountIds": ["1001"]}
    ent_repo = MagicMock()
    ent_repo.get_active_product_numbers_for_site.return_value = ["PN-1"]

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=True), \
         patch("routes.fno.get_mips_entitlements_repo", return_value=ent_repo), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", None):
        missing_mips_secret = client.post(url, json=payload, cookies={"user_session": "val"})
    assert missing_mips_secret.status_code == 500

    common = (
        patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION),
        patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]),
        patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False),
    )
    with common[0], common[1], common[2], patch("routes.fno.get_fno_client", return_value=None):
        unconfigured = client.post(url, json=payload, cookies={"user_session": "val"})
    assert unconfigured.status_code == 500

    fno = MagicMock()
    fno.fetch_entitlement_orders = AsyncMock(side_effect=FNOError(503, "FNO unavailable"))
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.fno.get_fno_client", return_value=fno):
        fno_error = client.post(url, json=payload, cookies={"user_session": "val"})
    assert fno_error.status_code == 503

    fno.fetch_entitlement_orders = AsyncMock(return_value={"activatableItem": []})
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.fno.get_fno_client", return_value=fno), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", None):
        missing_response_secret = client.post(url, json=payload, cookies={"user_session": "val"})
    assert missing_response_secret.status_code == 500

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.fno.get_fno_client", return_value=fno), \
         patch("routes.fno.extract_part_ids_from_entitlement_orders", side_effect=RuntimeError("malformed response")), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", "mock-secret-key"):
        malformed_response = client.post(url, json=payload, cookies={"user_session": "val"})
    assert malformed_response.status_code == 500


def test_entitlement_orders_paginated_mips_site_success():
    mock_ent_repo = MagicMock()
    mock_ent_repo.get_active_product_numbers_for_site.return_value = ["PN-1", "PN-2"]

    mock_prod_repo = MagicMock()
    mock_prod_repo.get_products_by_numbers.return_value = [
        {"product_id": "P-1", "product_name": "MIPS I8500", "product_line": "MIPS", "product_family": "Cores"}
    ]

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=True), \
         patch("routes.fno.get_mips_entitlements_repo", return_value=mock_ent_repo), \
         patch("routes.fno.get_mips_products_repo", return_value=mock_prod_repo), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", "mock-secret-key"):

        res = client.post(
            "/api/fno/atlas/entitlement-orders-paginated?batchSize=10&pageNumber=1",
            json={"accountIds": ["1001"]},
            cookies={"user_session": "val"}
        )
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert data["hasMore"] is False
        assert "P-1" in data["products"]


def test_entitlement_orders_paginated_fno_success_with_has_more_and_daemons():
    mock_fno = MagicMock()
    # Return 3 items when batchSize is 2 -> triggers has_more
    mock_fno.fetch_entitlement_orders = AsyncMock(return_value={
        "activatableItem": [
            {"item": 1}, {"item": 2}, {"item": 3}
        ]
    })

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.fno.get_fno_client", return_value=mock_fno), \
         patch("routes.fno.extract_part_ids_from_entitlement_orders", return_value=["PART-1", "PART-0"]), \
         patch("routes.fno.fetch_downloads_for_part_ids", return_value={"p-1": [{"product_id": "p-1", "product_name": "Core 1"}]}), \
         patch("routes.fno.sort_fno_products", side_effect=lambda x: x), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", "mock-secret-key"):

        res = client.post(
            "/api/fno/atlas/entitlement-orders-paginated?batchSize=2&pageNumber=1",
            json={"accountIds": ["1001"]},
            cookies={"user_session": "val"}
        )
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert data["hasMore"] is True
        # Both -1 and -0 daemons should be added
        assert "MIPSLMD-1" in data["products"]
        assert "SNYPS-0" in data["products"]


def test_entitlement_orders_paginated_fno_error_handling():
    mock_fno = MagicMock()
    mock_fno.fetch_entitlement_orders = AsyncMock(side_effect=FNOError(status_code=404, detail="Not Found in FNO"))

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.is_mips_site_for_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.fno.get_fno_client", return_value=mock_fno):

        res = client.post(
            "/api/fno/atlas/entitlement-orders-paginated",
            json={"accountIds": ["1001"]},
            cookies={"user_session": "val"}
        )
        assert res.status_code == 404
        assert res.json()["detail"] == "Not Found in FNO"




# ============================================================================
# Additional Comprehensive Tests for routes/fno.py (get_product_detail)
# ============================================================================

def test_get_product_detail_mips_product_with_folders_files_link():
    mock_mips_prod = MagicMock()
    mock_mips_prod.get_product_by_number.return_value = {
        "product_id": "PROD-MIPS",
        "product_name": "MIPS Core",
        "product_description": "A MIPS CPU core",
        "components": ["COMP-1", "COMP-2", "COMP-3"],
    }

    mock_mips_comp = MagicMock()
    mock_mips_comp.get_components_by_ids.return_value = [
        # comp 1: folders
        {
            "componentId": "COMP-1",
            "component_friendly_name": "Core Libs",
            "file_metadata": {
                "folders": {
                    "GA": [{"name": "lib.tar", "path": "/path/lib.tar"}]
                }
            }
        },
        # comp 2: files array
        {
            "componentId": "COMP-2",
            "files": [{"name": "readme.txt", "path": "/path/readme.txt"}]
        },
        # comp 3: direct Link
        {
            "componentId": "COMP-3",
            "Link": "https://download.com/package.zip"
        }
    ]

    with patch("routes.fno.get_user_session_data", return_value={"email": "user@test.com"}), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", "secret-key"), \
         patch("routes.fno.get_mips_products_repo", return_value=mock_mips_prod), \
         patch("routes.fno.get_mips_components_repo", return_value=mock_mips_comp):

        res = client.get("/api/fno/product/PROD-MIPS", cookies={"user_session": "valid"})
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert len(data["product"]["components"]) == 3


def test_get_product_detail_downloads_repo_flow_and_not_found():
    # 1. Product downloads repo found with visible_versions
    mock_mips_prod = MagicMock()
    mock_mips_prod.get_product_by_number.return_value = None

    mock_prod_downloads = MagicMock()
    mock_prod_downloads.get_product_by_id.return_value = {
        "product_id": "PROD-DL",
        "product_name": "Downloadable Tool",
        "components": ["COMP-A"]
    }

    mock_comp_files = MagicMock()
    mock_comp_files.get_components_by_ids.return_value = [
        {
            "componentId": "COMP-A",
            "component_friendly_name": "Tool A",
            "visible_versions": ["v1"],
            "file_metadata": {
                "folders": {
                    "v1": [{"name": "v1.zip", "path": "/artifacts/v1/v1.zip"}],
                    "v2": [{"name": "v2.zip", "path": "/artifacts/v2/v2.zip"}]  # filtered out
                }
            }
        }
    ]

    with patch("routes.fno.get_user_session_data", return_value={"email": "user@test.com"}), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", "secret-key"), \
         patch("routes.fno.get_mips_products_repo", return_value=mock_mips_prod), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_prod_downloads), \
         patch("routes.fno.get_component_files_repo", return_value=mock_comp_files):

        res = client.get("/api/fno/product/PROD-DL", cookies={"user_session": "valid"})
        assert res.status_code == 200
        prod = res.json()["product"]
        comp = prod["components"][0]
        assert len(comp["folders"]) == 1
        assert comp["folders"][0]["version"] == "v1"
        assert comp["artifactPaths"] == ["/artifacts/v1"]

    # 2. Not found in either -> 404
    mock_prod_downloads.get_product_by_id.return_value = None
    with patch("routes.fno.get_user_session_data", return_value={"email": "user@test.com"}), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", "secret-key"), \
         patch("routes.fno.get_mips_products_repo", return_value=mock_mips_prod), \
         patch("routes.fno.get_product_downloads_repo", return_value=mock_prod_downloads):

        res_404 = client.get("/api/fno/product/MISSING", cookies={"user_session": "valid"})
        assert res_404.status_code == 404


def test_get_product_detail_missing_secret_and_missing_static_component():
    with patch("routes.fno.get_user_session_data", return_value={"email": "user@test.com"}), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", ""):
        missing_secret = client.get("/api/fno/product/198", cookies={"user_session": "valid"})
    assert missing_secret.status_code == 500

    with patch("routes.fno.get_user_session_data", return_value={"email": "user@test.com"}), \
         patch("routes.fno.settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY", "secret"), \
         patch("routes.fno.get_component_files_repo") as repo:
        repo.return_value.get_component_by_id.return_value = None
        missing_component = client.get("/api/fno/product/198", cookies={"user_session": "valid"})
    assert missing_component.status_code == 200
    assert missing_component.json()["product"]["components"] == []


def test_get_entitlements_by_site_mips_and_agent_fallbacks():
    mips_repo = MagicMock()
    mips_repo.get_active_entitlements_by_site_id.return_value = [
        {"ProductName": "MIPS Core", "PartNumber": "P-1", "Status": "Active"}
    ]
    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.get_mips_entitlements_repo", return_value=mips_repo):
        mips_response = client.get(
            "/api/fno/atlas/entitlements-by-site?siteId=1001",
            cookies={"user_session": "val"},
        )
    assert mips_response.status_code == 200
    assert mips_response.json()["entitlements"][0]["product_name"] == "MIPS Core"

    agent_session = {**MOCK_SESSION, "accountType": "atlassian"}
    with patch("routes.fno.get_user_session_data", return_value=agent_session), \
         patch("routes.fno.get_mips_entitlements_repo", side_effect=RuntimeError("DynamoDB down")), \
         patch("routes.fno.get_fno_client") as fno_getter:
        fno = MagicMock()
        fno.fetch_entitlements_by_site = AsyncMock(
            side_effect=FNOError(status_code=404, detail="No entitlement")
        )
        fno_getter.return_value = fno
        agent_response = client.get(
            "/api/fno/atlas/entitlements-by-site?siteId=1001",
            cookies={"user_session": "val"},
        )
    assert agent_response.status_code == 200
    assert agent_response.json() == {"entitlements": []}

    with patch("routes.fno.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.fno.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1001"]), \
         patch("routes.fno.get_mips_entitlements_repo", side_effect=RuntimeError("DynamoDB down")), \
         patch("routes.fno.get_fno_client", return_value=None):
        unavailable = client.get(
            "/api/fno/atlas/entitlements-by-site?siteId=1001",
            cookies={"user_session": "val"},
        )
    assert unavailable.status_code == 500
