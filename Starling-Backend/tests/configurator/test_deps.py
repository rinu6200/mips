import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi import HTTPException
from configurator.deps import (
    _cache_key_for_email,
    _get_cached_entitlements,
    _set_cached_entitlements,
    _resolve_logo_entitlements,
    _current_user_from_identity,
    get_current_user,
    get_ip_names_registry,
    get_configurator_service,
)

def test_entitlements_caching():
    email = "USER@mips.com"
    logos = {"LOGO1": frozenset(["IP1"])}
    _set_cached_entitlements(email, logos, frozenset(["IP1"]), frozenset(["Group1"]))
    cached = _get_cached_entitlements("user@mips.com")
    assert cached == (logos, frozenset(["IP1"]), frozenset(["Group1"]))

@pytest.mark.asyncio
async def test_resolve_logo_entitlements_success_and_errors():
    email = "uncached@mips.com"

    # User not found in Entra
    with patch("configurator.deps.resolve_graph_client_and_user_for_email", AsyncMock(return_value=None)):
        with pytest.raises(HTTPException) as exc1:
            await _resolve_logo_entitlements(email)
        assert exc1.value.status_code == 404

    # Entra user missing id
    with patch("configurator.deps.resolve_graph_client_and_user_for_email", AsyncMock(return_value=(MagicMock(), {}, "tenant"))):
        with pytest.raises(HTTPException) as exc2:
            await _resolve_logo_entitlements(email)
        assert exc2.value.status_code == 500

    # Non-MIPS employee with no partner groups: allowed through with no entitlements
    mock_client = MagicMock()
    mock_client.get_user_group_display_names = AsyncMock(return_value=["Other-Group"])
    with patch("configurator.deps.resolve_graph_client_and_user_for_email", AsyncMock(return_value=(mock_client, {"id": "uid1"}, "tenant"))), \
         patch("configurator.deps._published_product_ip_ids") as mock_published:
        logos, ip_ids, _ = await _resolve_logo_entitlements("nonemployee@mips.com")
        assert logos == {}
        assert ip_ids == frozenset()
        mock_published.assert_not_called()

    # Several partner groups become one membership per logo, plus published IPs for employees
    published = frozenset(["ip_published"])
    mock_client.get_user_group_display_names = AsyncMock(return_value=["MIPS-Employees", "partner-logoA-ip1-L1", "partner-logoB-ip2-L2"])
    with patch("configurator.deps.resolve_graph_client_and_user_for_email", AsyncMock(return_value=(mock_client, {"id": "uid1"}, "tenant"))), \
         patch("configurator.deps._published_product_ip_ids", return_value=published):
        logos, ip_ids, group_names = await _resolve_logo_entitlements("multilogo@mips.com")
        assert logos["logoA"] == published | frozenset(["ip1"])
        assert logos["logoB"] == published | frozenset(["ip2"])
        assert ip_ids == published | frozenset(["ip1", "ip2"])
        assert "MIPS-Employees" in group_names

    # Valid employee & partner group
    mock_client.get_user_group_display_names = AsyncMock(return_value=["MIPS-Employees", "partner-LogoX-IP100-L10"])
    with patch("configurator.deps.resolve_graph_client_and_user_for_email", AsyncMock(return_value=(mock_client, {"id": "uid1"}, "tenant"))), \
         patch("configurator.deps._published_product_ip_ids", return_value=frozenset(["ip_published"])):
        logos, ip_ids, group_names = await _resolve_logo_entitlements("valid@mips.com")
        assert logos == {"LogoX": frozenset(["ip100", "ip_published"])}
        assert ip_ids == frozenset(["ip100", "ip_published"])
        assert "MIPS-Employees" in group_names

@pytest.mark.asyncio
async def test_get_current_user_cookie_and_bearer_auth():
    # Cookie auth success
    with patch("configurator.deps.decode_session_token", return_value={"email": "cookie@mips.com", "displayName": "Cookie User", "authenticated": True}):
        with patch("configurator.deps._resolve_logo_entitlements", AsyncMock(return_value=({"L1": frozenset(["IP1"])}, frozenset(["IP1"]), frozenset()))):
            user = await get_current_user(user_session="valid_cookie_token")
            assert user["email"] == "cookie@mips.com"
            assert user["displayName"] == "Cookie User"
            assert user["logos"] == {"L1": frozenset(["IP1"])}

    # Invalid cookie token
    with patch("configurator.deps.decode_session_token", side_effect=ValueError("Expired")):
        with pytest.raises(HTTPException) as exc1:
            await get_current_user(user_session="invalid_token")
        assert exc1.value.status_code == 401

    # Unauthenticated cookie token
    with patch("configurator.deps.decode_session_token", return_value={"authenticated": False}):
        with pytest.raises(HTTPException) as exc2:
            await get_current_user(user_session="unauth_token")
        assert exc2.value.status_code == 401

    # Bearer auth success
    mock_bearer = MagicMock()
    mock_bearer.credentials = "bearer_jwt"
    with patch("configurator.deps.verify_access_token", return_value={"sub": "123"}), \
         patch("configurator.deps.require_token_owns_email", new_callable=AsyncMock, return_value={"id": "123"}):
        with patch("configurator.deps.extract_user_info", return_value={"mail": "bearer@mips.com", "displayName": "Bearer User"}):
            with patch("configurator.deps._resolve_logo_entitlements", AsyncMock(return_value=({"L2": frozenset(["IP2"])}, frozenset(["IP2"]), frozenset()))):
                user = await get_current_user(user_session=None, bearer=mock_bearer)
                assert user["email"] == "bearer@mips.com"
                assert user["displayName"] == "Bearer User"
                assert user["logos"] == {"L2": frozenset(["IP2"])}

    # Bearer auth error
    with patch("configurator.deps.verify_access_token", side_effect=ValueError("Invalid Bearer")):
        with pytest.raises(HTTPException) as exc3:
            await get_current_user(user_session=None, bearer=mock_bearer)
        assert exc3.value.status_code == 401

    # Neither cookie nor bearer
    with pytest.raises(HTTPException) as exc4:
        await get_current_user(user_session=None, bearer=None)
    assert exc4.value.status_code == 401

def test_get_ip_names_registry_and_service():
    mock_tables = MagicMock()
    mock_tables.ip_names = MagicMock()

    with patch("configurator.deps._ip_names_registry", None):
        reg = get_ip_names_registry(mock_tables)
        assert reg is not None

        service = get_configurator_service(mock_tables, reg)
        assert service is not None
