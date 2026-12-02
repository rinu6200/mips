import asyncio
from unittest.mock import AsyncMock, MagicMock

import pytest

from services.user_directory_registry import UserDirectoryRegistry, is_usable_agent_record


def _registry(entra_items=None, agents=None, **kwargs):
    scan = AsyncMock(return_value=entra_items if entra_items is not None else [])
    fetch = AsyncMock(return_value=agents if agents is not None else [])
    reg = UserDirectoryRegistry(scan_entra=scan, fetch_agents=fetch, **kwargs)
    return reg, scan, fetch


# --- is_usable_agent_record (decision 5) -------------------------------------

def test_agent_record_without_account_type_is_kept():
    # Real shape from /jira/get-all-agents: no accountType field at all
    assert is_usable_agent_record({"displayName": "Archana", "accountId": "27641", "role": "CAE", "email": "archana.p@tst.com"})


def test_agent_record_explicit_atlassian_is_kept():
    assert is_usable_agent_record({"displayName": "A", "email": "a@mips.com", "accountType": "atlassian"})


def test_agent_record_explicit_non_atlassian_is_dropped():
    assert not is_usable_agent_record({"displayName": "Bot", "email": "bot@mips.com", "accountType": "app"})
    assert not is_usable_agent_record({"displayName": "C", "email": "c@x.com", "accountType": "customer"})


def test_agent_record_without_email_is_dropped():
    assert not is_usable_agent_record({"displayName": "Verno", "accountId": "710bc5"})
    assert not is_usable_agent_record({"displayName": "Verno", "email": ""})
    assert not is_usable_agent_record("not-a-dict")


# --- get_entra_by_email --------------------------------------------------------

@pytest.mark.asyncio
def test_entra_map_built_from_items_and_normalized():
    async def run() -> None:
        reg, scan, _ = _registry(entra_items=[
            {"id": "65458", "displayName": "Roselwelt", "email": "Rosewelt@Test.com"},
            {"id": "1", "displayName": "No Email"},
            {"id": "2", "email": "no-name@test.com"},
            {"id": "3", "displayName": "  ", "email": "blank@test.com"},
            "garbage",
        ])
        assert await reg.get_entra_by_email() == {"rosewelt@test.com": "Roselwelt"}
        assert scan.await_count == 1
    asyncio.run(run())


@pytest.mark.asyncio
def test_entra_cache_hit_skips_scan():
    async def run() -> None:
        reg, scan, _ = _registry(entra_items=[{"displayName": "A", "email": "a@b.com"}])
        await reg.get_entra_by_email()
        await reg.get_entra_by_email()
        await reg.get_entra_by_email()
        assert scan.await_count == 1
    asyncio.run(run())


@pytest.mark.asyncio
def test_entra_scan_failure_caches_empty_and_does_not_raise():
    async def run() -> None:
        scan = AsyncMock(side_effect=RuntimeError("ResourceNotFoundException"))
        reg = UserDirectoryRegistry(scan_entra=scan, fetch_agents=AsyncMock(return_value=[]))
        assert await reg.get_entra_by_email() == {}
        assert await reg.get_entra_by_email() == {}
        assert scan.await_count == 1  # one attempt per TTL window, not per request
    asyncio.run(run())


@pytest.mark.asyncio
def test_entra_concurrent_cold_callers_scan_once():
    async def run() -> None:
        started = asyncio.Event()

        async def slow_scan():
            started.set()
            await asyncio.sleep(0.01)
            return [{"displayName": "A", "email": "a@b.com"}]

        scan = AsyncMock(side_effect=slow_scan)
        reg = UserDirectoryRegistry(scan_entra=scan, fetch_agents=AsyncMock(return_value=[]))
        results = await asyncio.gather(*[reg.get_entra_by_email() for _ in range(5)])
        assert all(r == {"a@b.com": "A"} for r in results)
        assert scan.await_count == 1
    asyncio.run(run())


@pytest.mark.asyncio
def test_entra_cache_expires_after_ttl():
    async def run() -> None:
        reg, scan, _ = _registry(entra_items=[{"displayName": "A", "email": "a@b.com"}], ttl_seconds=0.05)
        await reg.get_entra_by_email()
        await asyncio.sleep(0.08)
        await reg.get_entra_by_email()
        assert scan.await_count == 2
    asyncio.run(run())


# --- get_agent_records ---------------------------------------------------------

@pytest.mark.asyncio
def test_agents_filtered_and_cached():
    async def run() -> None:
        reg, _, fetch = _registry(agents=[
            {"displayName": "Archana", "accountId": "27641", "role": "CAE", "email": "archana.p@tst.com"},
            {"displayName": "Bot", "email": "bot@mips.com", "accountType": "app"},
            {"displayName": "NoMail", "accountId": "x"},
        ])
        agents = await reg.get_agent_records()
        assert [a["email"] for a in agents] == ["archana.p@tst.com"]
        await reg.get_agent_records()
        assert fetch.await_count == 1
    asyncio.run(run())


@pytest.mark.asyncio
def test_agents_failure_caches_empty():
    async def run() -> None:
        fetch = AsyncMock(side_effect=RuntimeError("boom"))
        reg = UserDirectoryRegistry(scan_entra=AsyncMock(return_value=[]), fetch_agents=fetch)
        assert await reg.get_agent_records() == []
        assert await reg.get_agent_records() == []
        assert fetch.await_count == 1
    asyncio.run(run())


@pytest.mark.asyncio
def test_agents_non_list_payload_treated_as_empty():
    async def run() -> None:
        reg, _, _ = _registry(agents={"error": "AccessDenied"})
        assert await reg.get_agent_records() == []
    asyncio.run(run())


# --- get_org_member_records ----------------------------------------------------

@pytest.mark.asyncio
def test_org_members_cached_per_org_id():
    async def run() -> None:
        reg, _, _ = _registry()
        jira = MagicMock()
        jira.get_organization_users = AsyncMock(side_effect=lambda org_id: {
            "values": [{"displayName": f"user@{org_id}.com", "emailAddress": None, "accountId": org_id}]
        })
        a1 = await reg.get_org_member_records("1", jira)
        a2 = await reg.get_org_member_records("2", jira)
        a1_again = await reg.get_org_member_records(1, jira)  # int key normalizes to the same entry
        assert a1[0]["displayName"] == "user@1.com"
        assert a2[0]["displayName"] == "user@2.com"
        assert a1_again is a1
        assert jira.get_organization_users.await_count == 2
    asyncio.run(run())


@pytest.mark.asyncio
def test_org_members_error_result_caches_empty():
    async def run() -> None:
        reg, _, _ = _registry()
        jira = MagicMock()
        jira.get_organization_users = AsyncMock(return_value={"values": [], "error": "403"})
        assert await reg.get_org_member_records("9", jira) == []
        assert await reg.get_org_member_records("9", jira) == []
        assert jira.get_organization_users.await_count == 1
    asyncio.run(run())


@pytest.mark.asyncio
def test_org_members_exception_caches_empty():
    async def run() -> None:
        reg, _, _ = _registry()
        jira = MagicMock()
        jira.get_organization_users = AsyncMock(side_effect=RuntimeError("timeout"))
        assert await reg.get_org_member_records("9", jira) == []
        assert jira.get_organization_users.await_count == 1
    asyncio.run(run())


@pytest.mark.asyncio
def test_entra_name_index_built_from_same_scan():
    async def run() -> None:
        reg, scan, _ = _registry(entra_items=[
            {"displayName": "Binu Martin", "email": "binu.m@test.com"},
            {"displayName": "Binu  Martin", "email": "BINU.other@test.com"},
            {"displayName": "Archana", "email": "archana.p@tst.com"},
        ])
        by_name = await reg.get_entra_by_name()
        by_email = await reg.get_entra_by_email()
        assert by_name == {"binu martin": {"binu.m@test.com", "binu.other@test.com"}, "archana": {"archana.p@tst.com"}}
        assert by_email["binu.other@test.com"] == "Binu  Martin"
        assert scan.await_count == 1
    asyncio.run(run())


@pytest.mark.asyncio
def test_entra_name_index_empty_on_failure():
    async def run() -> None:
        reg = UserDirectoryRegistry(scan_entra=AsyncMock(side_effect=RuntimeError("nope")), fetch_agents=AsyncMock(return_value=[]))
        assert await reg.get_entra_by_name() == {}
    asyncio.run(run())
