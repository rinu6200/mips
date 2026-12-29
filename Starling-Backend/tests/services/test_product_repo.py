from unittest.mock import MagicMock

from boto3.dynamodb.conditions import ConditionExpressionBuilder

from services.product_repo import (
    ProductBofRepo,
    ProductMasterRepo,
    build_contains_filter,
    build_filter_expression,
)


def _bof_repo(*pages):
    """ProductBofRepo with a mocked table returning the given scan pages in order."""
    repo = ProductBofRepo.__new__(ProductBofRepo)
    repo.table = MagicMock()
    repo.table.scan.side_effect = list(pages)
    return repo


def _built(expression):
    built = ConditionExpressionBuilder().build_expression(expression)
    return built.condition_expression, built.attribute_name_placeholders, built.attribute_value_placeholders


def test_build_contains_filter_ors_contains_across_fields():
    expression, names, values = _built(build_contains_filter("arc", ["Material", "Feature_Name"]))

    assert expression == "(contains(#n0, :v0) OR contains(#n1, :v1))"
    assert names == {"#n0": "Material", "#n1": "Feature_Name"}
    assert values == {":v0": "arc", ":v1": "arc"}


def test_build_contains_filter_without_fields_returns_none():
    assert build_contains_filter("arc", []) is None


def test_bof_search_all_respects_limit_and_start_key():
    start_key = {"Material": "A1"}
    repo = _bof_repo({"Items": [{"Material": "A2"}]})

    result = repo.search_all(limit=5, last_evaluated_key=start_key)

    assert result == {"items": [{"Material": "A2"}], "last_evaluated_key": None}
    assert repo.table.scan.call_args.kwargs["Limit"] == 5
    assert repo.table.scan.call_args.kwargs["ExclusiveStartKey"] == start_key


def test_search_paginated_defaults_and_uses_exact_numeric_filter():
    repo = _bof_repo({"Items": [], "LastEvaluatedKey": {"k": "v"}})

    result = repo.search_paginated(query="42", search_fields=["itemNo"])

    assert result == {"items": [], "last_evaluated_key": {"k": "v"}}
    assert repo.table.scan.call_args.kwargs["Limit"] == 7000
    assert "FilterExpression" in repo.table.scan.call_args.kwargs


def test_search_paginated_master_trims_query_and_skips_absent_filter():
    repo = _bof_repo({"Items": [{"id": "1"}]}, {"Items": [{"id": "2"}]})

    result = repo.search_paginated_master(query="  arc  ", search_fields=["name"])
    assert result == {"items": [{"id": "1"}], "last_evaluated_key": None}
    assert "FilterExpression" in repo.table.scan.call_args_list[0].kwargs

    repo.search_paginated_master(query=None, search_fields=["name"])
    assert "FilterExpression" not in repo.table.scan.call_args.kwargs


def test_product_master_get_by_id_handles_success_and_dynamodb_error():
    from botocore.exceptions import ClientError

    repo = ProductMasterRepo.__new__(ProductMasterRepo)
    repo.table = MagicMock()
    repo.table.get_item.return_value = {"Item": {"ProductId": "p1"}}
    assert repo.get_by_id("p1") == {"ProductId": "p1"}

    repo.table.get_item.side_effect = ClientError(
        {"Error": {"Code": "ThrottlingException", "Message": "retry"}}, "GetItem"
    )
    assert repo.get_by_id("p1") is None
def test_build_filter_expression_matches_numeric_query_as_string():
    expression, names, values = _built(build_filter_expression(" 0010 ", ["Item_Number"]))

    assert expression == "(contains(#n0, :v0) OR #n1 = :v1)"
    assert names == {"#n0": "Item_Number", "#n1": "Item_Number"}
    assert values == {":v0": "0010", ":v1": "0010"}


def test_build_filter_expression_without_fields_returns_none():
    assert build_filter_expression("arc", []) is None


def test_bof_search_all_filters_on_given_fields_and_reads_every_page():
    repo = _bof_repo(
        {"Items": [{"Material": "A452-0"}], "LastEvaluatedKey": {"Material": "A452-0", "Feature_Name": "x"}},
        {"Items": [{"Material": "A453-0"}]},
    )

    result = repo.search_all(query="tct", search_fields=["Feature_Name", "Material"])

    assert result == {"items": [{"Material": "A452-0"}, {"Material": "A453-0"}], "last_evaluated_key": None}
    first_call = repo.table.scan.call_args_list[0].kwargs
    _, names, _ = _built(first_call["FilterExpression"])
    assert set(names.values()) == {"Feature_Name", "Material"}
    assert repo.table.scan.call_args_list[1].kwargs["ExclusiveStartKey"] == {"Material": "A452-0", "Feature_Name": "x"}


def test_bof_search_all_without_query_or_fields_has_no_filter():
    repo = _bof_repo({"Items": []}, {"Items": []})

    repo.search_all(query=None, search_fields=["Material"])
    repo.search_all(query="tct", search_fields=None)

    for call in repo.table.scan.call_args_list:
        assert "FilterExpression" not in call.kwargs


def test_bof_paginated_filters_on_given_fields_and_returns_last_key():
    last_key = {"Material": "A452-0", "Feature_Name": "tct_bridge_adsp1"}
    repo = _bof_repo({"Items": [{"Material": "A452-0"}], "LastEvaluatedKey": last_key})

    result = repo.search_paginated_v1_new_new_normal(
        query="SRM 2025", limit=50, search_fields=["Version_Description"]
    )

    assert result == {"items": [{"Material": "A452-0"}], "last_evaluated_key": last_key}
    kwargs = repo.table.scan.call_args.kwargs
    assert kwargs["Limit"] == 50
    expression, names, values = _built(kwargs["FilterExpression"])
    assert expression == "contains(#n0, :v0)"
    assert names == {"#n0": "Version_Description"}
    assert values == {":v0": "SRM 2025"}


# ---------------- Teamcenter feed write ----------------

def _master_repo_for_update(**update_item):
    repo = ProductMasterRepo.__new__(ProductMasterRepo)
    repo.table = MagicMock()
    repo.table.update_item.configure_mock(**update_item)
    return repo


def _apply(repo):
    return repo.apply_feed_update(
        product_id="M1",
        columns={"Name": "New name", "Country_of_ Origin": "US"},
        defaults={"Name": "", "Lifecycle": "", "IsDeleted": "N"},
        message_time="2026-12-17T10:32:28",
    )


def test_apply_feed_update_overwrites_sent_columns_and_only_fills_absent_ones():
    repo = _master_repo_for_update(return_value={"Attributes": {"ProductId": "M1"}})

    assert _apply(repo) == "Updated"

    call = repo.table.update_item.call_args.kwargs
    assert call["Key"] == {"ProductId": "M1"}
    assert call["UpdateExpression"] == (
        "SET #time = :time, #c0 = :c0, #c1 = :c1, "
        "#d0 = if_not_exists(#d0, :d0), #d1 = if_not_exists(#d1, :d1)"
    )
    assert call["ExpressionAttributeNames"] == {
        "#time": "TeamcenterMessageTime", "#c0": "Name", "#c1": "Country_of_ Origin",
        "#d0": "Lifecycle", "#d1": "IsDeleted",
    }
    assert call["ExpressionAttributeValues"] == {
        ":time": "2026-12-17T10:32:28", ":c0": "New name", ":c1": "US", ":d0": "", ":d1": "N",
    }
    assert call["ConditionExpression"] == "attribute_not_exists(#time) OR #time <= :time"


def test_apply_feed_update_reports_created_when_there_was_no_record():
    assert _apply(_master_repo_for_update(return_value={})) == "Created"


def test_apply_feed_update_ignores_a_message_older_than_the_last_one():
    from botocore.exceptions import ClientError

    error = ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")

    assert _apply(_master_repo_for_update(side_effect=error)) == "Ignored"


def test_apply_feed_update_raises_other_dynamodb_errors():
    import pytest
    from botocore.exceptions import ClientError

    error = ClientError({"Error": {"Code": "AccessDeniedException"}}, "UpdateItem")

    with pytest.raises(ClientError):
        _apply(_master_repo_for_update(side_effect=error))


def test_bom_feed_update_uses_parent_and_component_as_key():
    from services.product_repo import ProductBomRepo

    repo = ProductBomRepo.__new__(ProductBomRepo)
    repo.table = MagicMock()
    repo.table.update_item.return_value = {}

    status = repo.apply_feed_update(
        parent_product_id="M1",
        component_product_id="M1-L",
        columns={"ComponentDescription": "LIC"},
        defaults={"ComponentDescription": "", "RecStatus": "Active"},
        message_time="2026-12-17T10:32:28",
    )

    assert status == "Created"
    call = repo.table.update_item.call_args.kwargs
    assert call["Key"] == {"ParentProductId": "M1", "ComponentProductId": "M1-L"}
    assert call["ExpressionAttributeNames"] == {
        "#time": "TeamcenterMessageTime", "#c0": "ComponentDescription", "#d0": "RecStatus",
    }
    assert call["ConditionExpression"] == "attribute_not_exists(#time) OR #time <= :time"


def test_bof_feed_update_uses_material_and_feature_name_as_key():
    from services.product_repo import ProductBofRepo

    repo = ProductBofRepo.__new__(ProductBofRepo)
    repo.table = MagicMock()
    repo.table.update_item.return_value = {"Attributes": {"Material": "M1"}}

    status = repo.apply_feed_update(
        material="M1",
        feature_name="Feature_1",
        columns={"Qty": 2},
        defaults={"Qty": "", "IsDeleted": ""},
        message_time="2026-12-17T10:32:28",
    )

    assert status == "Updated"
    call = repo.table.update_item.call_args.kwargs
    assert call["Key"] == {"Material": "M1", "Feature_Name": "Feature_1"}
    assert call["ExpressionAttributeValues"] == {":time": "2026-12-17T10:32:28", ":c0": 2, ":d0": ""}
