"""
Comprehensive unit tests covering internal helpers and remaining endpoints in routes/admin.py.
"""
import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from fastapi import HTTPException
from fastapi.testclient import TestClient
import httpx
import base64
import json

from application import app
import routes.admin as admin_module

client = TestClient(app)

SUPER_ADMIN_CTX = {
    "mail": "superadmin@mips.com",
    "displayName": "Super Admin",
    "role": "super_admin",
    "isSuperAdmin": True,
    "isReadOnlyAdmin": False,
    "managedGroupIds": [],
}

GROUP_ADMIN_CTX = {
    "mail": "groupadmin@mips.com",
    "displayName": "Group Admin",
    "role": "group_admin",
    "isSuperAdmin": False,
    "isReadOnlyAdmin": False,
    "managedGroupIds": ["grp-123"],
}

READ_ONLY_ADMIN_CTX = {
    "mail": "readonly@mips.com",
    "displayName": "Read Only",
    "role": "read_only_admin",
    "isSuperAdmin": False,
    "isReadOnlyAdmin": True,
    "managedGroupIds": [],
}


@pytest.fixture(autouse=True)
def bypass_rate_limit():
    with patch("routes.admin.rate_limit", return_value=True):
        yield


# =========================================================================
# 1. Partner metadata & site ID helpers
# =========================================================================

def test_resolve_fno_group_account_payload_regex():
    # Matches partner-<logo>-pyrenees-<site>
    meta = {"displayName": "partner-acme-pyrenees-s123"}
    with patch.object(admin_module, "get_partner_groups_repo") as mock_pg, \
         patch.object(admin_module, "get_siteid_name_mapping_repo") as mock_repo:
        mock_pg.return_value.get_group_by_id.return_value = meta
        mock_repo.return_value.get_by_id.return_value = {"name": "Acme Site"}
        res = admin_module._resolve_fno_group_account_payload("grp-1")
        assert res["logoId"] == "acme"
        assert res["siteId"] == "s123"
        assert res["siteName"] == "Acme Site"

    # Exception in mapping lookup handled gracefully
    with patch.object(admin_module, "get_partner_groups_repo") as mock_pg, \
         patch.object(admin_module, "get_siteid_name_mapping_repo") as mock_repo:
        mock_pg.return_value.get_group_by_id.return_value = {"siteId": "s999"}
        mock_repo.return_value.get_by_id.side_effect = Exception("DB error")
        res2 = admin_module._resolve_fno_group_account_payload("grp-2")
        assert res2["siteId"] == "s999"
        assert not res2["siteName"]


def test_extract_site_id_from_group_name():
    assert admin_module._extract_site_id_from_group_name("partner-logo-pyrenees-site123") == "site123"
    assert admin_module._extract_site_id_from_group_name("non-matching-group") is None
    assert admin_module._extract_site_id_from_group_name("") is None


# =========================================================================
# 2. FNO account helpers (_fno_account_exists, _fno_create_account, SOAP)
# =========================================================================

@pytest.mark.asyncio
async def test_fno_account_exists_variants():
    # Empty account id
    assert await admin_module._fno_account_exists("") is False

    # 404 or 204
    mock_resp_404 = MagicMock(status_code=404)
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_resp_404):
        assert await admin_module._fno_account_exists("acc1") is False

    # 200 non-json
    mock_resp_bad_json = MagicMock(status_code=200)
    mock_resp_bad_json.json.side_effect = Exception("parse error")
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_resp_bad_json):
        assert await admin_module._fno_account_exists("acc1") is False

    # 200 with accounts
    mock_resp_accounts = MagicMock(status_code=200)
    mock_resp_accounts.json.return_value = {"accounts": [{"id": "acc1"}]}
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_resp_accounts):
        assert await admin_module._fno_account_exists("acc1") is True

    # 200 with items
    mock_resp_items = MagicMock(status_code=200)
    mock_resp_items.json.return_value = {"items": ["item1"]}
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_resp_items):
        assert await admin_module._fno_account_exists("acc1") is True

    # 200 with data
    mock_resp_data = MagicMock(status_code=200)
    mock_resp_data.json.return_value = {"data": [1, 2]}
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_resp_data):
        assert await admin_module._fno_account_exists("acc1") is True

    # 200 with list
    mock_resp_list = MagicMock(status_code=200)
    mock_resp_list.json.return_value = [{"id": "1"}]
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_resp_list):
        assert await admin_module._fno_account_exists("acc1") is True

    # 200 empty dict
    mock_resp_empty = MagicMock(status_code=200)
    mock_resp_empty.json.return_value = {}
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_resp_empty):
        assert await admin_module._fno_account_exists("acc1") is False

    # 500 error raises HTTPException 502
    mock_resp_500 = MagicMock(status_code=500, text="Internal Server Error")
    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_resp_500):
        with pytest.raises(HTTPException) as exc:
            await admin_module._fno_account_exists("acc1")
        assert exc.value.status_code == 502


@pytest.mark.asyncio
async def test_fno_create_account():
    # Empty id
    with pytest.raises(HTTPException) as exc:
        await admin_module._fno_create_account("", "name")
    assert exc.value.status_code == 400

    # 200 success
    mock_resp_200 = MagicMock(status_code=200)
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp_200):
        res = await admin_module._fno_create_account("acc1", "Acc 1", "desc")
        assert res["created"] is True
        assert res["status"] == "created"

    # 409 already exists
    mock_resp_409 = MagicMock(status_code=409, text="Already exists")
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp_409):
        res = await admin_module._fno_create_account("acc1", "Acc 1")
        assert res["created"] is False
        assert res["status"] == "already_exists"

    # 500 raises 502
    mock_resp_500 = MagicMock(status_code=500, text="Server Error")
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp_500):
        with pytest.raises(HTTPException) as exc:
            await admin_module._fno_create_account("acc1", "Acc 1")
        assert exc.value.status_code == 502


def test_detect_soap_fault_message():
    # Invalid XML
    assert admin_module._detect_soap_fault_message("<<<invalid xml") is None

    # No fault
    no_fault = "<soapenv:Envelope xmlns:soapenv='http://schemas.xmlsoap.org/soap/envelope/'><soapenv:Body/></soapenv:Envelope>"
    assert admin_module._detect_soap_fault_message(no_fault) is None

    # Fault with faultstring
    with_fault = """<soapenv:Envelope xmlns:soapenv='http://schemas.xmlsoap.org/soap/envelope/'>
        <soapenv:Body>
            <soapenv:Fault>
                <faultcode>Server</faultcode>
                <faultstring>Account already linked as sub-account</faultstring>
            </soapenv:Fault>
        </soapenv:Body>
    </soapenv:Envelope>"""
    assert "already linked as sub-account" in admin_module._detect_soap_fault_message(with_fault)


@pytest.mark.asyncio
async def test_fno_add_sub_account():
    # Missing args
    with pytest.raises(HTTPException) as exc:
        await admin_module._fno_add_sub_account("", "sub")
    assert exc.value.status_code == 400

    # Fault already linked
    soap_already = """<soapenv:Envelope xmlns:soapenv='http://schemas.xmlsoap.org/soap/envelope/'>
        <soapenv:Body>
            <soapenv:Fault><faultstring>Already a sub account</faultstring></soapenv:Fault>
        </soapenv:Body>
    </soapenv:Envelope>"""
    mock_resp = MagicMock(status_code=200, text=soap_already)
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp):
        res = await admin_module._fno_add_sub_account("p1", "s1")
        assert res["status"] == "already_linked"

    # Generic fault raises 502
    soap_err = """<soapenv:Envelope xmlns:soapenv='http://schemas.xmlsoap.org/soap/envelope/'>
        <soapenv:Body>
            <soapenv:Fault><faultstring>Database fatal error</faultstring></soapenv:Fault>
        </soapenv:Body>
    </soapenv:Envelope>"""
    mock_resp_err = MagicMock(status_code=200, text=soap_err)
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp_err):
        with pytest.raises(HTTPException) as exc:
            await admin_module._fno_add_sub_account("p1", "s1")
        assert exc.value.status_code == 502

    # HTTP 500 raises 502
    mock_resp_500 = MagicMock(status_code=500, text="Down")
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp_500):
        with pytest.raises(HTTPException) as exc:
            await admin_module._fno_add_sub_account("p1", "s1")
        assert exc.value.status_code == 502

    # Success
    soap_ok = "<soapenv:Envelope xmlns:soapenv='http://schemas.xmlsoap.org/soap/envelope/'><soapenv:Body><ok/></soapenv:Body></soapenv:Envelope>"
    mock_resp_ok = MagicMock(status_code=200, text=soap_ok)
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp_ok):
        res_ok = await admin_module._fno_add_sub_account("p1", "s1")
        assert res_ok["status"] == "linked"


# =========================================================================
# 3. Graph Client wrappers & special admin group helpers
# =========================================================================

@pytest.mark.asyncio
async def test_get_group_and_user_details():
    mock_graph = MagicMock()
    mock_graph.base_url = "https://graph.microsoft.com/v1.0"
    mock_graph.get_app_token = AsyncMock(return_value="fake_token")

    with patch.object(admin_module, "external_graph_client", mock_graph):
        # 404 group
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=404)):
            assert await admin_module._get_group_details_by_id("g1") is None

        # 500 group
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=500, text="Err")):
            assert await admin_module._get_group_details_by_id("g1") is None

        # 200 group
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=200, json=lambda: {"id": "g1", "displayName": "Group 1"})):
            res = await admin_module._get_group_details_by_id("g1")
            assert res["displayName"] == "Group 1"

        # 404 user
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=404)):
            assert await admin_module._get_user_details_by_id("u1") is None

        # 200 user
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=200, json=lambda: {"id": "u1", "mail": "u1@test.com"})):
            res_u = await admin_module._get_user_details_by_id("u1")
            assert res_u["mail"] == "u1@test.com"


@pytest.mark.asyncio
async def test_ensure_special_group_in_admin_panel_list():
    with patch.object(admin_module, "_resolve_admin_panel_special_group", new_callable=AsyncMock) as mock_res, \
         patch.object(admin_module, "get_partner_groups_repo") as mock_repo:

        # None special group
        mock_res.return_value = None
        await admin_module._ensure_special_group_in_admin_panel_list(SUPER_ADMIN_CTX)
        mock_repo.return_value.upsert_group.assert_not_called()

        # Group without ID
        mock_res.return_value = {"displayName": "No Id"}
        await admin_module._ensure_special_group_in_admin_panel_list(SUPER_ADMIN_CTX)
        mock_repo.return_value.upsert_group.assert_not_called()

        # Group admin who does not manage special group
        mock_res.return_value = {"id": "spec-1", "displayName": "Special"}
        await admin_module._ensure_special_group_in_admin_panel_list(GROUP_ADMIN_CTX)
        mock_repo.return_value.upsert_group.assert_not_called()

        # Super admin upserts
        await admin_module._ensure_special_group_in_admin_panel_list(SUPER_ADMIN_CTX)
        mock_repo.return_value.upsert_group.assert_called_once()


# =========================================================================
# 4. Jira Org & User sync helpers
# =========================================================================

@pytest.mark.asyncio
async def test_find_org_and_service_desk_org():
    mock_jira = AsyncMock()
    # Pagination: first page has values, second page is last
    mock_jira.get_all_organizations.side_effect = [
        {"values": [{"id": "1", "name": "Other Org"}], "isLastPage": False},
        {"values": [{"id": "2", "name": "Target Org"}], "isLastPage": True},
    ]

    org_id = await admin_module._find_org_by_name(mock_jira, "Target Org")
    assert org_id == "2"

    # Not found in service desk org
    mock_jira.get_service_desk_organizations.return_value = {"values": [{"id": "99", "name": "Mismatch"}]}
    assert await admin_module._find_service_desk_org_by_name(mock_jira, "sd-1", "Target") is None
    # Found in service desk
    mock_jira.get_service_desk_organizations.return_value = {"values": [{"id": "100", "name": "Target"}]}
    assert await admin_module._find_service_desk_org_by_name(mock_jira, "sd-1", "Target") == "100"


@pytest.mark.asyncio
async def test_ensure_org_for_name():
    mock_jira = AsyncMock()

    # Empty name
    res = await admin_module._ensure_org_for_name(mock_jira, "", "sd-1")
    assert res["success"] is False

    # Exists in service desk
    with patch.object(admin_module, "_find_service_desk_org_by_name", new_callable=AsyncMock, return_value="org-sd-1"):
        res = await admin_module._ensure_org_for_name(mock_jira, "My Org", "sd-1")
        assert res["success"] is True
        assert res["orgId"] == "org-sd-1"

    # Exists globally, link to service desk succeeds
    with patch.object(admin_module, "_find_service_desk_org_by_name", new_callable=AsyncMock, return_value=None), \
         patch.object(admin_module, "_find_org_by_name", new_callable=AsyncMock, return_value="org-glob-1"):
        mock_jira.add_organization_to_service_desk.return_value = {"success": True, "alreadyLinked": False}
        res = await admin_module._ensure_org_for_name(mock_jira, "My Org", "sd-1")
        assert res["success"] is True
        assert res["orgId"] == "org-glob-1"

    # Not found globally -> create org succeeds -> link succeeds with alreadyLinked
    with patch.object(admin_module, "_find_service_desk_org_by_name", new_callable=AsyncMock, return_value=None), \
         patch.object(admin_module, "_find_org_by_name", new_callable=AsyncMock, return_value=None):
        mock_jira.create_organization.return_value = {"success": True, "organization": {"id": "org-new-1"}}
        mock_jira.add_organization_to_service_desk.return_value = {"success": True, "alreadyLinked": True}
        res = await admin_module._ensure_org_for_name(mock_jira, "New Org", "sd-1")
        assert res["success"] is True
        assert res["status"] == "existing_service_desk_org"


@pytest.mark.asyncio
async def test_apply_jsm_partner_group_membership_sync():
    mock_jira = AsyncMock()

    # Jira client None
    with patch.object(admin_module, "get_jira_client", return_value=None):
        res = await admin_module._apply_jsm_partner_group_membership_sync(
            group_id="grp-1", user_email="a@test.com", action="add"
        )
        assert res["status"] == "jira_not_configured"

    with patch.object(admin_module, "get_jira_client", return_value=mock_jira):
        # Customer only group: remove action
        with patch.object(admin_module, "_is_jsm_customer_only_group", new_callable=AsyncMock, return_value=True), \
             patch.object(admin_module, "_resolve_jira_account_id", new_callable=AsyncMock, return_value="jira-acc-1"):
            res = await admin_module._apply_jsm_partner_group_membership_sync(
                group_id="grp-spec", user_email="a@test.com", action="remove"
            )
            assert res["status"] == "customer_only_remove_noop"

        # Customer only group: add action, creates customer if needed
        with patch.object(admin_module, "_is_jsm_customer_only_group", new_callable=AsyncMock, return_value=True), \
             patch.object(admin_module, "_resolve_jira_account_id", new_callable=AsyncMock, side_effect=[None, "jira-acc-2"]):
            mock_jira.create_service_desk_customer.return_value = {"success": True}
            res = await admin_module._apply_jsm_partner_group_membership_sync(
                group_id="grp-spec", user_email="a@test.com", action="add"
            )
            assert res["status"] == "customer_only_ready"
            assert res["accountId"] == "jira-acc-2"

        # Partner group org sync: add action confirmed
        with patch.object(admin_module, "_is_jsm_customer_only_group", new_callable=AsyncMock, return_value=False), \
             patch.object(admin_module, "_get_partner_group_org_name", new_callable=AsyncMock, return_value="Acme Corp"), \
             patch.object(admin_module, "_ensure_org_for_name", new_callable=AsyncMock, return_value={"success": True, "orgId": "org-1"}), \
             patch.object(admin_module, "_resolve_jira_account_id_with_retry", new_callable=AsyncMock, return_value="jira-acc-3"):

            mock_jira.add_users_to_organization.return_value = {"success": True}
            mock_jira.get_user_organizations.return_value = {"values": [{"id": "org-1"}]}

            res = await admin_module._apply_jsm_partner_group_membership_sync(
                group_id="grp-partner", user_email="user@acme.com", action="add"
            )
            assert res["status"] == "added_to_org"

        # Partner group org sync: remove action
        with patch.object(admin_module, "_is_jsm_customer_only_group", new_callable=AsyncMock, return_value=False), \
             patch.object(admin_module, "_get_partner_group_org_name", new_callable=AsyncMock, return_value="Acme Corp"), \
             patch.object(admin_module, "_ensure_org_for_name", new_callable=AsyncMock, return_value={"success": True, "orgId": "org-1"}), \
             patch.object(admin_module, "_resolve_jira_account_id_with_retry", new_callable=AsyncMock, return_value="jira-acc-3"):

            mock_jira.remove_users_from_organization.return_value = {"success": True}
            res = await admin_module._apply_jsm_partner_group_membership_sync(
                group_id="grp-partner", user_email="user@acme.com", action="remove"
            )
            assert res["status"] == "removed_from_org"


@pytest.mark.asyncio
async def test_partner_group_org_name_resolution_fallbacks():
    repo = MagicMock()
    repo.get_group_by_id.return_value = {"logoName": "  Acme Corp  "}
    with patch.object(admin_module, "get_partner_groups_repo", return_value=repo):
        assert await admin_module._get_partner_group_org_name("grp-1") == "Acme Corp"

    repo.get_group_by_id.return_value = {"siteId": "SITE-1"}
    mapping = MagicMock()
    mapping.get_by_id.return_value = {"name": " Mapped Site "}
    with patch.object(admin_module, "get_partner_groups_repo", return_value=repo), \
         patch.object(admin_module, "get_siteid_name_mapping_repo", return_value=mapping):
        assert await admin_module._get_partner_group_org_name("grp-1") == "Mapped Site"

    repo.get_group_by_id.return_value = None
    with patch.object(admin_module, "get_partner_groups_repo", return_value=repo), \
         patch.object(admin_module, "_get_group_display_name", new_callable=AsyncMock, return_value="partner-acme-pyrenees-SITE2"), \
         patch.object(admin_module, "get_siteid_name_mapping_repo", return_value=mapping):
        assert await admin_module._get_partner_group_org_name("grp-2") == "Mapped Site"
        assert mapping.get_by_id.call_args.args[0] == "SITE2"

    with patch.object(admin_module, "get_partner_groups_repo", side_effect=RuntimeError("db offline")), \
         patch.object(admin_module, "_get_group_display_name", new_callable=AsyncMock, return_value="not-a-partner-group"):
        assert await admin_module._get_partner_group_org_name("grp-3") is None


@pytest.mark.asyncio
async def test_apply_jsm_partner_group_membership_sync_failure_states():
    mock_jira = AsyncMock()
    with patch.object(admin_module, "get_jira_client", return_value=mock_jira), \
         patch.object(admin_module, "_is_jsm_customer_only_group", new_callable=AsyncMock, return_value=False), \
         patch.object(admin_module, "_get_partner_group_org_name", new_callable=AsyncMock, return_value="Acme"), \
         patch.object(admin_module, "_ensure_org_for_name", new_callable=AsyncMock, return_value={"success": False, "status": "org_create_failed", "error": "Jira offline"}):
        failed_org = await admin_module._apply_jsm_partner_group_membership_sync(
            group_id="grp-1", user_email="user@example.com", action="add"
        )
    assert failed_org["status"] == "org_create_failed"
    assert failed_org["error"] == "Jira offline"

    with patch.object(admin_module, "get_jira_client", return_value=mock_jira), \
         patch.object(admin_module, "_is_jsm_customer_only_group", new_callable=AsyncMock, return_value=False), \
         patch.object(admin_module, "_get_partner_group_org_name", new_callable=AsyncMock, return_value="Acme"), \
         patch.object(admin_module, "_ensure_org_for_name", new_callable=AsyncMock, return_value={"success": True, "orgId": ""}):
        no_org_id = await admin_module._apply_jsm_partner_group_membership_sync(
            group_id="grp-1", user_email="user@example.com", action="add"
        )
    assert no_org_id["status"] == "org_missing_id"

    with patch.object(admin_module, "get_jira_client", return_value=mock_jira), \
         patch.object(admin_module, "_is_jsm_customer_only_group", new_callable=AsyncMock, return_value=False), \
         patch.object(admin_module, "_get_partner_group_org_name", new_callable=AsyncMock, return_value="Acme"), \
         patch.object(admin_module, "_ensure_org_for_name", new_callable=AsyncMock, return_value={"success": True, "orgId": "org-1"}), \
         patch.object(admin_module, "_resolve_jira_account_id_with_retry", new_callable=AsyncMock, return_value=None), \
         patch("routes.admin.settings.JIRA_SERVICE_DESK_ID", "10"):
        mock_jira.create_service_desk_customer.return_value = {"success": False, "error": "invite rejected"}
        create_failed = await admin_module._apply_jsm_partner_group_membership_sync(
            group_id="grp-1", user_email="user@example.com", action="add"
        )
    assert create_failed["status"] == "customer_create_failed"
    assert create_failed["error"] == "invite rejected"

    with patch.object(admin_module, "get_jira_client", return_value=mock_jira), \
         patch.object(admin_module, "_is_jsm_customer_only_group", new_callable=AsyncMock, return_value=False), \
         patch.object(admin_module, "_get_partner_group_org_name", new_callable=AsyncMock, return_value="Acme"), \
         patch.object(admin_module, "_ensure_org_for_name", new_callable=AsyncMock, return_value={"success": True, "orgId": "org-1"}), \
         patch.object(admin_module, "_resolve_jira_account_id_with_retry", new_callable=AsyncMock, return_value=None), \
         patch("routes.admin.settings.JIRA_SERVICE_DESK_ID", "10"):
        mock_jira.create_service_desk_customer.return_value = {
            "success": True,
            "customer": {"accountId": "jira-customer-1"},
        }
        mock_jira.add_users_to_organization.return_value = {"success": False, "error": "not added"}
        with patch("routes.admin.asyncio.sleep", new_callable=AsyncMock):
            not_confirmed = await admin_module._apply_jsm_partner_group_membership_sync(
                group_id="grp-1", user_email="user@example.com", action="add"
            )
    assert not_confirmed["status"] == "org_add_not_confirmed"
    assert not_confirmed["error"] == "not added; not added; not added"


# =========================================================================
# 5. Enterprise App Assignment helpers
# =========================================================================

@pytest.mark.asyncio
async def test_enterprise_app_assignment_helpers():
    mock_graph = MagicMock()
    mock_graph.base_url = "https://graph.microsoft.com/v1.0"
    mock_graph.get_app_token = AsyncMock(return_value="fake_token")

    with patch.object(admin_module, "external_graph_client", mock_graph):
        # _resolve_app_role_id_for_group_assignment: 403
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=403, text="Forbidden")):
            with pytest.raises(HTTPException) as exc:
                await admin_module._resolve_app_role_id_for_group_assignment("token", "sp-1")
            assert exc.value.status_code == 500

        # _resolve_app_role_id_for_group_assignment: returns assignable role
        roles_payload = {
            "appRoles": [
                {"id": "role-1", "isEnabled": True, "allowedMemberTypes": ["User"]},
            ]
        }
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=200, json=lambda: roles_payload)):
            role_id = await admin_module._resolve_app_role_id_for_group_assignment("token", "sp-1")
            assert role_id == "role-1"

        # _assign_group_to_enterprise_app: already assigned
        existing_assigned = {"value": [{"resourceId": "sp-1", "appRoleId": "role-0"}]}
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=200, json=lambda: existing_assigned)):
            res_assigned = await admin_module._assign_group_to_enterprise_app("grp-1", "sp-1", "Test App")
            assert res_assigned["status"] == "already_assigned"

        # _remove_group_from_enterprise_app: not assigned
        not_assigned = {"value": []}
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=200, json=lambda: not_assigned)):
            res_not = await admin_module._remove_group_from_enterprise_app("grp-1", "sp-1", "Test App")
            assert res_not["status"] == "not_assigned"

        # _remove_group_from_enterprise_app: removed
        assigned_to_remove = {"value": [{"id": "assign-1", "resourceId": "sp-1"}]}
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=MagicMock(status_code=200, json=lambda: assigned_to_remove)), \
             patch("httpx.AsyncClient.delete", new_callable=AsyncMock, return_value=MagicMock(status_code=204)):
            res_rem = await admin_module._remove_group_from_enterprise_app("grp-1", "sp-1", "Test App")
            assert res_rem["status"] == "removed"
            assert res_rem["removedCount"] == 1


# =========================================================================
# 6. Admin Context & Request Serialization
# =========================================================================

def test_normalize_assignment_payload_and_serialize():
    # adminEmails path
    req1 = admin_module.SetGroupAdminsRequest(groupId="grp-1", adminEmails=["User1@mips.com ", "USER2@MIPS.COM"])
    normalized = admin_module._normalize_assignment_payload(req1)
    assert len(normalized) == 2
    assert normalized[0]["email"] == "user1@mips.com"

    # invalid email raises 400
    req_bad = admin_module.SetGroupAdminsRequest(groupId="grp-1", adminEmails=["not-an-email"])
    with pytest.raises(HTTPException) as exc:
        admin_module._normalize_assignment_payload(req_bad)
    assert exc.value.status_code == 400

    # _serialize_request
    serialized = admin_module._serialize_request({
        "requestId": "req-1",
        "groupId": "grp-1",
        "action": "add_user",
        "targetUserEmail": "t@test.com",
        "status": "pending",
        "approvals": ["a@test.com"],
        "internalApprovals": ["b@test.com"],
    })
    assert serialized["requestId"] == "req-1"
    assert serialized["isReadyForExecution"] is True
    assert "a@test.com" in serialized["approvals"]
    assert "b@test.com" in serialized["approvals"]


@pytest.mark.asyncio
async def test_get_admin_context_flow():
    # Graph client None raises 500
    with patch.object(admin_module, "external_graph_client", None):
        mock_req = MagicMock()
        mock_req.cookies = {}
        with pytest.raises(HTTPException) as exc:
            await admin_module.get_admin_context(mock_req)
        assert exc.value.status_code == 500

    mock_graph = MagicMock()
    mock_graph.get_user_groups = AsyncMock(return_value=[{"id": admin_module.ADMIN_GROUP_ID}])

    with patch.object(admin_module, "external_graph_client", mock_graph):
        # 1. Valid session cookie with super admin group
        mock_req = MagicMock()
        mock_req.cookies = {"user_session": "valid_token"}
        with patch("routes.admin.decode_session_token", return_value={"email": "admin@mips.com", "displayName": "Admin", "groups": []}), \
             patch("routes.admin.get_managed_groups_for_admin", return_value=[]):
            ctx = await admin_module.get_admin_context(mock_req)
            assert ctx["role"] == "super_admin"
            assert ctx["isSuperAdmin"] is True

        # 2. Invalid session cookie raises 401
        mock_req.cookies = {"user_session": "bad_token"}
        with patch("routes.admin.decode_session_token", side_effect=ValueError("bad")):
            with pytest.raises(HTTPException) as exc:
                await admin_module.get_admin_context(mock_req)
            assert exc.value.status_code == 401

        # 3. No session cookie verifies with idToken
        mock_req.cookies = {}
        with patch("routes.admin.verify_id_token", return_value={}), \
             patch("routes.admin.extract_user_info", return_value={"mail": "admin@mips.com", "displayName": "Admin"}), \
             patch("routes.admin.require_token_owns_email", new_callable=AsyncMock, return_value={"id": "uid"}), \
             patch("routes.admin.get_managed_groups_for_admin", return_value=[]):
            ctx = await admin_module.get_admin_context(mock_req, idToken="id_tok")
            assert ctx["role"] == "super_admin"

        # 4. No session and no idToken raises 401
        mock_req.cookies = {}
        with pytest.raises(HTTPException) as exc:
            await admin_module.get_admin_context(mock_req, idToken=None)
        assert exc.value.status_code == 401


# =========================================================================
# 7. Additional Admin Route Endpoints
# =========================================================================

def test_membership_requests_routes():
    # 1. List requests
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch.object(admin_module.get_group_membership_requests_repo(), "list_all_requests", return_value=[{"requestId": "r1", "status": "pending"}]):
        res = client.post("/api/admin/group-membership-requests", json={})
        assert res.status_code == 200
        assert len(res.json()["requests"]) == 1

    # 2. List requests for specific group (forbidden)
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=GROUP_ADMIN_CTX), \
         patch("routes.admin.can_manage_group", return_value=False):
        res_forbid = client.post("/api/admin/group-membership-requests", json={"groupId": "other-grp"})
        assert res_forbid.status_code == 403

    # 3. Create membership request (immediately executed)
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.can_manage_group", return_value=True), \
         patch("routes.admin.is_valid_email", return_value=True), \
         patch("routes.admin._assert_domain_policy_allows_target_user", return_value=["test.com"]), \
         patch.object(admin_module.get_group_membership_requests_repo(), "create_request", return_value={"requestId": "r2", "groupId": "grp-1"}), \
         patch("routes.admin._execute_membership_request", new_callable=AsyncMock, return_value={"requestId": "r2", "status": "executed"}):

        res_create = client.post(
            "/api/admin/group-membership-requests/create",
            json={"groupId": "grp-1", "action": "add_user", "targetUserEmail": "user@test.com"}
        )
        assert res_create.status_code == 200
        assert res_create.json()["request"]["status"] == "executed"

    # 4. Approve membership request
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.can_manage_group", return_value=True), \
         patch.object(admin_module.get_group_membership_requests_repo(), "get_request", return_value={"requestId": "r3", "status": "pending"}), \
         patch("routes.admin._execute_membership_request", new_callable=AsyncMock, return_value={"requestId": "r3", "status": "executed"}):

        res_app = client.post(
            "/api/admin/group-membership-requests/approve",
            json={"groupId": "grp-1", "requestId": "r3"}
        )
        assert res_app.status_code == 200
        assert res_app.json()["message"] == "Membership change executed"

    # 5. Reject membership request
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.can_manage_group", return_value=True), \
         patch.object(admin_module.get_group_membership_requests_repo(), "get_request", return_value={"requestId": "r4", "status": "pending"}), \
         patch.object(admin_module.get_group_membership_requests_repo(), "put_request", return_value={"requestId": "r4", "status": "rejected"}):

        res_rej = client.post(
            "/api/admin/group-membership-requests/reject",
            json={"groupId": "grp-1", "requestId": "r4", "reason": "Not approved"}
        )
        assert res_rej.status_code == 200
        assert res_rej.json()["message"] == "Request rejected"


def test_activity_logs_route():
    # 1. Invalid nextCursor raises 400
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX):
        res_bad_cur = client.post("/api/admin/activity-logs", json={"nextCursor": "!!not-base64!!"})
        assert res_bad_cur.status_code == 400

    # 2. Group admin requires groupId
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=GROUP_ADMIN_CTX):
        res_missing_grp = client.post("/api/admin/activity-logs", json={})
        assert res_missing_grp.status_code == 400

    # 3. Super admin query with valid cursor
    cursor_str = base64.urlsafe_b64encode(json.dumps({"logId": "100"}).encode("utf-8")).decode("utf-8")
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch.object(admin_module.get_admin_activity_logs_repo(), "list_logs", return_value=([{"logId": "101", "action": "add_user"}], None)):
        res = client.post("/api/admin/activity-logs", json={"nextCursor": cursor_str})
        assert res.status_code == 200
        data = res.json()
        assert len(data["logs"]) == 1
        assert data["logs"][0]["logId"] == "101"


# =========================================================================
# 8. _execute_membership_request deep branch coverage
# =========================================================================

@pytest.mark.asyncio
async def test_execute_membership_request_add_user_branches():
    mock_graph = MagicMock()
    mock_graph.base_url = "https://graph.microsoft.com/v1.0"
    mock_graph.get_app_token = AsyncMock(return_value="fake_token")

    with patch.object(admin_module, "external_graph_client", mock_graph):
        # 1. Target user not found -> 404
        mock_graph.search_user = AsyncMock(return_value=None)
        req_item = {
            "groupId": "grp-1",
            "action": "add_user",
            "targetUserEmail": "notfound@test.com",
            "updatedAt": "2026-11-05T00:00:00Z",
        }
        with pytest.raises(HTTPException) as exc:
            await admin_module._execute_membership_request(req_item, "actor@test.com")
        assert exc.value.status_code == 404

        # 2. Domain policy fails (no allowed domains) -> 403
        mock_graph.search_user = AsyncMock(return_value={"id": "u-1", "displayName": "U1"})
        with patch.object(admin_module, "_is_domain_policy_exempt_group", return_value=False), \
             patch.object(admin_module, "_get_group_allowed_domains", return_value=[]):
            with pytest.raises(HTTPException) as exc:
                await admin_module._execute_membership_request(req_item, "actor@test.com")
            assert exc.value.status_code == 403

        # 3. Domain policy fails (domain mismatch) -> 403
        with patch.object(admin_module, "_is_domain_policy_exempt_group", return_value=False), \
             patch.object(admin_module, "_get_group_allowed_domains", return_value=["other.com"]):
            with pytest.raises(HTTPException) as exc:
                await admin_module._execute_membership_request(req_item, "actor@test.com")
            assert exc.value.status_code == 403

        # 4. User already in group -> 400
        with patch.object(admin_module, "_is_domain_policy_exempt_group", return_value=True):
            mock_graph.check_user_in_group = AsyncMock(return_value=True)
            with pytest.raises(HTTPException) as exc:
                await admin_module._execute_membership_request(req_item, "actor@test.com")
            assert exc.value.status_code == 400

        # 5. Failed to add user to group -> 500
        with patch.object(admin_module, "_is_domain_policy_exempt_group", return_value=True):
            mock_graph.check_user_in_group = AsyncMock(return_value=False)
            mock_graph.add_user_to_group = AsyncMock(return_value=False)
            with pytest.raises(HTTPException) as exc:
                await admin_module._execute_membership_request(req_item, "actor@test.com")
            assert exc.value.status_code == 500

        # 6. Success path with site sync and logging
        with patch.object(admin_module, "_is_domain_policy_exempt_group", return_value=True), \
             patch.object(admin_module, "_apply_site_group_user_sync", new_callable=AsyncMock, return_value={"applied": True}), \
             patch.object(admin_module, "_log_admin_membership_activity", new_callable=AsyncMock), \
             patch.object(admin_module.get_group_membership_requests_repo(), "put_request", side_effect=lambda x: x):
            mock_graph.check_user_in_group = AsyncMock(return_value=False)
            mock_graph.add_user_to_group = AsyncMock(return_value=True)
            res = await admin_module._execute_membership_request(req_item, "actor@test.com")
            assert res["status"] == "executed"
            assert res["targetUserId"] == "u-1"


@pytest.mark.asyncio
async def test_execute_membership_request_remove_user_branches():
    mock_graph = MagicMock()
    mock_graph.base_url = "https://graph.microsoft.com/v1.0"
    mock_graph.get_app_token = AsyncMock(return_value="fake_token")

    with patch.object(admin_module, "external_graph_client", mock_graph):
        # 1. Target user not found -> 404
        mock_graph.search_user = AsyncMock(return_value=None)
        req_item = {
            "groupId": "grp-1",
            "action": "remove_user",
            "targetUserEmail": "notfound@test.com",
            "updatedAt": "2026-11-05T00:00:00Z",
        }
        with pytest.raises(HTTPException) as exc:
            await admin_module._execute_membership_request(req_item, "actor@test.com")
        assert exc.value.status_code == 404

        # 2. Graph delete fails -> 500
        mock_graph.search_user = AsyncMock(return_value={"id": "u-2", "displayName": "U2"})
        with patch("httpx.AsyncClient.delete", new_callable=AsyncMock, return_value=MagicMock(status_code=500, text="Delete error")):
            with pytest.raises(HTTPException) as exc:
                await admin_module._execute_membership_request(req_item, "actor@test.com")
            assert exc.value.status_code == 500

        # 3. Success path (delete returns 204)
        with patch("httpx.AsyncClient.delete", new_callable=AsyncMock, return_value=MagicMock(status_code=204)), \
             patch.object(admin_module, "_apply_jsm_partner_group_membership_sync", new_callable=AsyncMock, return_value={"applied": True}), \
             patch.object(admin_module, "_log_admin_membership_activity", new_callable=AsyncMock), \
             patch.object(admin_module.get_group_membership_requests_repo(), "put_request", side_effect=lambda x: x):
            res = await admin_module._execute_membership_request(req_item, "actor@test.com")
            assert res["status"] == "executed"
            assert res["targetUserId"] == "u-2"


# =========================================================================
# 9. users-search, group-member-counts, agreement-acceptances routes
# =========================================================================

def test_users_search_route():
    mock_graph = MagicMock()
    mock_graph.base_url = "https://graph.microsoft.com/v1.0"
    mock_graph.get_app_token = AsyncMock(return_value="fake_token")

    # Group admin missing groupId
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=GROUP_ADMIN_CTX):
        res = client.post("/api/admin/users-search", json={})
        assert res.status_code == 400

    # Group with no allowed domains configured returns empty list
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=GROUP_ADMIN_CTX), \
         patch("routes.admin.can_manage_group", return_value=True), \
         patch("routes.admin._is_domain_policy_exempt_group", return_value=False), \
         patch("routes.admin._get_effective_allowed_domains_for_actor", return_value=[]):
        res_empty = client.post("/api/admin/users-search", json={"groupId": "grp-123"})
        assert res_empty.status_code == 200
        assert res_empty.json()["domainPolicyConfigured"] is False

    # Super admin search with query and pagination
    users_page_1 = {
        "value": [
            {"id": "u-1", "displayName": "Alice", "mail": "alice@test.com"},
        ],
        "@odata.nextLink": "https://graph.microsoft.com/v1.0/users?$skiptoken=page2",
    }
    users_page_2 = {
        "value": [
            {"id": "u-2", "displayName": "Bob", "userPrincipalName": "bob@test.com"},
        ],
    }
    with patch.object(admin_module, "external_graph_client", mock_graph), \
         patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("httpx.AsyncClient.get", new_callable=AsyncMock, side_effect=[
             MagicMock(status_code=200, json=lambda: users_page_1),
             MagicMock(status_code=200, json=lambda: users_page_2),
         ]):
        res_search = client.post("/api/admin/users-search", json={"query": "test@test.com"})
        assert res_search.status_code == 200
        data = res_search.json()
        assert len(data["users"]) == 2
        assert data["users"][0]["displayName"] == "Alice"
        assert data["users"][1]["displayName"] == "Bob"


def test_group_member_counts_route():
    # Group admin denied for unmanaged group
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=GROUP_ADMIN_CTX):
        res = client.post("/api/admin/group-member-counts", json={"groupIds": ["grp-unmanaged"]})
        assert res.status_code == 403

    # Super admin success
    mock_graph = MagicMock()
    mock_graph.base_url = "https://graph.microsoft.com/v1.0"
    mock_graph.get_app_token = AsyncMock(return_value="fake_token")
    mock_count_resp = MagicMock(status_code=200, text="5")

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch.object(admin_module, "external_graph_client", mock_graph), \
         patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_count_resp):
        res_ok = client.post("/api/admin/group-member-counts", json={"groupIds": ["grp-1"]})
        assert res_ok.status_code == 200
        assert res_ok.json()["counts"]["grp-1"] == 5


def test_agreement_acceptances_route():
    # Invalid cursor
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX):
        res_bad = client.get("/api/admin/agreement-acceptances?nextCursor=not-valid-b64")
        assert res_bad.status_code == 400

    # First page with total count
    mock_audit = MagicMock()
    mock_audit.list_acceptances.return_value = ([{"acceptanceId": "acc-1", "userEmail": "u@test.com"}], None)
    mock_audit.count_acceptances.return_value = 1

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("services.agreement_acceptance_audit_service.get_agreement_acceptance_audit_service", return_value=mock_audit):
        res = client.get("/api/admin/agreement-acceptances")
        assert res.status_code == 200
        assert res.json()["total"] == 1
        assert len(res.json()["acceptances"]) == 1


@pytest.mark.asyncio
async def test_apply_site_group_user_sync_site_and_non_site_paths():
    graph = MagicMock()
    graph.check_user_in_group = AsyncMock(return_value=True)
    graph.add_user_to_group = AsyncMock(return_value=False)
    graph.get_user = AsyncMock(return_value={})
    graph.update_user = AsyncMock(side_effect=RuntimeError("Graph unavailable"))

    with patch.object(admin_module, "_get_group_display_name", new_callable=AsyncMock, return_value="partner-acme-pyrenees-SITE1"), \
         patch.object(admin_module, "_resolve_fno_portal_users_prod_group_id", new_callable=AsyncMock, return_value="fno-group"), \
         patch.object(admin_module, "external_graph_client", graph), \
         patch.object(admin_module, "_apply_jsm_partner_group_membership_sync", new_callable=AsyncMock, return_value={"applied": True, "status": "added_to_org"}):
        result = await admin_module._apply_site_group_user_sync(
            user_id="user-1",
            user_email="user@example.com",
            group_id="partner-group",
            known_user={"displayName": "User", "companyName": "SITE1"},
        )

    assert result["applied"] is True
    assert result["siteId"] == "SITE1"
    assert result["fnoPortalGroupAssigned"] is True
    assert result["companyNameUpdated"] is True
    graph.add_user_to_group.assert_not_awaited()

    with patch.object(admin_module, "_get_group_display_name", new_callable=AsyncMock, return_value="regular-group"), \
         patch.object(admin_module, "_apply_jsm_partner_group_membership_sync", new_callable=AsyncMock, side_effect=RuntimeError("Jira offline")):
        result = await admin_module._apply_site_group_user_sync(
            user_id="user-1", user_email="user@example.com", group_id="regular-group"
        )
    assert result["applied"] is False
    assert result["jsmSync"]["status"] == "error"

    graph.check_user_in_group = AsyncMock(return_value=False)
    with patch.object(admin_module, "_get_group_display_name", new_callable=AsyncMock, return_value="partner-acme-pyrenees-SITE2"), \
         patch.object(admin_module, "_resolve_fno_portal_users_prod_group_id", new_callable=AsyncMock, return_value="fno-group"), \
         patch.object(admin_module, "external_graph_client", graph), \
         patch.object(admin_module, "_apply_jsm_partner_group_membership_sync", new_callable=AsyncMock, side_effect=RuntimeError("Jira offline")):
        result = await admin_module._apply_site_group_user_sync(
            user_id="user-2", user_email="user2@example.com", group_id="partner-group"
        )
    assert result["fnoPortalGroupAssigned"] is False
    assert result["companyNameUpdated"] is False
    assert result["jsmSync"]["status"] == "error"


@pytest.mark.asyncio
async def test_resolve_jira_account_id_with_retry_uses_delays_and_caps_attempts():
    jira_client = MagicMock()
    jira_client.get_user_account_type = AsyncMock(
        side_effect=[None, {"accountId": "  "}, {"accountId": "acct-1"}]
    )
    with patch("routes.admin.asyncio.sleep", new_callable=AsyncMock) as sleep:
        account_id = await admin_module._resolve_jira_account_id_with_retry(
            jira_client,
            "user@example.com",
            attempts=9,
            delays_seconds=[0, 0.1, 0.2],
        )

    assert account_id == "acct-1"
    assert jira_client.get_user_account_type.await_count == 3
    assert [call.args[0] for call in sleep.await_args_list] == [0.1, 0.2]

    jira_client.get_user_account_type = AsyncMock(return_value={"accountId": None})
    with patch("routes.admin.asyncio.sleep", new_callable=AsyncMock) as sleep:
        assert await admin_module._resolve_jira_account_id_with_retry(
            jira_client, "missing@example.com", attempts=0
        ) is None
    sleep.assert_not_awaited()

