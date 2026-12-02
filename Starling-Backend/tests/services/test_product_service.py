import pytest
from unittest.mock import MagicMock
from services.product_service import ProductSearchService, BOF_SEARCH_FIELDS

def test_product_search_master_found_and_empty():
    service = ProductSearchService()

    # Success case with items
    service.master.search_paginated_master = MagicMock(return_value={
        "items": [{"ProductId": "M100", "Name": "Chipset"}],
        "last_evaluated_key": {"ProductId": "M100"}
    })

    res = service.search_master(query="Chipset", limit=10)
    assert res["success"] is True
    assert res["message"] == "MASTER data fetched successfully"
    assert res["count"] == 1
    assert res["products"][0]["ProductId"] == "M100"
    assert res["lastEvaluatedKey"] == {"ProductId": "M100"}

    # Empty case
    service.master.search_paginated_master = MagicMock(return_value={
        "items": [],
        "last_evaluated_key": None
    })

    res_empty = service.search_master(query="Unknown", limit=10)
    assert res_empty["success"] is False
    assert res_empty["message"] == "No MASTER data found"
    assert res_empty["count"] == 0

def test_product_search_bom_found_and_empty():
    service = ProductSearchService()

    service.bom.search_paginated = MagicMock(return_value={
        "items": [{"ParentProductId": "M100", "ComponentProductId": "C200", "ComponentDescription": "Resistor"}],
        "last_evaluated_key": None
    })

    res = service.search_bom(query="Resistor", limit=5)
    assert res["success"] is True
    assert res["message"] == "BOM data fetched successfully"
    assert res["count"] == 1

    service.bom.search_paginated = MagicMock(return_value={
        "items": [],
        "last_evaluated_key": None
    })

    res_empty = service.search_bom(query="None", limit=5)
    assert res_empty["success"] is False
    assert res_empty["message"] == "No BOM data found"

def test_product_search_paginated_v1_new():
    service = ProductSearchService()

    service.bof.search_paginated_v1_new_new_normal = MagicMock(return_value={
        "items": [{"Material": "M100", "Feature_Name": "WiFi 6"}],
        "last_evaluated_key": {"Material": "M100", "Feature_Name": "WiFi 6"}
    })

    res = service.search_paginated_v1_new(query="WiFi", limit=20)
    assert res["success"] is True
    assert res["message"] == "BOF data fetched successfully"
    assert res["count"] == 1
    assert res["features"][0]["Feature_Name"] == "WiFi 6"

    # Empty BOF
    service.bof.search_paginated_v1_new_new_normal = MagicMock(return_value={
        "items": [],
        "last_evaluated_key": None
    })

    res_empty = service.search_paginated_v1_new(query="None", limit=20)
    assert res_empty["success"] is False
    assert res_empty["message"] == "No BOF data found"

def test_product_search_bof_all():
    service = ProductSearchService()

    service.bof.search_all = MagicMock(return_value={
        "items": [{"id": 1}],
        "last_evaluated_key": None
    })

    res = service.search_bof_all(query=None, limit=100)
    assert res["success"] is True
    assert res["count"] == 1
    assert res["features"] == [{"id": 1}]

def test_bof_search_fields_are_new_table_columns():
    assert BOF_SEARCH_FIELDS == ["Material", "Feature_Name", "Versions", "Version_Description"]
    # Dotted names are read by boto3 as nested paths and would never match
    assert all("." not in field for field in BOF_SEARCH_FIELDS)

def test_bof_searches_pass_bof_search_fields_to_repo():
    service = ProductSearchService()
    empty = {"items": [], "last_evaluated_key": None}
    service.bof.search_paginated_v1_new_new_normal = MagicMock(return_value=empty)
    service.bof.search_all = MagicMock(return_value=empty)

    service.search_paginated_v1_new(query="arc_seif", limit=20)
    service.search_bof_all(query="arc_seif", limit=None)

    service.bof.search_paginated_v1_new_new_normal.assert_called_once_with(
        query="arc_seif", limit=20, last_evaluated_key=None, search_fields=BOF_SEARCH_FIELDS
    )
    service.bof.search_all.assert_called_once_with(
        query="arc_seif", limit=None, last_evaluated_key=None, search_fields=BOF_SEARCH_FIELDS
    )
