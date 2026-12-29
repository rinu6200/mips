"""Tests for configurator Entra entitlement cache in deps."""

import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

from configurator import deps

_PUBLISHED_IP_IDS = frozenset({"ip8527", "ip3878"})


@pytest.fixture(autouse=True)
def clear_entra_cache():
    with deps._entra_cfg_cache_lock:
        deps._entra_cfg_cache.clear()
    yield
    with deps._entra_cfg_cache_lock:
        deps._entra_cfg_cache.clear()


@pytest.fixture(autouse=True)
def all_product_ip_ids():
    with patch(
        "configurator.deps._published_product_ip_ids",
        return_value=_PUBLISHED_IP_IDS,
    ):
        yield


def _logos(logo_id: str, ip_ids: frozenset[str]) -> dict[str, frozenset[str]]:
    return {logo_id: ip_ids}


def test_resolve_logo_entitlements_uses_cache_on_second_call():
    async def run() -> None:
        graph_user = {"id": "entra-user-1"}
        with patch(
            "configurator.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(AsyncMock(), graph_user, "external"),
        ) as resolve_mock, patch(
            "configurator.deps.logo_memberships_from_display_names",
            return_value=_logos("acme", frozenset({"ip2401"})),
        ):
            client = resolve_mock.return_value[0]
            client.get_user_group_display_names = AsyncMock(
                return_value=["MIPS-Employees", "partner-Acme-ip2401-acme"]
            )

            first = await deps._resolve_logo_entitlements("User@Example.com")
            second = await deps._resolve_logo_entitlements("user@example.com")

        allowed = _PUBLISHED_IP_IDS | frozenset({"ip2401"})
        assert first == (
            _logos("acme", allowed),
            allowed,
            frozenset({"MIPS-Employees", "partner-Acme-ip2401-acme"}),
        )
        assert second == first
        resolve_mock.assert_awaited_once()

    asyncio.run(run())


def test_resolve_logo_entitlements_omits_group_names_in_production(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(deps.settings, "ENVIRONMENT", "production")

    async def run() -> None:
        graph_user = {"id": "entra-user-1"}
        with patch(
            "configurator.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(AsyncMock(), graph_user, "external"),
        ) as resolve_mock, patch(
            "configurator.deps.logo_memberships_from_display_names",
            return_value=_logos("acme", frozenset({"ip2401"})),
        ):
            client = resolve_mock.return_value[0]
            client.get_user_group_display_names = AsyncMock(
                return_value=[
                    "MIPS-Employees",
                    "partner-Acme-ip2401-acme",
                    "Secret-Admin-Group",
                ]
            )

            result = await deps._resolve_logo_entitlements("user@example.com")

        allowed = _PUBLISHED_IP_IDS | frozenset({"ip2401"})
        assert result == (_logos("acme", allowed), allowed, frozenset())

    asyncio.run(run())


def test_non_mips_employee_receives_only_explicit_partner_ips():
    async def run() -> None:
        graph_user = {"id": "entra-user-1"}
        with patch(
            "configurator.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(AsyncMock(), graph_user, "external"),
        ) as resolve_mock:
            client = resolve_mock.return_value[0]
            client.get_user_group_display_names = AsyncMock(
                return_value=["partner-Acme-ip2401-acme"]
            )

            logos, ip_ids, _names = await deps._resolve_logo_entitlements(
                "user@example.com"
            )

        assert logos == _logos("Acme", frozenset({"ip2401"}))
        assert ip_ids == frozenset({"ip2401"})

    asyncio.run(run())


def test_mips_employee_receives_published_ips_plus_explicit_groups():
    async def run() -> None:
        graph_user = {"id": "entra-user-1"}
        with patch(
            "configurator.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(AsyncMock(), graph_user, "external"),
        ) as resolve_mock, patch(
            "configurator.deps.logo_memberships_from_display_names",
            return_value=_logos("acme", frozenset({"ip2401"})),
        ):
            client = resolve_mock.return_value[0]
            client.get_user_group_display_names = AsyncMock(
                return_value=["MIPS-Employees", "partner-Acme-ip2401-acme"]
            )

            logos, ip_ids, _names = await deps._resolve_logo_entitlements(
                "user@example.com"
            )

        allowed = _PUBLISHED_IP_IDS | frozenset({"ip2401"})
        assert logos == _logos("acme", allowed)
        assert ip_ids == allowed

    asyncio.run(run())


def test_mips_published_ips_copy_onto_each_logo_and_into_the_union():
    async def run() -> None:
        graph_user = {"id": "entra-user-1"}
        with patch(
            "configurator.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(AsyncMock(), graph_user, "external"),
        ) as resolve_mock:
            client = resolve_mock.return_value[0]
            client.get_user_group_display_names = AsyncMock(
                return_value=[
                    "MIPS-Employees",
                    "partner-logoA-ip1-siteA",
                    "partner-logoB-ip2-siteB",
                ]
            )
            logos, ip_ids, _names = await deps._resolve_logo_entitlements(
                "multi@example.com"
            )

        assert logos["logoA"] == _PUBLISHED_IP_IDS | frozenset({"ip1"})
        assert logos["logoB"] == _PUBLISHED_IP_IDS | frozenset({"ip2"})
        assert ip_ids == _PUBLISHED_IP_IDS | frozenset({"ip1", "ip2"})

    asyncio.run(run())


def test_mips_employee_with_no_logos_receives_published_ips_in_the_union_only():
    async def run() -> None:
        graph_user = {"id": "entra-user-1"}
        with patch(
            "configurator.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(AsyncMock(), graph_user, "external"),
        ) as resolve_mock:
            client = resolve_mock.return_value[0]
            client.get_user_group_display_names = AsyncMock(return_value=["MIPS-Employees"])
            logos, ip_ids, _names = await deps._resolve_logo_entitlements(
                "mips@example.com"
            )

        assert logos == {}
        assert ip_ids == _PUBLISHED_IP_IDS

    asyncio.run(run())


def test_entra_cache_evicts_oldest_when_maxsize_exceeded():
    from cachetools import TTLCache

    async def run() -> None:
        small_cache = TTLCache(maxsize=2, ttl=300)
        graph_user = {"id": "entra-user-1"}
        with patch.object(deps, "_entra_cfg_cache", small_cache), patch(
            "configurator.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(AsyncMock(), graph_user, "external"),
        ) as resolve_mock, patch(
            "configurator.deps.logo_memberships_from_display_names",
            side_effect=[
                _logos("logo-a", frozenset({"ip2401"})),
                _logos("logo-b", frozenset({"ip8527"})),
                _logos("logo-c", frozenset({"ip3878"})),
                _logos("logo-a", frozenset({"ip2401"})),
            ],
        ):
            client = resolve_mock.return_value[0]
            client.get_user_group_display_names = AsyncMock(return_value=["MIPS-Employees"])

            await deps._resolve_logo_entitlements("a@example.com")
            await deps._resolve_logo_entitlements("b@example.com")
            await deps._resolve_logo_entitlements("c@example.com")
            await deps._resolve_logo_entitlements("a@example.com")

        assert resolve_mock.await_count == 4

    asyncio.run(run())


def _bearer() -> HTTPAuthorizationCredentials:
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials="token")


def test_app_api_access_token_receives_published_ips_without_graph_lookup():
    payload = {
        "idtyp": "app",
        "roles": ["App-API-Access"],
        "oid": "afca5700-1580-4366-ba5f-0fba4d74d3f9",
        "azp": "1fb04fb8-7f6e-42a6-bae4-78c846381a47",
    }

    async def run() -> None:
        with patch("configurator.deps.verify_access_token", return_value=payload), patch(
            "configurator.deps.extract_user_info",
        ) as extract_mock:
            user = await deps.get_current_user(user_session=None, bearer=_bearer())

        extract_mock.assert_not_called()
        assert user == {
            "userId": payload["oid"],
            "email": payload["oid"],
            "displayName": "App-API-Access",
            "logos": {},
            "allowedIpIds": _PUBLISHED_IP_IDS,
            "entraGroupDisplayNames": frozenset(),
            "servicePrincipal": True,
        }

    asyncio.run(run())


def test_user_token_with_app_role_keeps_partner_group_checks():
    payload = {
        "roles": ["App-API-Access"],
        "scp": "access_as_user",
        "oid": "user-oid",
        "preferred_username": "user@example.com",
        "name": "User",
    }

    async def run() -> None:
        with patch("configurator.deps.verify_access_token", return_value=payload), patch(
            "configurator.deps.require_token_owns_email",
            new_callable=AsyncMock,
            return_value={"id": "user-oid"},
        ), patch(
            "configurator.deps._resolve_logo_entitlements",
            new_callable=AsyncMock,
            return_value=(None, frozenset({"ip2401"}), frozenset()),
        ) as entitlements:
            user = await deps.get_current_user(user_session=None, bearer=_bearer())

        entitlements.assert_awaited_once_with("user@example.com")
        assert "servicePrincipal" not in user
        assert user["email"] == "user@example.com"
        assert user["allowedIpIds"] == frozenset({"ip2401"})

    asyncio.run(run())


def test_role_without_app_token_type_is_not_a_service_principal():
    async def run() -> None:
        with patch(
            "configurator.deps.verify_access_token",
            return_value={
                "roles": ["App-API-Access"],
                "oid": "afca5700-1580-4366-ba5f-0fba4d74d3f9",
            },
        ):
            with pytest.raises(HTTPException) as exc_info:
                await deps.get_current_user(user_session=None, bearer=_bearer())

        assert exc_info.value.status_code == 401

    asyncio.run(run())


def test_delegated_scope_excludes_app_token_branch():
    async def run() -> None:
        with patch(
            "configurator.deps.verify_access_token",
            return_value={
                "idtyp": "app",
                "scp": "access_as_user",
                "roles": ["App-API-Access"],
                "oid": "afca5700-1580-4366-ba5f-0fba4d74d3f9",
            },
        ):
            with pytest.raises(HTTPException) as exc_info:
                await deps.get_current_user(user_session=None, bearer=_bearer())

        assert exc_info.value.status_code == 401

    asyncio.run(run())


def test_bearer_without_app_role_or_email_is_rejected():
    async def run() -> None:
        with patch(
            "configurator.deps.verify_access_token",
            return_value={"oid": "afca5700-1580-4366-ba5f-0fba4d74d3f9", "roles": []},
        ):
            with pytest.raises(HTTPException) as exc_info:
                await deps.get_current_user(user_session=None, bearer=_bearer())

        assert exc_info.value.status_code == 401

    asyncio.run(run())
