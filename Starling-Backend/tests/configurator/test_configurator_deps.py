"""Tests for configurator Entra entitlement cache in deps."""

import asyncio
from unittest.mock import AsyncMock, patch

import pytest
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


def test_resolve_logo_entitlements_uses_cache_on_second_call():
    async def run() -> None:
        graph_user = {"id": "entra-user-1"}
        with patch(
            "configurator.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(AsyncMock(), graph_user, "external"),
        ) as resolve_mock, patch(
            "configurator.deps.logo_id_and_allowed_ip_ids_from_display_names",
            return_value=("acme", frozenset({"ip2401"})),
        ):
            client = resolve_mock.return_value[0]
            client.get_user_group_display_names = AsyncMock(
                return_value=["MIPS-Employees", "partner-Acme-ip2401-acme"]
            )

            first = await deps._resolve_logo_entitlements("User@Example.com")
            second = await deps._resolve_logo_entitlements("user@example.com")

        assert first == (
            "acme",
            _PUBLISHED_IP_IDS | frozenset({"ip2401"}),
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
            "configurator.deps.logo_id_and_allowed_ip_ids_from_display_names",
            return_value=("acme", frozenset({"ip2401"})),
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

        assert result == ("acme", _PUBLISHED_IP_IDS | frozenset({"ip2401"}), frozenset())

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

            logo_id, ip_ids, _names = await deps._resolve_logo_entitlements(
                "user@example.com"
            )

        assert logo_id == "acme"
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
            "configurator.deps.logo_id_and_allowed_ip_ids_from_display_names",
            return_value=("acme", frozenset({"ip2401"})),
        ):
            client = resolve_mock.return_value[0]
            client.get_user_group_display_names = AsyncMock(
                return_value=["MIPS-Employees", "partner-Acme-ip2401-acme"]
            )

            logo_id, ip_ids, _names = await deps._resolve_logo_entitlements(
                "user@example.com"
            )

        assert logo_id == "acme"
        assert ip_ids == _PUBLISHED_IP_IDS | frozenset({"ip2401"})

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
            "configurator.deps.logo_id_and_allowed_ip_ids_from_display_names",
            side_effect=[
                ("logo-a", frozenset({"ip2401"})),
                ("logo-b", frozenset({"ip8527"})),
                ("logo-c", frozenset({"ip3878"})),
                ("logo-a", frozenset({"ip2401"})),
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
