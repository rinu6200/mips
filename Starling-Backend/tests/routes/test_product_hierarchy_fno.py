"""
Tests for FNO entitlement filtering in GET /jira/requesttype/{id}/field/product-hierarchy/options.

Covers:
- _categorize_fno_items  (unit)
- _get_product_lines_for_site  (unit)
- get_product_hierarchy_options route  (integration)
"""

import pytest
from contextlib import ExitStack
from datetime import date, timedelta
from unittest.mock import MagicMock, AsyncMock, patch
from fastapi.testclient import TestClient
from application import app
from routes.jira import _categorize_fno_items, _get_product_lines_for_site

client = TestClient(app)

EXTERNAL_SESSION = {
    "email": "user@customer.com",
    "name": "External User",
    "displayName": "External User",
    "groups": ["partner-group-1"],
    "accountType": "customer",
    "accountId": "ext-acc-1",
}

PRODUCT_L1_FIELD = "customfield_10026"

# Six L1 options: Atlas Portal, ASIP Designer, DesignWare, MIPS IP, MIPS Atlas Explorer, Other Product
MOCK_JIRA_FIELDS = {
    "requestTypeFields": [
        {
            "fieldId": PRODUCT_L1_FIELD,
            "validValues": [
                {"id": "1", "label": "ASIP Designer", "children": []},
                {"id": "2", "label": "Atlas Portal", "children": [{"id": "21", "label": "Bug"}]},
                {"id": "3", "label": "DesignWare Cores ARC Tools", "children": [{"id": "31", "label": "MetaWare"}]},
                {"id": "4", "label": "MIPS Atlas Explorer", "children": []},
                {"id": "5", "label": "MIPS IP", "children": []},
                {"id": "6", "label": "Other Product", "children": []},
            ],
        }
    ]
}


def _jira_client():
    mock = MagicMock()
    mock.get_service_desk_request_type_fields = AsyncMock(return_value=MOCK_JIRA_FIELDS)
    return mock


def _make_item(exp_date=None, in_data_obj=True):
    """Build a minimal FNO activatableItem."""
    if exp_date is None:
        return {}
    if in_data_obj:
        return {"activatableItemData": {"expirationDate": exp_date}}
    return {"expirationDate": exp_date}


def _route_patches(site_ids, lines_per_site):
    """Return list of patches for a route call with FNO filtering."""
    return [
        patch("routes.jira.validate_user_session", return_value=EXTERNAL_SESSION),
        patch("routes.jira.get_jira_client", return_value=_jira_client()),
        patch("routes.jira.PRODUCT_L1_CUSTOM_FIELD", PRODUCT_L1_FIELD),
        patch("routes.jira.get_account_ids_from_groups", new_callable=AsyncMock,
              return_value=site_ids),
        patch("routes.jira._get_product_lines_for_site", new_callable=AsyncMock,
              side_effect=lines_per_site),
    ]


URL = "/api/jira/requesttype/104/field/product-hierarchy/options"
COOKIE = {"user_session": "valid"}


# ============================================================================
# _categorize_fno_items — unit tests
# ============================================================================

class TestCategorizeFnoItems:

    def test_no_expiry_goes_to_active(self):
        result = _categorize_fno_items({"activatableItem": [{}]})
        assert len(result["active"]) == 1
        assert len(result["disabled"]) == 0

    def test_null_expiry_goes_to_active(self):
        item = {"activatableItemData": {"expirationDate": None}}
        result = _categorize_fno_items({"activatableItem": [item]})
        assert len(result["active"]) == 1

    def test_future_expiry_goes_to_active(self):
        future = (date.today() + timedelta(days=10)).isoformat()
        result = _categorize_fno_items({"activatableItem": [_make_item(future)]})
        assert len(result["active"]) == 1
        assert len(result["disabled"]) == 0

    def test_today_expiry_goes_to_active(self):
        today = date.today().isoformat()
        result = _categorize_fno_items({"activatableItem": [_make_item(today)]})
        assert len(result["active"]) == 1

    def test_expired_within_30_days_goes_to_disabled(self):
        exp = (date.today() - timedelta(days=15)).isoformat()
        result = _categorize_fno_items({"activatableItem": [_make_item(exp)]})
        assert len(result["disabled"]) == 1
        assert len(result["active"]) == 0

    def test_expired_exactly_30_days_ago_goes_to_disabled(self):
        exp = (date.today() - timedelta(days=30)).isoformat()
        result = _categorize_fno_items({"activatableItem": [_make_item(exp)]})
        assert len(result["disabled"]) == 1

    def test_expired_31_days_ago_is_dropped(self):
        exp = (date.today() - timedelta(days=31)).isoformat()
        result = _categorize_fno_items({"activatableItem": [_make_item(exp)]})
        assert result["active"] == []
        assert result["disabled"] == []

    def test_datetime_string_uses_only_date_part(self):
        exp = (date.today() - timedelta(days=5)).isoformat() + "T00:00:00Z"
        result = _categorize_fno_items({"activatableItem": [_make_item(exp, in_data_obj=False)]})
        assert len(result["disabled"]) == 1

    def test_expiry_from_root_item_used_when_data_obj_absent(self):
        exp = (date.today() - timedelta(days=5)).isoformat()
        result = _categorize_fno_items({"activatableItem": [_make_item(exp, in_data_obj=False)]})
        assert len(result["disabled"]) == 1

    def test_mixed_items_categorized_correctly(self):
        future = (date.today() + timedelta(days=10)).isoformat()
        recent_exp = (date.today() - timedelta(days=10)).isoformat()
        old_exp = (date.today() - timedelta(days=60)).isoformat()
        data = {"activatableItem": [
            _make_item(future),      # active
            {},                      # active (no expiry)
            _make_item(recent_exp),  # disabled
            _make_item(old_exp),     # dropped
        ]}
        result = _categorize_fno_items(data)
        assert len(result["active"]) == 2
        assert len(result["disabled"]) == 1

    def test_non_list_activatable_items_returns_empty(self):
        result = _categorize_fno_items({"activatableItem": "not-a-list"})
        assert result == {"active": [], "disabled": []}

    def test_missing_activatable_item_key_returns_empty(self):
        result = _categorize_fno_items({})
        assert result == {"active": [], "disabled": []}

    def test_non_dict_items_in_list_are_skipped(self):
        result = _categorize_fno_items({"activatableItem": ["string", None, 42]})
        assert result["active"] == []
        assert result["disabled"] == []


# ============================================================================
# _get_product_lines_for_site — unit tests
# ============================================================================

@pytest.mark.asyncio
class TestGetProductLinesForSite:

    async def test_returns_empty_when_fno_client_unavailable(self):
        with patch("routes.jira.get_fno_client", return_value=None):
            result = await _get_product_lines_for_site("SITE-1")
        assert result == {"active": [], "disabled": []}

    async def test_active_entitlement_resolves_to_active_line(self):
        future = (date.today() + timedelta(days=30)).isoformat()
        raw = {"activatableItem": [_make_item(future)]}
        mock_fno = MagicMock()
        mock_fno.fetch_entitlement_orders = AsyncMock(return_value=raw)
        mock_repo = MagicMock()
        mock_repo.batch_get_items.return_value = [{"Support_Product L1": "DesignWare Cores ARC Tools"}]
        # Return part IDs only when the bucket's item list is non-empty; the
        # function is called once per bucket so a fixed return_value would
        # populate both buckets even when one is empty.
        def _extract(data):
            return ["PART-1"] if data.get("activatableItem") else []
        with patch("routes.jira.get_fno_client", return_value=mock_fno), \
             patch("routes.jira.extract_part_ids_from_entitlement_orders", side_effect=_extract), \
             patch("routes.jira.ProductMasterRepo", return_value=mock_repo):
            result = await _get_product_lines_for_site("SITE-1")
        assert "DesignWare Cores ARC Tools" in result["active"]
        assert result["disabled"] == []

    async def test_disabled_entitlement_resolves_to_disabled_line(self):
        exp = (date.today() - timedelta(days=10)).isoformat()
        raw = {"activatableItem": [_make_item(exp)]}
        mock_fno = MagicMock()
        mock_fno.fetch_entitlement_orders = AsyncMock(return_value=raw)
        mock_repo = MagicMock()
        mock_repo.batch_get_items.return_value = [{"Support_Product L1": "ASIP Designer"}]
        def _extract(data):
            return ["PART-2"] if data.get("activatableItem") else []
        with patch("routes.jira.get_fno_client", return_value=mock_fno), \
             patch("routes.jira.extract_part_ids_from_entitlement_orders", side_effect=_extract), \
             patch("routes.jira.ProductMasterRepo", return_value=mock_repo):
            result = await _get_product_lines_for_site("SITE-1")
        assert "ASIP Designer" in result["disabled"]
        assert result["active"] == []

    async def test_no_part_ids_returns_empty_buckets(self):
        raw = {"activatableItem": [{}]}
        mock_fno = MagicMock()
        mock_fno.fetch_entitlement_orders = AsyncMock(return_value=raw)
        with patch("routes.jira.get_fno_client", return_value=mock_fno), \
             patch("routes.jira.extract_part_ids_from_entitlement_orders", return_value=[]):
            result = await _get_product_lines_for_site("SITE-1")
        assert result == {"active": [], "disabled": []}

    async def test_products_without_l1_field_are_excluded(self):
        future = (date.today() + timedelta(days=30)).isoformat()
        raw = {"activatableItem": [_make_item(future)]}
        mock_fno = MagicMock()
        mock_fno.fetch_entitlement_orders = AsyncMock(return_value=raw)
        mock_repo = MagicMock()
        mock_repo.batch_get_items.return_value = [{"ProductId": "P1"}]  # no Support_Product L1
        with patch("routes.jira.get_fno_client", return_value=mock_fno), \
             patch("routes.jira.extract_part_ids_from_entitlement_orders", return_value=["PART-1"]), \
             patch("routes.jira.ProductMasterRepo", return_value=mock_repo):
            result = await _get_product_lines_for_site("SITE-1")
        assert result["active"] == []

    async def test_exception_during_fetch_returns_empty(self):
        with patch("routes.jira.get_fno_client", side_effect=Exception("FNO down")):
            result = await _get_product_lines_for_site("SITE-1")
        assert result == {"active": [], "disabled": []}


# ============================================================================
# get_product_hierarchy_options route — integration tests
# ============================================================================

class TestProductHierarchyOptionsRoute:

    def test_no_session_returns_401(self):
        res = client.get(URL)
        assert res.status_code == 401

    def test_jira_client_unavailable_returns_500(self):
        with patch("routes.jira.validate_user_session", return_value=EXTERNAL_SESSION), \
             patch("routes.jira.get_jira_client", return_value=None):
            res = client.get(URL, cookies=COOKIE)
        assert res.status_code == 500

    def test_no_site_ids_returns_only_default_labels(self):
        with patch("routes.jira.validate_user_session", return_value=EXTERNAL_SESSION), \
             patch("routes.jira.get_jira_client", return_value=_jira_client()), \
             patch("routes.jira.PRODUCT_L1_CUSTOM_FIELD", PRODUCT_L1_FIELD), \
             patch("routes.jira.get_account_ids_from_groups", new_callable=AsyncMock, return_value=[]):
            res = client.get(URL, cookies=COOKIE)
        assert res.status_code == 200
        labels = {o["label"] for o in res.json()}
        assert labels == {"Atlas Portal", "MIPS Atlas Explorer", "MIPS IP"}

    def test_active_entitlement_includes_l1(self):
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1"], [{"active": ["DesignWare Cores ARC Tools"], "disabled": []}]):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        assert res.status_code == 200
        opts = {o["label"]: o for o in res.json()}
        assert "DesignWare Cores ARC Tools" in opts
        assert not opts["DesignWare Cores ARC Tools"].get("disabled")

    def test_recently_expired_entitlement_returns_disabled_flag(self):
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1"], [{"active": [], "disabled": ["ASIP Designer"]}]):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        assert res.status_code == 200
        opts = {o["label"]: o for o in res.json()}
        assert "ASIP Designer" in opts
        assert opts["ASIP Designer"].get("disabled") is True

    def test_non_entitled_l1_is_removed(self):
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1"], [{"active": ["DesignWare Cores ARC Tools"], "disabled": []}]):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        labels = [o["label"] for o in res.json()]
        assert "Other Product" not in labels

    def test_active_wins_over_disabled_across_sites(self):
        lines = [
            {"active": [], "disabled": ["DesignWare Cores ARC Tools"]},  # site A: disabled
            {"active": ["DesignWare Cores ARC Tools"], "disabled": []},  # site B: active
        ]
        with ExitStack() as stack:
            for p in _route_patches(["SITE-A", "SITE-B"], lines):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        opts = {o["label"]: o for o in res.json()}
        assert "DesignWare Cores ARC Tools" in opts
        assert not opts["DesignWare Cores ARC Tools"].get("disabled")

    def test_atlas_portal_always_included_as_active(self):
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1"], [{"active": ["DesignWare Cores ARC Tools"], "disabled": []}]):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        opts = {o["label"]: o for o in res.json()}
        assert "Atlas Portal" in opts
        assert not opts["Atlas Portal"].get("disabled")

    def test_mips_labels_always_included(self):
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1"], [{"active": ["DesignWare Cores ARC Tools"], "disabled": []}]):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        labels = [o["label"] for o in res.json()]
        assert "MIPS Atlas Explorer" in labels
        assert "MIPS IP" in labels

    def test_no_entitled_lines_returns_only_default_labels(self):
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1"], [{"active": [], "disabled": []}]):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        assert res.status_code == 200
        labels = {o["label"] for o in res.json()}
        assert labels == {"Atlas Portal", "MIPS Atlas Explorer", "MIPS IP"}

    def test_get_account_ids_exception_returns_only_default_labels(self):
        with patch("routes.jira.validate_user_session", return_value=EXTERNAL_SESSION), \
             patch("routes.jira.get_jira_client", return_value=_jira_client()), \
             patch("routes.jira.PRODUCT_L1_CUSTOM_FIELD", PRODUCT_L1_FIELD), \
             patch("routes.jira.get_account_ids_from_groups", new_callable=AsyncMock,
                   side_effect=Exception("Token service down")):
            res = client.get(URL, cookies=COOKIE)
        assert res.status_code == 200
        labels = {o["label"] for o in res.json()}
        assert labels == {"Atlas Portal", "MIPS Atlas Explorer", "MIPS IP"}

    def test_fno_site_fetch_exception_returns_only_default_labels(self):
        with patch("routes.jira.validate_user_session", return_value=EXTERNAL_SESSION), \
             patch("routes.jira.get_jira_client", return_value=_jira_client()), \
             patch("routes.jira.PRODUCT_L1_CUSTOM_FIELD", PRODUCT_L1_FIELD), \
             patch("routes.jira.get_account_ids_from_groups", new_callable=AsyncMock,
                   return_value=["SITE-1"]), \
             patch("routes.jira._get_product_lines_for_site", new_callable=AsyncMock,
                   side_effect=Exception("DynamoDB unreachable")):
            res = client.get(URL, cookies=COOKIE)
        assert res.status_code == 200
        labels = {o["label"] for o in res.json()}
        assert labels == {"Atlas Portal", "MIPS Atlas Explorer", "MIPS IP"}

    def test_children_preserved_on_active_option(self):
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1"], [{"active": ["DesignWare Cores ARC Tools"], "disabled": []}]):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        opts = {o["label"]: o for o in res.json()}
        assert opts["DesignWare Cores ARC Tools"]["children"] == [{"value": "31", "label": "MetaWare"}]

    def test_children_preserved_on_disabled_option(self):
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1"], [{"active": [], "disabled": ["ASIP Designer"]}]):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        opts = {o["label"]: o for o in res.json()}
        assert opts["ASIP Designer"]["children"] == []
        assert opts["ASIP Designer"]["disabled"] is True

    def test_multiple_sites_unions_all_active_lines(self):
        lines = [
            {"active": ["DesignWare Cores ARC Tools"], "disabled": []},
            {"active": ["ASIP Designer"], "disabled": []},
        ]
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1", "SITE-2"], lines):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        labels = [o["label"] for o in res.json()]
        assert "DesignWare Cores ARC Tools" in labels
        assert "ASIP Designer" in labels

    def test_response_is_sorted_alphabetically(self):
        with ExitStack() as stack:
            for p in _route_patches(["SITE-1"], [{"active": ["DesignWare Cores ARC Tools", "ASIP Designer"], "disabled": []}]):
                stack.enter_context(p)
            res = client.get(URL, cookies=COOKIE)
        # filter to only entitled + always-included labels
        labels = [o["label"] for o in res.json()]
        assert labels == sorted(labels, key=str.lower)
