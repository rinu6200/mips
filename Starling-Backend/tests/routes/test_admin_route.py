import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from fastapi import HTTPException
from fastapi.testclient import TestClient
from application import app
import routes.admin as admin_module

client = TestClient(app)

def test_normalize_email():
    assert admin_module._normalize_email("  Test@Domain.COM  ") == "test@domain.com"
    assert admin_module._normalize_email("") == ""

def test_resolve_graph_user_email():
    user1 = {"mail": "user@example.com"}
    assert admin_module._resolve_graph_user_email(user1) == "user@example.com"

    user2 = {"identities": [{"issuerAssignedId": "identity@example.com"}]}
    assert admin_module._resolve_graph_user_email(user2) == "identity@example.com"

    user3 = {"otherMails": ["other@example.com"]}
    assert admin_module._resolve_graph_user_email(user3) == "other@example.com"

    user4 = {"userPrincipalName": "upn@example.com"}
    assert admin_module._resolve_graph_user_email(user4) == "upn@example.com"

def test_extract_email_domain():
    assert admin_module._extract_email_domain("user@company.com") == "company.com"
    assert admin_module._extract_email_domain("invalid-email") == ""

def test_normalize_available_domains():
    domains = [" @Example.com ", "TEST.ORG", "", None, "example.com"]
    assert admin_module._normalize_available_domains(domains) == ["example.com", "test.org"]
    assert admin_module._normalize_available_domains(None) == []

def test_normalize_group_identifier():
    assert admin_module._normalize_group_identifier("  Group 123!@#  ") == "group-123"

def test_scoped_rate_limit_identifier():
    assert admin_module._scoped_rate_limit_identifier("127.0.0.1", "admin") == "127.0.0.1:admin"

def test_build_partner_group_display_name():
    assert admin_module._build_partner_group_display_name("logo 1", "site 2", "pyrenees") == "partner-logo-1-pyrenees-site-2"
    assert admin_module._build_partner_group_display_name("logo 1", "site 2", "mips") == "partner-logo-1-mips-site-2"
    with pytest.raises(ValueError):
        admin_module._build_partner_group_display_name("logo 1", "site 2", "invalid")

def test_build_group_description():
    desc = admin_module._build_group_description("Logo Name", "Site Name", "Some notes")
    assert "Logo Name: Logo Name" in desc
    assert "Site Name: Site Name" in desc
    assert "Some notes" in desc

def test_is_domain_policy_exempt_group():
    assert admin_module._is_domain_policy_exempt_group(admin_module.SPECIAL_CUSTOMER_ONLY_GROUP_ID) is True
    assert admin_module._is_domain_policy_exempt_group("other-group") is False

def test_domain_policy_allows_target_user():
    with patch("routes.admin._get_group_allowed_domains", return_value=["mips.com"]):
        res = admin_module._assert_domain_policy_allows_target_user("grp-1", {}, "user@mips.com")
        assert res == ["mips.com"]

        with pytest.raises(HTTPException) as exc_info:
            admin_module._assert_domain_policy_allows_target_user("grp-1", {}, "user@other.com")
        assert exc_info.value.status_code == 403

    with patch("routes.admin._get_group_allowed_domains", return_value=[]):
        with pytest.raises(HTTPException) as exc_info:
            admin_module._assert_domain_policy_allows_target_user("grp-1", {}, "user@mips.com")
        assert exc_info.value.status_code == 403

def test_can_manage_group_and_view_group():
    ctx_super = {"role": "super_admin", "managedGroupIds": []}
    ctx_sub = {"role": "group_admin", "managedGroupIds": ["g1"]}
    ctx_ro = {"role": "read_only_admin", "managedGroupIds": []}

    assert admin_module.can_manage_group(ctx_super, "g1") is True
    assert admin_module.can_manage_group(ctx_sub, "g1") is True
    assert admin_module.can_manage_group(ctx_sub, "g2") is False

    assert admin_module.can_view_group(ctx_ro, "g1") is True
    assert admin_module.can_view_group(ctx_sub, "g1") is True
    assert admin_module.can_view_group(ctx_sub, "g2") is False

def test_assert_group_admin_assigned():
    with patch.object(admin_module.get_admin_assignments_repo(), "get_assignment_for_admin", return_value={"adminEmail": "a@b.com"}):
        admin_module._assert_group_admin_assigned("g1", "a@b.com")

    with patch.object(admin_module.get_admin_assignments_repo(), "get_assignment_for_admin", return_value=None):
        with pytest.raises(HTTPException) as exc:
            admin_module._assert_group_admin_assigned("g1", "a@b.com")
        assert exc.value.status_code == 403

def test_fno_base_url_and_headers():
    with patch.object(admin_module.settings, "FNO_BASE_URL", "https://fno.example.com/"):
        assert admin_module._fno_base_url() == "https://fno.example.com"
    with patch.object(admin_module.settings, "FNO_BASE_URL", ""):
        with pytest.raises(HTTPException):
            admin_module._fno_base_url()

    with patch.object(admin_module.settings, "FNO_TOKEN", "token123"):
        headers = admin_module._fno_headers()
        assert headers["Authorization"] == "Bearer token123"
    with patch.object(admin_module.settings, "FNO_TOKEN", ""):
        with pytest.raises(HTTPException):
            admin_module._fno_headers()

def test_detect_soap_fault_message():
    xml_fault = """<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
    <soapenv:Body><soapenv:Fault><faultstring>Account already linked</faultstring></soapenv:Fault></soapenv:Body>
    </soapenv:Envelope>"""
    assert admin_module._detect_soap_fault_message(xml_fault) == "Account already linked"
    assert admin_module._detect_soap_fault_message("invalid xml") is None
    assert admin_module._detect_soap_fault_message("<root></root>") is None

def test_extract_site_id_from_group_name():
    assert admin_module._extract_site_id_from_group_name("partner-logo1-pyrenees-site99") == "site99"
    assert admin_module._extract_site_id_from_group_name("random-group") is None

def test_resolve_fno_group_account_payload():
    mock_repo = MagicMock()
    mock_repo.get_group_by_id.return_value = {
        "logoId": "L1", "siteId": "S1", "logoName": "LN", "siteName": "SN", "displayName": "partner-L1-pyrenees-S1"
    }
    with patch("routes.admin.get_partner_groups_repo", return_value=mock_repo):
        res = admin_module._resolve_fno_group_account_payload("grp-1")
        assert res["logoId"] == "L1"
        assert res["siteId"] == "S1"
