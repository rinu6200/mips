from unittest.mock import MagicMock, patch

from services.mips_products_repo import (
    MipsProductsRepo,
    _unwrap_dynamo_val,
    get_mips_products_repo,
)


def _repo():
    return MipsProductsRepo.__new__(MipsProductsRepo)


def test_unwrap_dynamo_values_nested_and_invalid_number():
    assert _unwrap_dynamo_val(
        {
            "text": {"S": "value"},
            "integer": {"N": "12"},
            "decimal": {"N": "1.5"},
            "invalid": {"N": "n/a"},
            "items": {"L": [{"S": "one"}, {"M": {"enabled": {"BOOL": True}}}]},
        }
    ) == {
        "text": "value",
        "integer": 12,
        "decimal": 1.5,
        "invalid": "n/a",
        "items": ["one", {"enabled": {"BOOL": True}}],
    }


def test_normalize_product_supports_legacy_fields_and_component_formats():
    repo = _repo()

    assert repo._normalize_product(None) is None
    product = repo._normalize_product(
        {
            "product_id": "P-1",
            "product_name": "Legacy",
            "product_line": "Line",
            "product_family": "Family",
            "product_description": "Description",
            "components": " c1, ,c2 ",
        }
    )

    assert product["ProductNumber"] == "P-1"
    assert product["ProductName"] == "Legacy"
    assert product["product_line"] == "Line"
    assert product["product_family"] == "Family"
    assert product["product_description"] == "Description"
    assert product["ComponentIds"] == ["c1", "c2"]


def test_normalize_product_defaults_and_list_components():
    repo = _repo()
    product = repo._normalize_product(
        {"ProductNum": 12, "ComponentIds": [" c1 ", None, "", "c2"]}
    )

    assert product["product_name"] == "12"
    assert product["product_line"] == "MIPS Products"
    assert product["product_family"] == "MIPS Packages"
    assert product["product_description"] == ""
    assert product["components"] == ["c1", "c2"]
    assert repo._normalize_product({"ProductNumber": "P-2", "components": 4})["components"] == []


def test_product_lookup_batch_scan_and_singleton():
    repo = _repo()
    repo.get_item = MagicMock(return_value={"ProductNumber": "P1"})
    repo.batch_get_items = MagicMock(return_value=[{"ProductNumber": "P1"}, None])
    repo.scan_all = MagicMock(return_value=[{"ProductNumber": "P2"}, None])

    assert repo.get_product_by_number("") is None
    assert repo.get_product_by_number("P1")["product_id"] == "P1"
    assert repo.get_products_by_numbers([]) == []
    assert [p["product_id"] for p in repo.get_products_by_numbers(["P1", " "])] == ["P1"]
    assert [p["product_id"] for p in repo.get_all_products()] == ["P2"]
    repo.get_item.assert_called_once_with(key={"ProductNumber": "P1"})
    repo.batch_get_items.assert_called_once_with([{"ProductNumber": "P1"}])

    with patch("services.mips_products_repo._repo", None):
        first = get_mips_products_repo()
        assert get_mips_products_repo() is first
