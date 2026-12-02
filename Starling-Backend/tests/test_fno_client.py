import pytest
import respx
import httpx
from unittest.mock import MagicMock, patch

from utils.fno_client import (
    FNOClient,
    FNOError,
    _parse_xml_entitlement_line_items,
    _xml_text,
    get_fno_client,
    normalize_part_id,
    extract_part_ids_from_entitlement_orders,
    extract_entitlements_from_line_items,
    fetch_downloads_for_part_ids,
    resolve_account_id,
    sort_fno_products,
)
from config.settings import settings


def test_1_standard_without_suffix():
    """Test 1: Standard without suffix -> A434 + Standard = A434-1"""
    assert normalize_part_id("A434", "Standard") == "A434-1"


def test_2_legacy_without_suffix():
    """Test 2: Legacy without suffix -> A434 + Legacy = A434-0"""
    assert normalize_part_id("A434", "Legacy") == "A434-0"


def test_3_standard_with_existing_dash_0():
    """Test 3: Standard with existing -0 -> A434-0 + Standard = A434-1"""
    assert normalize_part_id("A434-0", "Standard") == "A434-1"


def test_4_legacy_with_existing_dash_1():
    """Test 4: Legacy with existing -1 -> A434-1 + Legacy = A434-0"""
    assert normalize_part_id("A434-1", "Legacy") == "A434-0"


def test_5_standard_with_existing_dash_1():
    """Test 5: Standard with existing -1 -> A434-1 + Standard = A434-1"""
    assert normalize_part_id("A434-1", "Standard") == "A434-1"


def test_6_legacy_with_existing_dash_0():
    """Test 6: Legacy with existing -0 -> A434-0 + Legacy = A434-0"""
    assert normalize_part_id("A434-0", "Legacy") == "A434-0"


def test_7_realistic_fno_asip_designer_example():
    """Test 7: Realistic FNO ASIP Designer payload for both Standard and Legacy"""
    standard_payload = {
        "activatableItem": [
            {
                "activatableItemData": {
                    "product": {
                        "primaryKeys": {
                            "name": "ASIP Designer",
                            "version": "Standard",
                        }
                    },
                    "partNumber": {
                        "primaryKeys": {
                            "partId": "A434",
                        }
                    },
                }
            }
        ]
    }
    legacy_payload = {
        "activatableItem": [
            {
                "activatableItemData": {
                    "product": {
                        "primaryKeys": {
                            "name": "ASIP Designer",
                            "version": "Legacy",
                        }
                    },
                    "partNumber": {
                        "primaryKeys": {
                            "partId": "A434",
                        }
                    },
                }
            }
        ]
    }

    assert extract_part_ids_from_entitlement_orders(standard_payload) == ["A434-1"]
    assert extract_part_ids_from_entitlement_orders(legacy_payload) == ["A434-0"]


def test_version_string_variations_and_case_insensitivity():
    """Test version strings containing Legacy or Standard with varied casing and surrounding text"""
    assert normalize_part_id("A434", "legacy") == "A434-0"
    assert normalize_part_id("A434", "STANDARD") == "A434-1"
    assert normalize_part_id("A434", "Some Product Legacy") == "A434-0"
    assert normalize_part_id("A434", "Legacy v1.0") == "A434-0"
    assert normalize_part_id("A434", "Standard Edition") == "A434-1"


def test_no_double_suffix_when_already_suffixed():
    """Ensure that normalizing part IDs with existing -0 or -1 never appends double suffixes"""
    assert normalize_part_id("A434-0", "Legacy") == "A434-0"
    assert normalize_part_id("A434-1", "Standard") == "A434-1"
    assert normalize_part_id("A434-0", "Standard") == "A434-1"
    assert normalize_part_id("A434-1", "Legacy") == "A434-0"


def test_missing_or_unrecognized_product_version():
    """When product_version is missing or unrecognized, preserve existing part ID / suffix"""
    assert normalize_part_id("A434-1", None) == "A434-1"
    assert normalize_part_id("A434-0", "") == "A434-0"
    assert normalize_part_id("A434", None) == "A434"
    assert normalize_part_id("A434", "CustomUnknownVersion") == "A434"


def test_edge_cases_empty_and_whitespace():
    """Ensure empty or None partId returns as-is and handles whitespace cleanly"""
    assert normalize_part_id(None, "Standard") is None
    assert normalize_part_id("", "Standard") == ""
    assert normalize_part_id("  A434  ", "Standard") == "A434-1"
    assert normalize_part_id("  A434-0  ", "Standard") == "A434-1"


def test_extract_part_ids_deduplication_and_order():
    """Verify deduplication and preservation of order across multiple items"""
    payload = {
        "activatableItem": [
            {
                "activatableItemData": {
                    "product": {"primaryKeys": {"name": "ASIP Designer", "version": "Standard"}},
                    "partNumber": {"primaryKeys": {"partId": "A434"}},
                }
            },
            {
                "activatableItemData": {
                    "product": {"primaryKeys": {"name": "ASIP Designer", "version": "Standard"}},
                    "partNumber": {"primaryKeys": {"partId": "A434-1"}},
                }
            },
            {
                "activatableItemData": {
                    "product": {"primaryKeys": {"name": "ASIP Designer", "version": "Legacy"}},
                    "partNumber": {"primaryKeys": {"partId": "A434-0"}},
                }
            },
            {
                "activatableItemData": {
                    "product": {"primaryKeys": {"name": "Tool XYZ", "version": "Standard"}},
                    "partNumber": {"primaryKeys": {"partId": "B123-0"}},
                }
            },
        ]
    }
    result = extract_part_ids_from_entitlement_orders(payload)
    assert result == ["A434-1", "A434-0", "B123-1"]


def test_extract_part_ids_handles_root_level_keys():
    """Support payload when product and partNumber are at root of activatableItem"""
    payload = {
        "activatableItem": [
            {
                "product": {"primaryKeys": {"name": "ASIP Designer", "version": "Standard"}},
                "partNumber": {"primaryKeys": {"partId": "A434"}},
            },
            {
                "product": {"primaryKeys": {"name": "ASIP Designer", "version": "Legacy"}},
                "partNumber": {"primaryKeys": {"partId": "A434-1"}},
            },
        ]
    }
    result = extract_part_ids_from_entitlement_orders(payload)
    assert result == ["A434-1", "A434-0"]


def test_extract_part_ids_empty_or_invalid_payload():
    """Handles non-dict or missing items gracefully without errors"""
    assert extract_part_ids_from_entitlement_orders({}) == []
    assert extract_part_ids_from_entitlement_orders({"activatableItem": None}) == []
    assert extract_part_ids_from_entitlement_orders({"activatableItem": ["invalid", {}]}) == []
    assert extract_part_ids_from_entitlement_orders(None) == []


# ===========================================================================
# FNOClient API tests & additional utilities
# ===========================================================================

@pytest.fixture
def fno_client(monkeypatch):
    monkeypatch.setattr(settings, "FNO_TOKEN", "fno-test-token")
    monkeypatch.setattr(settings, "FNO_BASE_URL", "https://fno.example.com")
    return FNOClient()


class TestFNOClientAPI:
    @pytest.mark.asyncio
    @respx.mock
    async def test_fetch_entitlement_orders_success(self, fno_client):
        url = "https://fno.example.com/flexnet/operations/entitlementOrders"
        respx.post(url).mock(
            return_value=httpx.Response(
                200, json={"activatableItem": [{"id": "item-1"}]}
            )
        )

        res = await fno_client.fetch_entitlement_orders(account_id="ACC-123")
        assert res == {"activatableItem": [{"id": "item-1"}]}

    @pytest.mark.asyncio
    @respx.mock
    async def test_fetch_entitlement_orders_auth_failure_401(self, fno_client):
        url = "https://fno.example.com/flexnet/operations/entitlementOrders"
        respx.post(url).mock(
            return_value=httpx.Response(401, text="Unauthorized")
        )

        with pytest.raises(FNOError) as exc_info:
            await fno_client.fetch_entitlement_orders(account_id="ACC-123")
        assert exc_info.value.status_code == 401
        assert "FNO authentication failed" in exc_info.value.detail

    @pytest.mark.asyncio
    @respx.mock
    async def test_fetch_entitlement_orders_http_error_500(self, fno_client):
        url = "https://fno.example.com/flexnet/operations/entitlementOrders"
        respx.post(url).mock(
            return_value=httpx.Response(500, text="Internal Error")
        )

        with pytest.raises(FNOError) as exc_info:
            await fno_client.fetch_entitlement_orders(account_id="ACC-123")
        assert exc_info.value.status_code == 500

    @pytest.mark.asyncio
    @respx.mock
    async def test_fetch_entitlement_orders_invalid_json(self, fno_client):
        url = "https://fno.example.com/flexnet/operations/entitlementOrders"
        respx.post(url).mock(
            return_value=httpx.Response(200, text="NOT JSON")
        )

        with pytest.raises(FNOError) as exc_info:
            await fno_client.fetch_entitlement_orders(account_id="ACC-123")
        assert exc_info.value.status_code == 502
        assert "invalid JSON" in exc_info.value.detail

    @pytest.mark.asyncio
    @respx.mock
    async def test_fetch_entitlement_orders_error_payload(self, fno_client):
        url = "https://fno.example.com/flexnet/operations/entitlementOrders"
        respx.post(url).mock(
            return_value=httpx.Response(200, json={"error": "Account deactivated"})
        )

        with pytest.raises(FNOError) as exc_info:
            await fno_client.fetch_entitlement_orders(account_id="ACC-123")
        assert exc_info.value.status_code == 502
        assert "Account deactivated" in exc_info.value.detail


def test_get_fno_client_configured_and_unconfigured(monkeypatch):
    monkeypatch.setattr(settings, "FNO_TOKEN", "fno-test-token")
    monkeypatch.setattr(settings, "FNO_BASE_URL", "https://fno.example.com")
    c = get_fno_client()
    assert c is not None

    monkeypatch.setattr(settings, "FNO_TOKEN", "")
    assert get_fno_client() is None


def test_fetch_downloads_for_part_ids():
    assert fetch_downloads_for_part_ids([]) == {}

    with patch("utils.fno_client.get_product_downloads_repo") as mock_repo_fn:
        mock_repo = MagicMock()
        mock_repo.get_downloads_by_product_ids.return_value = [
            {"product_id": "P1-1", "file": "f1"},
            {"product_id": "P1-1", "file": "f2"},
        ]
        mock_repo_fn.return_value = mock_repo

        downloads = fetch_downloads_for_part_ids(["P1-1"])
        assert "P1-1" in downloads
        assert len(downloads["P1-1"]) == 2

    # Exception handling
    with patch("utils.fno_client.get_product_downloads_repo") as mock_repo_fn:
        mock_repo = MagicMock()
        mock_repo.get_downloads_by_product_ids.side_effect = Exception("DB Error")
        mock_repo_fn.return_value = mock_repo
        assert fetch_downloads_for_part_ids(["P1-1"]) == {}


def test_resolve_account_id():
    assert resolve_account_id("ACC-1") == "ACC-1"
    assert resolve_account_id(["ACC-2", "ACC-3"]) == "ACC-2"

    with pytest.raises(ValueError, match="No account IDs found for user"):
        resolve_account_id([])

    with pytest.raises(ValueError, match="No account IDs found for user"):
        resolve_account_id(None)


def test_sort_fno_products():
    products = {
        "p2": [{"product_name": "Zebra Tool"}],
        "p1": [{"product_name": "Alpha Tool"}],
    }

    sorted_prods = sort_fno_products(products)
    keys = list(sorted_prods.keys())
    assert keys == ["p1", "p2"]


def test_parse_xml_entitlement_line_items_variants():
    xml = """<response xmlns="urn:fno">
      <lineItem>
        <lineItemData>
          <product><primaryKeys><name>Alpha</name></primaryKeys></product>
          <partNumber><primaryKeys><partId>A-1</partId></primaryKeys></partNumber>
          <state> DEPLOYED </state>
          <expirationDate>9999-12-31</expirationDate>
          <maintenanceSupportEndDate>2027-01-01</maintenanceSupportEndDate>
        </lineItemData>
      </lineItem>
    </response>"""
    parsed = _parse_xml_entitlement_line_items(xml)
    assert len(parsed["lineItem"]) == 1
    assert parsed["lineItem"][0]["lineItemData"]["product"]["primaryKeys"]["name"] == "Alpha"
    assert parsed["lineItem"][0]["lineItemData"]["partNumber"]["primaryKeys"]["partId"] == "A-1"

    item_container = _parse_xml_entitlement_line_items(
        "<response><item><product><primaryKeys><name>Beta</name></primaryKeys></product>"
        "<state>ACTIVE</state></item></response>"
    )
    assert item_container["lineItem"][0]["lineItemData"]["product"]["primaryKeys"]["name"] == "Beta"


@pytest.mark.parametrize(
    "xml, expected",
    [
        ("<response><unknown/></response>", {"lineItem": []}),
        ("<response><activatableItem><activatableItemData><state>ACTIVE</state></activatableItemData></activatableItem></response>",
         {"lineItem": [{"lineItemData": {
             "product": {"primaryKeys": {"name": ""}},
             "partNumber": {"primaryKeys": {"partId": ""}},
             "state": "ACTIVE",
             "expirationDate": None,
             "maintenanceSupportEndDate": None,
         }}]}),
    ],
)
def test_parse_xml_entitlement_line_items_empty_and_alternate_container(xml, expected):
    assert _parse_xml_entitlement_line_items(xml) == expected


def test_parse_xml_entitlement_line_items_invalid_xml_and_xml_text():
    with pytest.raises(ValueError, match="XML parse error"):
        _parse_xml_entitlement_line_items("<response>")

    import xml.etree.ElementTree as ET

    root = ET.fromstring("<root><child> value </child></root>")
    assert _xml_text(root, "child") == "value"
    assert _xml_text(root, "missing") is None
    assert _xml_text(ET.fromstring("<root><empty/></root>"), "empty") is None


def test_extract_entitlements_from_line_items_supports_shapes_and_filters_states():
    data = {
        "lineItem": [
            {"lineItemData": {
                "state": " active ",
                "product": {"primaryKeys": {"name": "Zulu"}},
                "partNumber": {"primaryKeys": {"partId": "Z-1"}},
                "expirationDate": "Dec 31, 9999",
                "maintenanceSupportEndDate": "9999-12-31",
            }},
            {"activatableItemData": {
                "state": "DEPLOYED",
                "product": {"name": "Alpha"},
                "partNumber": {"partId": "A-1"},
                "expDate": "2027-12-31",
                "maintenance_support_end_date": "2026-12-31",
            }},
            {"state": "EXPIRED"},
            "malformed",
        ]
    }

    entitlements = extract_entitlements_from_line_items(data)
    assert [item["product_name"] for item in entitlements] == ["Alpha", "Zulu"]
    assert entitlements[0] == {
        "product_name": "Alpha",
        "part_number": "A-1",
        "state": "Deployed",
        "expiration_date": "2027-12-31",
        "maintenance_support_end_date": "2026-12-31",
    }
    assert entitlements[1]["expiration_date"] is None
    assert entitlements[1]["maintenance_support_end_date"] is None


@pytest.mark.parametrize("data", [None, [], {"lineItem": None}, {"lineItem": "bad"}])
def test_extract_entitlements_from_line_items_invalid_containers(data):
    assert extract_entitlements_from_line_items(data) == []
