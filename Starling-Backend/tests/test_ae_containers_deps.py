"""Tests for AE container admin auth (cookie session vs bearer/Graph)."""

import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from ae_containers import deps
from utils.session import create_session_token

AE_ADMIN_GROUP = deps.AE_CONTAINERS_ADMIN_GROUP_ID

_USER = {
    "userId": "admin@mips.com",
    "email": "admin@mips.com",
    "displayName": "Admin",
    "logoId": None,
    "allowedIpIds": frozenset(),
    "entraGroupDisplayNames": frozenset(),
}


def test_require_ae_admin_allows_cookie_with_admin_group():
    session = create_session_token("admin@mips.com", [AE_ADMIN_GROUP], "Admin")

    async def run() -> None:
        result = await deps.require_ae_admin(user=_USER, user_session=session)
        assert result is _USER

    asyncio.run(run())


def test_require_ae_admin_rejects_cookie_without_admin_group():
    session = create_session_token("admin@mips.com", ["some-other-group"], "Admin")

    async def run() -> None:
        with pytest.raises(HTTPException) as exc_info:
            await deps.require_ae_admin(user=_USER, user_session=session)
        assert exc_info.value.status_code == 403
        assert exc_info.value.detail == "AE admin access required"

    asyncio.run(run())


def test_require_ae_admin_bearer_uses_graph_group_ids():
    graph_user = {"id": "entra-user-1"}
    client = AsyncMock()
    client.get_user_group_memberships = AsyncMock(return_value=[AE_ADMIN_GROUP])

    async def run() -> None:
        with patch(
            "ae_containers.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(client, graph_user, "external"),
        ) as resolve_mock:
            result = await deps.require_ae_admin(user=_USER, user_session=None)

        assert result is _USER
        resolve_mock.assert_awaited_once_with("admin@mips.com")
        client.get_user_group_memberships.assert_awaited_once_with("entra-user-1")

    asyncio.run(run())


def test_require_ae_admin_bearer_rejects_when_graph_lacks_admin_group():
    graph_user = {"id": "entra-user-1"}
    client = AsyncMock()
    client.get_user_group_memberships = AsyncMock(return_value=["some-other-group"])

    async def run() -> None:
        with patch(
            "ae_containers.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=(client, graph_user, "external"),
        ):
            with pytest.raises(HTTPException) as exc_info:
                await deps.require_ae_admin(user=_USER, user_session=None)
        assert exc_info.value.status_code == 403
        assert exc_info.value.detail == "AE admin access required"

    asyncio.run(run())


def test_early_access_can_view_non_published_but_cannot_admin(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(deps, "AE_CONTAINERS_EARLY_ACCESS_GROUP_ID", "early-access-group")
    session = create_session_token("admin@mips.com", ["early-access-group"], "Early")

    async def run() -> None:
        assert await deps.can_view_all_container_statuses(user=_USER, user_session=session)
        with pytest.raises(HTTPException) as exc_info:
            await deps.require_ae_admin(user=_USER, user_session=session)
        assert exc_info.value.status_code == 403

    asyncio.run(run())


def test_admin_can_view_non_published_statuses():
    session = create_session_token("admin@mips.com", [AE_ADMIN_GROUP], "Admin")

    async def run() -> None:
        assert await deps.can_view_all_container_statuses(user=_USER, user_session=session)

    asyncio.run(run())


def test_regular_user_cannot_view_non_published_statuses():
    session = create_session_token("admin@mips.com", ["some-other-group"], "User")

    async def run() -> None:
        assert not await deps.can_view_all_container_statuses(user=_USER, user_session=session)

    asyncio.run(run())


def test_require_container_editor_roles():
    early_access_group = deps.AE_CONTAINERS_EARLY_ACCESS_GROUP_ID
    admin_session = create_session_token("admin@mips.com", [AE_ADMIN_GROUP], "Admin")
    early_session = create_session_token("admin@mips.com", [early_access_group], "Early")
    both_session = create_session_token(
        "admin@mips.com", [AE_ADMIN_GROUP, early_access_group], "Both"
    )
    other_session = create_session_token("admin@mips.com", ["some-other-group"], "User")

    async def run() -> None:
        assert await deps.require_container_editor(user=_USER, user_session=admin_session) == "admin"
        assert (
            await deps.require_container_editor(user=_USER, user_session=early_session)
            == "early_access"
        )
        assert await deps.require_container_editor(user=_USER, user_session=both_session) == "admin"
        with pytest.raises(HTTPException) as exc_info:
            await deps.require_container_editor(user=_USER, user_session=other_session)
        assert exc_info.value.status_code == 403

    asyncio.run(run())


def test_app_service_principal_is_an_ae_admin():
    app_user = {**_USER, "servicePrincipal": True}

    async def run() -> None:
        with patch(
            "ae_containers.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
        ) as resolve_mock:
            assert await deps.require_ae_admin(user=app_user, user_session=None) is app_user
            assert await deps.can_view_all_container_statuses(user=app_user, user_session=None)
            assert await deps.require_container_editor(user=app_user, user_session=None) == "admin"

        resolve_mock.assert_not_called()

    asyncio.run(run())


def test_require_ae_admin_bearer_rejects_when_graph_user_missing():
    async def run() -> None:
        with patch(
            "ae_containers.deps.resolve_graph_client_and_user_for_email",
            new_callable=AsyncMock,
            return_value=None,
        ):
            with pytest.raises(HTTPException) as exc_info:
                await deps.require_ae_admin(user=_USER, user_session=None)
        assert exc_info.value.status_code == 403
        assert exc_info.value.detail == "AE admin access required"

    asyncio.run(run())
