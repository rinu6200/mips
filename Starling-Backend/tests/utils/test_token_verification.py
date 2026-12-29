"""
Unit tests for utils/token_verification.py
"""
import pytest
from unittest.mock import patch, MagicMock, AsyncMock
import jwt
from utils import token_verification
from utils.token_verification import (
    get_jwks_client,
    verify_id_token,
    verify_access_token,
    extract_user_info,
    get_user_groups_from_token,
    get_user_partner_groups,
    get_user_site_groups_mapping,
    is_mips_site_for_user,
)


def test_get_jwks_client():
    issuer = "https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc/v2.0"
    with patch("utils.token_verification.PyJWKClient") as mock_client:
        mock_instance = MagicMock()
        mock_client.return_value = mock_instance
        client = get_jwks_client(issuer)
        assert client == mock_instance


def test_verify_id_token_missing_issuer():
    with patch("jwt.get_unverified_header", return_value={"kid": "k1"}), \
         patch("jwt.decode", return_value={}):
        with pytest.raises(ValueError, match="Token missing issuer claim"):
            verify_id_token("fake_token")


def test_verify_id_token_no_tenant_id():
    with patch("jwt.get_unverified_header", return_value={"kid": "k1"}), \
         patch("jwt.decode", return_value={"iss": "https://example.com/no-tenant"}), \
         patch("utils.token_verification.settings.EXTERNAL_AZURE_TENANT_ID", "12345678-1234-1234-1234-123456789abc"):
        with pytest.raises(ValueError, match="Untrusted token issuer"):
            verify_id_token("fake_token")


def test_verify_id_token_missing_client_id():
    token_payload = {"iss": "https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc/v2.0"}
    with patch("jwt.get_unverified_header", return_value={"kid": "k1"}), \
         patch("jwt.decode", return_value=token_payload), \
         patch("utils.token_verification.settings") as mock_settings:
        mock_settings.EXTERNAL_AZURE_CLIENT_ID = ""
        with pytest.raises(ValueError, match="EXTERNAL_AZURE_CLIENT_ID is not configured"):
            verify_id_token("fake_token")


def test_verify_id_token_success():
    tenant = "12345678-1234-1234-1234-123456789abc"
    token_payload = {
        "iss": f"https://{tenant}.ciamlogin.com/{tenant}/v2.0",
        "tid": tenant,
        "aud": "my-client-id",
        "sub": "user-sub",
    }
    with patch("jwt.get_unverified_header", return_value={"kid": "k1"}), \
         patch("jwt.decode", side_effect=[token_payload, token_payload]), \
         patch("utils.token_verification.get_jwks_client") as mock_jwks, \
         patch("utils.token_verification.settings") as mock_settings:
        mock_settings.EXTERNAL_AZURE_CLIENT_ID = "my-client-id"
        mock_settings.EXTERNAL_AZURE_TENANT_ID = tenant
        mock_settings.ENVIRONMENT = "test"

        mock_signing_key = MagicMock()
        mock_signing_key.key = "fake_key"
        mock_jwks.return_value.get_signing_key_from_jwt.return_value = mock_signing_key

        verified = verify_id_token("fake_token")
        assert verified["sub"] == "user-sub"


def test_verify_id_token_expired():
    tenant = "12345678-1234-1234-1234-123456789abc"
    token_payload = {
        "iss": f"https://{tenant}.ciamlogin.com/{tenant}/v2.0",
        "tid": tenant,
        "aud": "my-client-id",
    }
    with patch("jwt.get_unverified_header", return_value={"kid": "k1"}), \
         patch("jwt.decode", side_effect=[token_payload, jwt.ExpiredSignatureError("Expired")]), \
         patch("utils.token_verification.get_jwks_client"), \
         patch("utils.token_verification.settings") as mock_settings:
        mock_settings.EXTERNAL_AZURE_CLIENT_ID = "my-client-id"
        mock_settings.EXTERNAL_AZURE_TENANT_ID = tenant
        mock_settings.ENVIRONMENT = "test"

        with pytest.raises(ValueError, match="Token has expired"):
            verify_id_token("fake_token")


def test_verify_access_token(monkeypatch: pytest.MonkeyPatch):
    tenant = "12345678-1234-1234-1234-123456789abc"
    token_payload = {
        "iss": f"https://login.microsoftonline.com/{tenant}/v2.0",
        "tid": tenant,
    }
    monkeypatch.setattr("utils.token_verification.settings.EXTERNAL_AZURE_TENANT_ID", tenant)
    monkeypatch.setattr("utils.token_verification.settings.NEXT_PUBLIC_AZURE_TENANT_ID", None)
    with patch("jwt.decode", side_effect=[token_payload, {**token_payload, "aud": "api://my-api"}]), \
         patch("utils.token_verification.get_jwks_client") as mock_jwks:
        mock_signing_key = MagicMock()
        mock_signing_key.key = "fake_key"
        mock_jwks.return_value.get_signing_key_from_jwt.return_value = mock_signing_key

        verified = verify_access_token("fake_access_token", aud="api://my-api")
        assert verified["aud"] == "api://my-api"


def test_verify_access_token_missing_issuer():
    with patch("jwt.decode", return_value={}):
        with pytest.raises(ValueError, match="Token missing issuer claim"):
            verify_access_token("fake_access_token", aud="api://my-api")


def test_verify_access_token_expired_and_invalid_tokens():
    with patch("jwt.decode", side_effect=jwt.ExpiredSignatureError("expired")):
        with pytest.raises(ValueError, match="Token has expired"):
            verify_access_token("fake_access_token", aud="api://my-api")

    with patch("jwt.decode", side_effect=jwt.InvalidTokenError("invalid")):
        with pytest.raises(ValueError, match="Token verification failed"):
            verify_access_token("fake_access_token", aud="api://my-api")


@pytest.mark.asyncio
async def test_get_user_partner_groups_graph_error():
    with patch(
        "utils.token_verification.resolve_graph_client_and_user_for_email",
        new_callable=AsyncMock,
        side_effect=RuntimeError("Graph unavailable"),
    ):
        assert await get_user_partner_groups({"email": "user@mips.com"}) == []


def test_get_jwks_client_normalizes_issuer_and_reuses_cache():
    tenant = "12345678-1234-1234-1234-123456789abc"
    issuer = f"https://login.microsoftonline.com/{tenant}/v2.0/"
    token_verification.jwks_clients.clear()
    with patch("utils.token_verification.PyJWKClient") as client_class:
        first = get_jwks_client(issuer)
        second = get_jwks_client(issuer.rstrip("/"))

    assert first is second
    client_class.assert_called_once_with(
        f"https://login.microsoftonline.com/{tenant}/discovery/v2.0/keys",
        cache_keys=True,
    )


def test_extract_user_info():
    payload1 = {
        "email": "user@mips.com",
        "name": "User Name",
        "oid": "oid-1",
        "tid": "tid-1",
        "upn": "upn@mips.com",
    }
    info1 = extract_user_info(payload1)
    assert info1["mail"] == "user@mips.com"
    assert info1["displayName"] == "User Name"
    assert info1["oid"] == "oid-1"

    # Fallback to preferred_username
    payload2 = {"preferred_username": "pref@mips.com"}
    info2 = extract_user_info(payload2)
    assert info2["mail"] == "pref@mips.com"
    assert info2["displayName"] == "pref@mips.com"

    # Missing email raises ValueError
    with pytest.raises(ValueError, match="Could not extract email"):
        extract_user_info({})


def test_get_user_groups_from_token():
    assert get_user_groups_from_token({"groups": ["g1", "g2"]}) == ["g1", "g2"]
    assert get_user_groups_from_token({}) == []


@pytest.mark.asyncio
async def test_get_user_partner_groups():
    # No email in payload
    assert await get_user_partner_groups({}) == []

    # Graph user not found
    with patch("utils.token_verification.resolve_graph_client_and_user_for_email", new_callable=AsyncMock) as mock_resolve:
        mock_resolve.return_value = None
        res = await get_user_partner_groups({"email": "ghost@mips.com"})
        assert res == []

    # Success
    mock_graph = AsyncMock()
    mock_graph.get_user_group_names = AsyncMock(return_value=["partner-logo-pyrenees-site1"])
    with patch("utils.token_verification.resolve_graph_client_and_user_for_email", new_callable=AsyncMock) as mock_resolve:
        mock_resolve.return_value = (mock_graph, {"id": "u-123"}, "external")
        res = await get_user_partner_groups({"email": "user@mips.com"})
        assert res == ["partner-logo-pyrenees-site1"]


@pytest.mark.asyncio
async def test_get_user_site_groups_mapping():
    groups = [
        "partner-100-pyrenees-SITE_PYR",
        "partner-200-mips-SITE_MIPS",
        "random-unmatched-group",
    ]
    with patch("utils.token_verification.get_user_partner_groups", new_callable=AsyncMock) as mock_fetch:
        mock_fetch.return_value = groups
        mapping = await get_user_site_groups_mapping({"email": "user@mips.com"})
        assert mapping.get("SITE_PYR") == "pyrenees"
        assert mapping.get("SITE_MIPS") == "mips"


@pytest.mark.asyncio
async def test_is_mips_site_for_user():
    with patch("utils.token_verification.get_user_site_groups_mapping", new_callable=AsyncMock) as mock_mapping:
        mock_mapping.return_value = {"SITE1": "mips", "SITE2": "pyrenees"}
        assert await is_mips_site_for_user({"email": "user@mips.com"}, "SITE1") is True
        assert await is_mips_site_for_user({"email": "user@mips.com"}, "SITE2") is False
        assert await is_mips_site_for_user({"email": "user@mips.com"}, "UNKNOWN") is False

