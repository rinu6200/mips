"""Route tests for GET /api/configurator/ip-access."""

import asyncio
from functools import partial
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from application import app
from config.settings import settings
from configurator import deps
from configurator.deps import get_current_user, get_ip_names_registry
from configurator.ip_names import IpNameRecord, IpNamesRegistry


@pytest.fixture
def client():
    return TestClient(app)


def _user(
    *,
    logo_id: str | None = None,
    allowed_ip_ids: frozenset[str] = frozenset(),
    logos: dict | None = None,
    entra_group_display_names: frozenset[str] = frozenset(),
) -> dict:
    if logos is None:
        logos = {}
        if logo_id:
            logos = {logo_id: allowed_ip_ids}
    return {
        "userId": "user-1",
        "email": "test@example.com",
        "displayName": "Test User",
        "logos": logos,
        "allowedIpIds": allowed_ip_ids,
        "entraGroupDisplayNames": entra_group_display_names,
    }


def _ip_names_registry() -> IpNamesRegistry:
    registry = MagicMock(spec=IpNamesRegistry)
    snap = MagicMock()
    records = {
        "ip2401": IpNameRecord(ip_id="ip2401", display_name="M8500"),
        "ip8527": IpNameRecord(ip_id="ip8527", display_name="I8500"),
        "ip3878": IpNameRecord(ip_id="ip3878", display_name="P8700"),
    }
    snap.get_by_id.side_effect = lambda ip_id: records.get(ip_id)
    registry.snapshot.return_value = snap
    return registry


@pytest.fixture(autouse=True)
def clear_overrides():
    app.dependency_overrides[get_ip_names_registry] = _ip_names_registry
    yield
    app.dependency_overrides.clear()


def test_ip_access_when_logo_id_none_returns_empty_allowed_ips(client: TestClient):
    app.dependency_overrides[get_current_user] = partial(
        _user, logo_id=None, allowed_ip_ids=frozenset()
    )

    r = client.get("/api/configurator/ip-access")
    assert r.status_code == 200
    assert r.json() == {
        "allowedIpTypesByLogo": {},
        "entraGroupDisplayNames": [],
    }


def test_ip_access_when_logo_id_set_returns_allowed_ip_types(client: TestClient):
    app.dependency_overrides[get_current_user] = partial(
        _user,
        logo_id="acme",
        allowed_ip_ids=frozenset({"ip8527", "ip2401", "ip3878"}),
        entra_group_display_names=frozenset(
            {
                "partner-Acme-ip2401-acme",
                "Some Other Group",
                "partner-Acme-ip3878-acme",
            }
        ),
    )

    r = client.get("/api/configurator/ip-access")
    assert r.status_code == 200
    assert r.json() == {
        "allowedIpTypesByLogo": {
            "acme": {
                "logoId": "acme",
                "logoName": "acme",
                "allowedIpTypes": [
                    {"ipId": "ip2401", "displayName": "M8500"},
                    {"ipId": "ip3878", "displayName": "P8700"},
                    {"ipId": "ip8527", "displayName": "I8500"},
                ],
            }
        },
        "entraGroupDisplayNames": [
            "Some Other Group",
            "partner-Acme-ip2401-acme",
            "partner-Acme-ip3878-acme",
        ],
    }


def test_ip_access_published_ips_for_mips_and_partner_groups_for_others(
    client: TestClient,
):
    table = MagicMock()
    table.scan.return_value = {
        "Items": [
            {"ipId": "ip2401", "displayName": "M8500", "status": "published"},
            {"ipId": "ip8527", "displayName": "I8500", "status": "draft"},
            {"ipId": "ip3878", "displayName": "P8700", "status": "archived"},
        ]
    }
    registry = IpNamesRegistry(table)

    async def entitlements(email: str, groups: list[str]):
        graph_user = {"id": "entra-user"}
        with patch(
            "configurator.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(AsyncMock(), graph_user, "external"),
        ) as resolve_mock, patch(
            "configurator.deps.get_configurator_tables",
            return_value=object(),
        ), patch(
            "configurator.deps.get_ip_names_registry",
            return_value=registry,
        ):
            resolve_mock.return_value[0].get_user_group_display_names = AsyncMock(
                return_value=groups
            )
            return await deps._resolve_logo_entitlements(email)

    with deps._entra_cfg_cache_lock:
        deps._entra_cfg_cache.clear()
    try:
        mips_logos, mips_ips, mips_groups = asyncio.run(
            entitlements(
                "mips@example.com",
                ["MIPS-Employees", "partner-Acme-ip8527-acme"],
            )
        )
        partner_logos, partner_ips, partner_groups = asyncio.run(
            entitlements("partner@example.com", ["partner-Acme-ip3878-acme"])
        )
        mips_logo = next(iter(mips_logos))
        partner_logo = next(iter(partner_logos))
    finally:
        with deps._entra_cfg_cache_lock:
            deps._entra_cfg_cache.clear()

    assert mips_ips == frozenset({"ip2401", "ip8527"})
    assert partner_ips == frozenset({"ip3878"})

    app.dependency_overrides[get_ip_names_registry] = lambda: registry

    app.dependency_overrides[get_current_user] = lambda: _user(
        logo_id=mips_logo,
        allowed_ip_ids=mips_ips,
        logos=mips_logos,
        entra_group_display_names=mips_groups,
    )
    mips_response = client.get("/api/configurator/ip-access")
    assert mips_response.status_code == 200
    assert mips_response.json()["allowedIpTypesByLogo"] == {
        "Acme": {
            "logoId": "Acme",
            "logoName": "Acme",
            "allowedIpTypes": [
                {"ipId": "ip2401", "displayName": "M8500"},
                {"ipId": "ip8527", "displayName": "I8500"},
            ],
        }
    }

    app.dependency_overrides[get_current_user] = lambda: _user(
        logo_id=partner_logo,
        allowed_ip_ids=partner_ips,
        logos=partner_logos,
        entra_group_display_names=partner_groups,
    )
    partner_response = client.get("/api/configurator/ip-access")
    assert partner_response.status_code == 200
    assert partner_response.json()["allowedIpTypesByLogo"] == {
        "Acme": {
            "logoId": "Acme",
            "logoName": "Acme",
            "allowedIpTypes": [{"ipId": "ip3878", "displayName": "P8700"}],
        }
    }


def test_ip_access_production_never_returns_entra_group_names(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    app.dependency_overrides[get_current_user] = partial(
        _user,
        logo_id="acme",
        allowed_ip_ids=frozenset({"ip2401"}),
        entra_group_display_names=frozenset({"Should Not Appear"}),
    )

    r = client.get("/api/configurator/ip-access")
    assert r.status_code == 200
    assert r.json() == {
        "allowedIpTypesByLogo": {
            "acme": {
                "logoId": "acme",
                "logoName": "acme",
                "allowedIpTypes": [{"ipId": "ip2401", "displayName": "M8500"}],
            }
        },
        "entraGroupDisplayNames": [],
    }


def test_ip_access_returns_each_logos_ip_grants(client: TestClient):
    app.dependency_overrides[get_current_user] = lambda: _user(
        logos={
            "logoA": frozenset({"ip2401", "ip8527"}),
            "logoB": frozenset({"ip8527", "ip3878"}),
        }
    )

    r = client.get("/api/configurator/ip-access")
    assert r.status_code == 200
    assert r.json()["allowedIpTypesByLogo"] == {
        "logoA": {
            "logoId": "logoA",
            "logoName": "logoA",
            "allowedIpTypes": [
                {"ipId": "ip2401", "displayName": "M8500"},
                {"ipId": "ip8527", "displayName": "I8500"},
            ],
        },
        "logoB": {
            "logoId": "logoB",
            "logoName": "logoB",
            "allowedIpTypes": [
                {"ipId": "ip3878", "displayName": "P8700"},
                {"ipId": "ip8527", "displayName": "I8500"},
            ],
        },
    }
