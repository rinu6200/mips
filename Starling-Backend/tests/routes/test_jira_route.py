import asyncio
import pytest
from fastapi.testclient import TestClient
from application import app
from routes.session import get_user_session_data
from utils.jira_client import get_jira_client
from config.settings import settings
from config.constants import RESTRICTED_ORG_AGENT_GROUP
from unittest.mock import MagicMock, AsyncMock, patch

@pytest.fixture
def override_deps(mock_session_data, mock_jira_client, monkeypatch):
    # Setup necessary mock returns on mock_jira_client
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountType": "customer", "accountId": "test-account-id"})
    mock_jira_client.get_user_organizations = AsyncMock(return_value={"values": [{"id": "1", "name": "UniTeam"}]})
    mock_jira_client.get_service_desk_organizations = AsyncMock(return_value={"values": [{"id": "1", "name": "UniTeam"}]})
    monkeypatch.setattr(settings, "JIRA_PROJECT_KEY", "PROJ")

    with patch("routes.jira.get_user_session_data", return_value=mock_session_data), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=mock_session_data), \
         patch("routes.jira.validate_user_session", return_value=mock_session_data), patch("features.jira.services.ticket_query_service.validate_user_session", return_value=mock_session_data), \
         patch("routes.jira.get_jira_client", return_value=mock_jira_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_jira_client), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.get_user_session_data", return_value=mock_session_data), \
         patch("features.jira.services.support_request_service.get_jira_client", return_value=mock_jira_client), \
         patch("features.jira.services.support_request_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_jira_client), \
         patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=mock_session_data), \
         patch("features.jira.services.ticket_query_service.validate_user_session", return_value=mock_session_data):
        yield

def test_get_organization_success(test_client, override_deps, mock_session_data):
    response = test_client.get("/api/jira/organization", cookies={"user_session": "valid-session"})
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert len(data["organizations"]) > 0
    assert data["organizations"][0]["key"] == settings.JIRA_PROJECT_KEY
    assert data["organizations"][0]["id"] == "1"

def test_get_organization_no_session(test_client):
    response = test_client.get("/api/jira/organization")
    assert response.status_code == 401

@pytest.mark.asyncio
def test_get_tickets_success(test_client, override_deps, mock_jira_client, mock_jira_response):
    async def run()-> None:
        mock_jira_client.search_tickets.return_value = mock_jira_response
        
        response = test_client.post("/api/jira/tickets/search", cookies={"user_session": "valid-session"}, json={"maxResults": 20})
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["total"] == 1
        assert data["tickets"][0]["issueKey"] == "PROJ-1"
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_tickets_client_error(test_client, override_deps, mock_jira_client):
    async def run()-> None:
        mock_jira_client.search_tickets.return_value = {"error": "JIRA Down", "status_code": 503}
        
        response = test_client.post("/api/jira/tickets/search", cookies={"user_session": "valid-session"}, json={"maxResults": 20})
        assert response.status_code == 503
        assert response.json()["detail"] == "JIRA Down"
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_ticket_detail_success(test_client, override_deps, mock_jira_client):
    async def run()-> None:
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value={
            "key": "PROJ-1",
            "summary": "Detail View",
            "reporterAccountId": "test-account-id"
        })

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["ticket"]["key"] == "PROJ-1"
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_ticket_detail_agent_reporter_resolves_email_from_dynamodb(test_client, override_deps, mock_jira_client):
    async def run() -> None:
        agent_account_id = "712020:9f823a61-2966-4096-8000-ee7a21b7849a"
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value={
            "key": "PROJ-1",
            "summary": "Agent reported ticket",
            "reporter": "mamatha.rao",
            "reporterEmail": None,
            "reporterAccountId": agent_account_id,
        })
        mock_jira_client.get_user_account_info = AsyncMock(return_value={"accountId": agent_account_id, "displayName": "mamatha.rao"})
        mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": agent_account_id, "displayName": "mamatha.rao", "accountType": "atlassian"})

        with patch("routes.jira.DynamoDbService"), patch("features.jira.services.ticket_query_service.DynamoDbService") as mock_dynamo_cls:
            mock_dynamo_instance = MagicMock()
            mock_dynamo_instance.get_agent_by_account_id = AsyncMock(return_value={
                "accountId": agent_account_id,
                "displayName": "mamatha.rao",
                "email": "mamatha.rao@mips.com"
            })
            mock_dynamo_cls.return_value = mock_dynamo_instance

            response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
            assert response.status_code == 200
            data = response.json()
            assert data["success"] is True
            assert data["ticket"]["reporterEmail"] == "mamatha.rao@mips.com"
            mock_dynamo_instance.get_agent_by_account_id.assert_called_once_with(agent_account_id)
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_ticket_detail_customer_reporter_string_resolves_reporter_email(test_client, override_deps, mock_jira_client):
    async def run() -> None:
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value={
            "key": "PROJ-1",
            "summary": "Customer reported ticket",
            "reporter": "mamatha.rao@globalfoundries.com",
            "reporterEmail": None,
            "reporterAccountId": "test-account-id",
        })

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["ticket"]["reporterEmail"] == "mamatha.rao@globalfoundries.com"
    asyncio.run(run())

def _authorEmail_comments():
    return [
        {"id": "1", "author": "Jane Customer", "authorEmail": "jane@acme.com", "body": {}, "isInternal": False, "attachments": []},
        {"id": "2", "author": "Agent Smith", "authorEmail": "agent@mips.com", "body": {}, "isInternal": True, "attachments": []},
    ]

@pytest.mark.asyncio
def test_get_ticket_detail_authorEmail_customer_view(test_client, override_deps, mock_jira_client):
    async def run() -> None:
        # override_deps defaults get_user_account_type to accountType "customer", accountId "test-account-id"
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value={
            "key": "PROJ-1",
            "summary": "Detail View",
            "reporterAccountId": "test-account-id",
            "comments": _authorEmail_comments(),
        })

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        comments = response.json()["ticket"]["comments"]
        # Internal comment (and its authorEmail) is stripped entirely for customers
        assert len(comments) == 1
        assert comments[0]["id"] == "1"
        assert comments[0]["authorEmail"] == "jane@acme.com"
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_ticket_detail_authorEmail_agent_view(test_client, override_deps, mock_jira_client):
    async def run() -> None:
        mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountType": "atlassian", "accountId": "agent-account-id"})
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value={
            "key": "PROJ-1",
            "summary": "Detail View",
            "reporterAccountId": "test-account-id",
            "comments": _authorEmail_comments(),
        })

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        comments = response.json()["ticket"]["comments"]
        # Agents see both public and internal comments, authorEmail intact on both
        assert len(comments) == 2
        assert {c["authorEmail"] for c in comments} == {"jane@acme.com", "agent@mips.com"}
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_ticket_comments_authorEmail_customer_view(test_client, override_deps, mock_jira_client):
    async def run() -> None:
        mock_jira_client.get_issue_comments = AsyncMock(return_value=_authorEmail_comments())

        response = test_client.get("/api/jira/tickets/PROJ-1/comments", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        comments = response.json()["comments"]
        assert len(comments) == 1
        assert comments[0]["authorEmail"] == "jane@acme.com"
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_ticket_comments_authorEmail_agent_view(test_client, override_deps, mock_jira_client):
    async def run() -> None:
        mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountType": "atlassian", "accountId": "agent-account-id"})
        mock_jira_client.get_issue_comments = AsyncMock(return_value=_authorEmail_comments())

        response = test_client.get("/api/jira/tickets/PROJ-1/comments", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        comments = response.json()["comments"]
        assert len(comments) == 2
        assert {c["authorEmail"] for c in comments} == {"jane@acme.com", "agent@mips.com"}
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_linked_requests_agent_without_group_blocked(test_client, mock_jira_client):
    async def run() -> None:
        agent_session = {
            "email": "agent@mips.com",
            "name": "Agent User",
            "accountType": "atlassian",
            "groups": ["some-regular-group"]
        }
        mock_jira_client.get_linked_issues = AsyncMock(return_value={
            "success": False,
            "status_code": 404,
            "error": "Ticket not found"
        })

        with patch("routes.jira.validate_user_session", return_value=agent_session), patch("features.jira.services.ticket_query_service.validate_user_session", return_value=agent_session), \
             patch("routes.jira.get_jira_client", return_value=mock_jira_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_jira_client), \
             patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True):
            response = test_client.get("/api/jira/linked-requests?ticket_key=RESTRICTED-1", cookies={"user_session": "valid-session"})
            assert response.status_code == 404
            assert response.json()["detail"] == "Ticket not found"

            # Verify exclude_restricted=True was passed to jira_client
            mock_jira_client.get_linked_issues.assert_called_once_with("RESTRICTED-1", exclude_restricted=True)
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_linked_requests_path_agent_without_group_blocked(test_client, mock_jira_client):
    async def run() -> None:
        agent_session = {
            "email": "agent@mips.com",
            "name": "Agent User",
            "accountType": "atlassian",
            "groups": ["some-regular-group"]
        }
        mock_jira_client.get_linked_issues = AsyncMock(return_value={
            "success": False,
            "status_code": 404,
            "error": "Ticket not found"
        })

        with patch("routes.jira.validate_user_session", return_value=agent_session), patch("features.jira.services.ticket_query_service.validate_user_session", return_value=agent_session), \
             patch("routes.jira.get_jira_client", return_value=mock_jira_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_jira_client), \
             patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True):
            response = test_client.get("/api/jira/tickets/RESTRICTED-1/linked-requests", cookies={"user_session": "valid-session"})
            assert response.status_code == 404
            assert response.json()["detail"] == "Ticket not found"

            mock_jira_client.get_linked_issues.assert_called_once_with("RESTRICTED-1", exclude_restricted=True)
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_all_linked_requests_agent_exclude_restricted(test_client, mock_jira_client):
    async def run() -> None:
        # Agent without restricted group
        agent_without_group = {
            "email": "agent@mips.com",
            "name": "Agent User",
            "accountType": "atlassian",
            "groups": []
        }
        mock_jira_client.get_all_linked_issues = AsyncMock(return_value={
            "success": True,
            "linked_issues": [],
            "total": 0
        })

        with patch("routes.jira.validate_user_session", return_value=agent_without_group), patch("features.jira.services.ticket_query_service.validate_user_session", return_value=agent_without_group), \
             patch("routes.jira.get_jira_client", return_value=mock_jira_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_jira_client), \
             patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True):
            response = test_client.get("/api/jira/linked-requests", cookies={"user_session": "valid-session"})
            assert response.status_code == 200
            mock_jira_client.get_all_linked_issues.assert_called_once_with(site_ids=None, exclude_restricted=True)

        # Agent WITH restricted group
        mock_jira_client.get_all_linked_issues.reset_mock()
        agent_with_group = {
            "email": "agent@mips.com",
            "name": "Agent User",
            "accountType": "atlassian",
            "groups": [RESTRICTED_ORG_AGENT_GROUP]
        }
        with patch("routes.jira.validate_user_session", return_value=agent_with_group), patch("features.jira.services.ticket_query_service.validate_user_session", return_value=agent_with_group), \
             patch("routes.jira.get_jira_client", return_value=mock_jira_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_jira_client), \
             patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True):
            response = test_client.get("/api/jira/linked-requests", cookies={"user_session": "valid-session"})
            assert response.status_code == 200
            mock_jira_client.get_all_linked_issues.assert_called_once_with(site_ids=None, exclude_restricted=False)
    asyncio.run(run())



# --- Legacy comment authorEmail backfill (P2 of STARLINGEX-422) ------------------

from services.user_directory_registry import UserDirectoryRegistry


def _legacy_comments():
    return [
        {"id": "1", "author": "Anil Khandal", "authorEmail": None, "body": {}, "isInternal": False, "attachments": []},
        {"id": "2", "author": "Archana", "authorEmail": None, "body": {}, "isInternal": True, "attachments": []},
        {"id": "3", "author": "Jane Customer", "authorEmail": "jane@acme.com", "body": {}, "isInternal": False, "attachments": []},
    ]


def _legacy_ticket(**overrides):
    ticket = {
        "key": "PROJ-1",
        "summary": "Detail View",
        "reporterAccountId": "test-account-id",
        "reporterEmail": None,
        "watchers": [],
        "internalCc": [],
        "organizations": [{"id": "1", "name": "UniTeam"}],
        "comments": _legacy_comments(),
    }
    ticket.update(overrides)
    return ticket


@pytest.fixture
def directory(mock_jira_client):
    """Fresh registry with injected loaders, patched into routes.jira for one test."""
    scan = AsyncMock(return_value=[
        {"id": "1", "displayName": "Anil Khandal", "email": "akhandal@test.com"},
        {"id": "2", "displayName": "Archana", "email": "archana.p@tst.com"},
    ])
    fetch = AsyncMock(return_value=[
        {"displayName": "Archana", "accountId": "27641", "role": "CAE", "email": "archana.p@tst.com"},
    ])
    mock_jira_client.get_organization_users = AsyncMock(return_value={"values": [
        {"accountId": "1-a763d6ca5e09", "displayName": "akhandal@test.com", "emailAddress": None},
    ]})
    registry = UserDirectoryRegistry(scan_entra=scan, fetch_agents=fetch)
    with patch("features.jira.helpers.helper.get_user_directory_registry", return_value=registry):
        yield {"scan": scan, "fetch": fetch, "registry": registry}


def _as_agent(mock_jira_client):
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountType": "atlassian", "accountId": "agent-account-id"})


@pytest.mark.asyncio
def test_legacy_backfill_gate_makes_no_directory_calls(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=_legacy_ticket(comments=_authorEmail_comments()))

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        assert directory["scan"].await_count == 0
        assert directory["fetch"].await_count == 0
        assert mock_jira_client.get_organization_users.await_count == 0
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_resolves_via_org_member_and_agent_roster(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=_legacy_ticket())

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["ticket"]["comments"]}
        assert by_id == {
            "1": "akhandal@test.com",   # org member: email-shaped displayName -> Entra real name
            "2": "archana.p@tst.com",   # agent roster
            "3": "jane@acme.com",       # already had one; untouched
        }
        mock_jira_client.get_organization_users.assert_awaited_once_with("1")
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_resolves_reporter_via_entra(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        mock_jira_client.get_organization_users = AsyncMock(return_value={"values": []})
        directory["fetch"].return_value = []
        ticket = _legacy_ticket(reporterEmail="akhandal@test.com", organizations=[])
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=ticket)

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["ticket"]["comments"]}
        assert by_id["1"] == "akhandal@test.com"
        assert by_id["2"] == "archana.p@tst.com"  # not on the ticket, but a unique Entra name resolves directory-wide
        assert mock_jira_client.get_organization_users.await_count == 0
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_entra_duplicate_disambiguated_by_ticket_scope(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        # Two Entra users named "Anil Khandal"; only one of them is on this ticket (org member)
        directory["scan"].return_value = [
            {"displayName": "Anil Khandal", "email": "akhandal@test.com"},
            {"displayName": "Anil Khandal", "email": "anil.k@other.com"},
            {"displayName": "Archana", "email": "archana.p@tst.com"},
        ]
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=_legacy_ticket())

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["ticket"]["comments"]}
        assert by_id["1"] == "akhandal@test.com"  # the one connected to the ticket wins
        assert by_id["2"] == "archana.p@tst.com"
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_entra_duplicate_unresolvable_stays_null(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        directory["scan"].return_value = [
            {"displayName": "Anil Khandal", "email": "akhandal@test.com"},
            {"displayName": "Anil Khandal", "email": "anil.k@other.com"},
            {"displayName": "Archana", "email": "archana.p@tst.com"},
        ]
        # Both "Anil Khandal"s are on the ticket -> still ambiguous
        mock_jira_client.get_organization_users = AsyncMock(return_value={"values": [
            {"accountId": "a", "displayName": "akhandal@test.com", "emailAddress": None},
            {"accountId": "b", "displayName": "Anil Khandal", "emailAddress": "anil.k@other.com"},
        ]})
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=_legacy_ticket())

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["ticket"]["comments"]}
        assert by_id["1"] is None
        assert by_id["2"] == "archana.p@tst.com"

        # ...and when neither is on the ticket, also null
        mock_jira_client.get_organization_users = AsyncMock(return_value={"values": []})
        directory["registry"]._org_cache.clear()
        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["ticket"]["comments"]}
        assert by_id["1"] is None
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_jira_alias_does_not_poison_entra_name(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        # Entra: agent "Binu Martin" and customer "Binu Martin (Customer)". The customer's *Jira* profile
        # name is plain "Binu Martin" — that alias must not block the agent's exact Entra match.
        directory["scan"].return_value = [
            {"displayName": "Binu Martin", "email": "binu.m@test.com"},
            {"displayName": "Binu Martin (Customer)", "email": "binu.martin@test.com"},
        ]
        directory["fetch"].return_value = [{"displayName": "Binu Martin", "accountId": "ag1", "email": "binu.m@test.com"}]
        mock_jira_client.get_organization_users = AsyncMock(return_value={"values": [
            {"accountId": "c1", "displayName": "Binu Martin", "emailAddress": "binu.martin@test.com"},
        ]})
        ticket = _legacy_ticket()
        ticket["comments"] = [
            {"id": "1", "author": "Binu Martin", "authorEmail": None, "body": {}, "isInternal": False, "attachments": []},
            {"id": "2", "author": "Binu Martin (Customer)", "authorEmail": None, "body": {}, "isInternal": False, "attachments": []},
        ]
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=ticket)

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["ticket"]["comments"]}
        assert by_id == {"1": "binu.m@test.com", "2": "binu.martin@test.com"}
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_assignee_email_comes_from_roster(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        # Two Entra "Archana"s; the assignee (known only by accountId) is one of them -> roster supplies the email
        directory["scan"].return_value = [
            {"displayName": "Archana", "email": "archana.p@tst.com"},
            {"displayName": "Archana", "email": "archana.other@tst.com"},
            {"displayName": "Anil Khandal", "email": "akhandal@test.com"},
        ]
        mock_jira_client.get_organization_users = AsyncMock(return_value={"values": []})
        ticket = _legacy_ticket(assigneeAccountId="27641", assignee="Archana", organizations=[])
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=ticket)

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["ticket"]["comments"]}
        assert by_id["2"] == "archana.p@tst.com"
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_timeout_still_warms_cache_for_next_request(mock_jira_client, monkeypatch):
    """
    Calls the helper directly on one event loop (TestClient uses a fresh loop per request,
    which would tear the shielded background scan down with it).
    """
    async def run() -> None:
        import routes.jira as jira_routes
        monkeypatch.setattr("features.jira.helpers.helper.LEGACY_AUTHOR_EMAIL_TIMEOUT_SECONDS", 0.05)

        async def slow_scan():
            await asyncio.sleep(0.15)
            return [{"displayName": "Anil Khandal", "email": "akhandal@test.com"}]
        scan = AsyncMock(side_effect=slow_scan)
        registry = UserDirectoryRegistry(scan_entra=scan, fetch_agents=AsyncMock(return_value=[]))

        def comments():
            return [{"id": "1", "author": "Anil Khandal", "authorEmail": None}]

        with patch("features.jira.helpers.helper.get_user_directory_registry", return_value=registry):
            first = comments()
            await jira_routes._resolve_legacy_comment_emails("PROJ-1", first, [], [], mock_jira_client)
            assert first[0]["authorEmail"] is None          # budget honoured

            await asyncio.sleep(0.2)                         # shielded scan completes in the background
            second = comments()
            await jira_routes._resolve_legacy_comment_emails("PROJ-1", second, [], [], mock_jira_client)
            assert second[0]["authorEmail"] == "akhandal@test.com"
            assert scan.await_count == 1                     # served from the warmed cache, not re-scanned
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_never_uses_service_account(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        # Reporter collapsed to the shared Jira service account (tickets created without raiseOnBehalfOf)
        ticket = _legacy_ticket(reporterEmail=mock_jira_client.api_email, organizations=[])
        ticket["comments"] = [{"id": "9", "author": "Starling Service", "authorEmail": None, "body": {}, "isInternal": False, "attachments": []}]
        directory["scan"].return_value = [{"displayName": "Starling Service", "email": mock_jira_client.api_email}]
        directory["fetch"].return_value = []
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=ticket)

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        assert response.json()["ticket"]["comments"][0]["authorEmail"] is None
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_failure_does_not_break_ticket(test_client, override_deps, mock_jira_client):
    async def run() -> None:
        _as_agent(mock_jira_client)
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=_legacy_ticket())

        with patch("features.jira.helpers.helper.get_user_directory_registry", side_effect=RuntimeError("registry exploded")):
            response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["ticket"]["comments"]}
        assert by_id == {"1": None, "2": None, "3": "jane@acme.com"}
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_timeout_returns_comments_unchanged(test_client, override_deps, mock_jira_client, directory, monkeypatch):
    async def run() -> None:
        _as_agent(mock_jira_client)
        import routes.jira as jira_routes
        monkeypatch.setattr("features.jira.helpers.helper.LEGACY_AUTHOR_EMAIL_TIMEOUT_SECONDS", 0.01)

        async def slow_scan():
            await asyncio.sleep(0.2)
            return []
        directory["scan"].side_effect = slow_scan
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=_legacy_ticket())

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["ticket"]["comments"]}
        assert by_id == {"1": None, "2": None, "3": "jane@acme.com"}
    asyncio.run(run())


@pytest.mark.asyncio
def test_legacy_backfill_customer_view_still_filters_internal(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        # override_deps default: customer, accountId test-account-id == reporterAccountId
        mock_jira_client.get_ticket_full_details = AsyncMock(return_value=_legacy_ticket())

        response = test_client.get("/api/jira/tickets/PROJ-1", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        comments = response.json()["ticket"]["comments"]
        assert [c["id"] for c in comments] == ["1", "3"]           # internal comment 2 dropped whole
        assert comments[0]["authorEmail"] == "akhandal@test.com"  # but public legacy comment was resolved
    asyncio.run(run())


@pytest.mark.asyncio
def test_get_ticket_comments_legacy_backfill_agrees_with_detail(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        mock_jira_client.get_issue_comments = AsyncMock(return_value=_legacy_comments())
        mock_jira_client.get_ticket_resolution_context = AsyncMock(return_value={"organizationIds": ["1"], "records": []})

        response = test_client.get("/api/jira/tickets/PROJ-1/comments", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["comments"]}
        assert by_id == {"1": "akhandal@test.com", "2": "archana.p@tst.com", "3": "jane@acme.com"}
        mock_jira_client.get_ticket_resolution_context.assert_awaited_once_with("PROJ-1")
        mock_jira_client.get_organization_users.assert_awaited_once_with("1")
    asyncio.run(run())


@pytest.mark.asyncio
def test_get_ticket_comments_gate_skips_context_fetch(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        mock_jira_client.get_issue_comments = AsyncMock(return_value=_authorEmail_comments())
        mock_jira_client.get_ticket_resolution_context = AsyncMock()

        response = test_client.get("/api/jira/tickets/PROJ-1/comments", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        assert mock_jira_client.get_ticket_resolution_context.await_count == 0
        assert directory["scan"].await_count == 0
    asyncio.run(run())


@pytest.mark.asyncio
def test_get_ticket_comments_context_failure_still_resolves_via_roster(test_client, override_deps, mock_jira_client, directory):
    async def run() -> None:
        _as_agent(mock_jira_client)
        mock_jira_client.get_issue_comments = AsyncMock(return_value=_legacy_comments())
        mock_jira_client.get_ticket_resolution_context = AsyncMock(side_effect=RuntimeError("jira down"))

        response = test_client.get("/api/jira/tickets/PROJ-1/comments", cookies={"user_session": "valid-session"})
        assert response.status_code == 200
        by_id = {c["id"]: c["authorEmail"] for c in response.json()["comments"]}
        assert by_id["2"] == "archana.p@tst.com"  # agent roster needs no ticket context
        assert by_id["1"] == "akhandal@test.com"   # unique Entra name resolves without ticket context too
    asyncio.run(run())


def test_jira_helpers():
    import routes.jira as jira_routes
    from fastapi import HTTPException

    # _normalize_and_validate_email_list
    assert jira_routes._normalize_and_validate_email_list(None) is None
    assert jira_routes._normalize_and_validate_email_list("") is None
    assert jira_routes._normalize_and_validate_email_list("a@mips.com, B@mips.com") == "a@mips.com, b@mips.com"

    with pytest.raises(ValueError):
        jira_routes._normalize_and_validate_email_list(123)

    with pytest.raises(ValueError):
        jira_routes._normalize_and_validate_email_list("invalid-email")

    with pytest.raises(ValueError):
        jira_routes._normalize_and_validate_email_list("a@unauthorized-domain.com")

    # _normalize_tracking_number
    assert jira_routes._normalize_tracking_number(None) is None
    assert jira_routes._normalize_tracking_number("  TRK123  ") == "TRK123"
    assert jira_routes._normalize_tracking_number("") is None

    # _is_uuid_string
    assert jira_routes._is_uuid_string("12345678-1234-1234-1234-1234567890ab") is True
    assert jira_routes._is_uuid_string("invalid-uuid") is False

    # _normalize_adf_document
    assert jira_routes._normalize_adf_document(None) == {"type": "doc", "version": 1, "content": []}
    assert jira_routes._normalize_adf_document({"type": "custom"}) == {"type": "custom"}

    # _try_parse_adf_from_string
    assert jira_routes._try_parse_adf_from_string(None) is None
    doc_str = '{"type": "doc", "version": 1, "content": []}'
    assert jira_routes._try_parse_adf_from_string(doc_str) == {"type": "doc", "version": 1, "content": []}

    # _comment_is_internal_from_jira
    assert jira_routes._comment_is_internal_from_jira({"jsmPublic": False}) is True
    assert jira_routes._comment_is_internal_from_jira({"jsmPublic": True}) is False
    assert jira_routes._comment_is_internal_from_jira({
        "jsmPublic": True,
        "properties": [{"key": "sd.public.comment", "value": {"internal": True}}]
    }) is True

    # _dedupe_starling_author_headers
    adf_dup = {
        "type": "doc",
        "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": "Alice commented:"}]},
            {"type": "paragraph", "content": [{"type": "text", "text": "Bob commented:"}]},
            {"type": "paragraph", "content": [{"type": "text", "text": "Hello world"}]}
        ]
    }
    deduped = jira_routes._dedupe_starling_author_headers(adf_dup)
    assert len(deduped["content"]) == 2

    # _adf_serialized_length
    assert jira_routes._adf_serialized_length({"a": 1}) > 0



def test_create_ticket_implicit_resolution_failure_fails_closed(test_client, override_deps, mock_jira_client):
    with patch("features.jira.services.support_request_service._ensure_requester_account_id", AsyncMock(return_value=None)):
        mock_jira_client.create_service_desk_ticket = AsyncMock()
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 400
        data = response.json()
        assert data["error"] == "Could not find or create a valid account. The ticket cannot be created on your behalf."
        assert "Could not find or create a valid account" in data["details"]
        mock_jira_client.create_service_desk_ticket.assert_not_called()


def test_create_ticket_explicit_email_resolution_failure_fails_closed(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    with patch("features.jira.services.support_request_service._ensure_requester_account_id", AsyncMock(return_value=None)), \
         patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session):
        mock_jira_client.create_service_desk_ticket = AsyncMock()
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "unknown-customer@example.com",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 400
        data = response.json()
        assert data["error"] == "Could not find or create a valid account. The ticket cannot be created on your behalf."
        assert "Could not find a valid account for unknown-customer@example.com" in data["details"]
        mock_jira_client.create_service_desk_ticket.assert_not_called()


def test_create_ticket_implicit_resolution_success(test_client, override_deps, mock_jira_client):
    with patch("features.jira.services.support_request_service._ensure_requester_account_id", AsyncMock(return_value="resolved-customer-acc-id")), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()):
        mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-101"})
        mock_jira_client._make_request = AsyncMock(return_value={"success": True})
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        assert response.json()["issue_key"] == "PROJ-101"
        mock_jira_client.create_service_desk_ticket.assert_called_once()
        called_payload = mock_jira_client.create_service_desk_ticket.call_args[0][0]
        assert called_payload["raiseOnBehalfOf"] == "resolved-customer-acc-id"


def test_create_ticket_explicit_account_id_validation_failure_fails_closed(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"error": "User not found", "status_code": 404})
    mock_jira_client.create_service_desk_ticket = AsyncMock()
    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "invalid-account-id-999",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 400
        data = response.json()
        assert data["error"] == "Could not find or create a valid account. The ticket cannot be created on your behalf."
        assert "Could not find a valid account for invalid-account-id-999" in data["details"]
        mock_jira_client.create_service_desk_ticket.assert_not_called()


def test_create_ticket_explicit_account_id_validation_success(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": "valid-jira-account-id", "active": True})
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-102"})
    mock_jira_client._make_request = AsyncMock(return_value={"success": True})
    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "valid-jira-account-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        assert response.json()["issue_key"] == "PROJ-102"
        mock_jira_client.create_service_desk_ticket.assert_called_once()
        called_payload = mock_jira_client.create_service_desk_ticket.call_args[0][0]
        assert called_payload["raiseOnBehalfOf"] == "valid-jira-account-id"


def test_create_ticket_customer_cross_user_raise_on_behalf_of_forbidden(test_client, override_deps, mock_jira_client, mock_session_data):
    customer_session = {**mock_session_data, "accountType": "customer", "email": "alice@customer.com", "accountId": "alice-acc-id"}
    mock_jira_client.create_service_desk_ticket = AsyncMock()
    with patch("features.jira.routes.get_user_session_data", return_value=customer_session), \
         patch("routes.jira.get_user_session_data", return_value=customer_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=customer_session):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "bob@victim.com",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 403
        data = response.json()
        assert data["error"] == "Customers are not authorized to create tickets on behalf of other users."
        assert data["details"] == "Customers are not authorized to create tickets on behalf of other users."
        mock_jira_client.create_service_desk_ticket.assert_not_called()


def test_create_ticket_customer_self_raise_on_behalf_of_allowed(test_client, override_deps, mock_jira_client, mock_session_data):
    customer_session = {**mock_session_data, "accountType": "customer", "email": "alice@customer.com", "accountId": "alice-acc-id"}
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-103"})
    mock_jira_client._make_request = AsyncMock(return_value={"success": True})
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": "alice-acc-id", "active": True})
    with patch("features.jira.routes.get_user_session_data", return_value=customer_session), \
         patch("routes.jira.get_user_session_data", return_value=customer_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=customer_session), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "alice-acc-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        assert response.json()["issue_key"] == "PROJ-103"
        mock_jira_client.create_service_desk_ticket.assert_called_once()
        called_payload = mock_jira_client.create_service_desk_ticket.call_args[0][0]
        assert called_payload["raiseOnBehalfOf"] == "alice-acc-id"



def test_create_ticket_secondary_update_core_fields_failure_returns_201_with_warning(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": "valid-agent-acc-id", "active": True})
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-104"})
    # Fail the secondary update PUT
    mock_jira_client._make_request = AsyncMock(return_value={"error": "Field customfield_10002 cannot be set", "status_code": 400})
    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()), \
         patch("routes.jira._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.support_request_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "valid-agent-acc-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
                "customfield_10002": [10],
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        data = response.json()
        assert data["issue_key"] == "PROJ-104"
        assert "warning" in data
        assert "Failed to link Organization or Site ID" in data["warning"]
        assert "Field customfield_10002 cannot be set" in data["warning"]


def test_create_ticket_secondary_update_internal_cc_failure_returns_201_with_warning(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": "valid-agent-acc-id", "active": True})
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-105"})
    
    # First call (core fields) succeeds, second call (internal_cc) fails
    mock_jira_client._make_request = AsyncMock(side_effect=[
        {"success": True}, # core fields update succeeds
        {"error": "User in internal_cc not found", "status_code": 400}, # internal_cc fails
    ])
    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002"), \
         patch("features.jira.services.support_request_service.INTERNAL_CC_CUSTOM_FIELD", "customfield_10181"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()) as mock_log:
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "valid-agent-acc-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
                "customfield_10002": [10],
                "internal_cc": [{"accountId": "invalid-agent"}],
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        data = response.json()
        assert data["issue_key"] == "PROJ-105"
        assert "warning" in data
        assert "Failed to attach internal CC recipients" in data["warning"]
        # Ensure internal_cc_recipients was not logged as success
        mock_log.assert_called_once()
        assert mock_log.call_args[1]["internal_cc_recipients"] is None

def test_create_ticket_site_id_lookup_exception_still_attempts_and_attaches_internal_cc(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": "valid-agent-acc-id", "emailAddress": "agent@mips.com", "active": True})
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-106"})
    # Internal-CC PUT succeeds
    mock_jira_client._make_request = AsyncMock(return_value={"success": True})
    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.INTERNAL_CC_CUSTOM_FIELD", "customfield_10181"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()) as mock_log, \
         patch("routes.jira._get_site_ids_from_entra", AsyncMock(side_effect=Exception("Entra lookup connection timeout"))), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", AsyncMock(side_effect=Exception("Entra lookup connection timeout"))), patch("features.jira.services.support_request_service._get_site_ids_from_entra", AsyncMock(side_effect=Exception("Entra lookup connection timeout"))):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "valid-agent-acc-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
                "customfield_10002": [10],
                "internal_cc": [{"accountId": "agent-cc-1"}],
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        data = response.json()
        assert data["issue_key"] == "PROJ-106"
        assert "warning" in data
        assert "Failed to link Organization or Site ID" in data["warning"]
        assert "Entra lookup connection timeout" in data["warning"]
        # Fault isolation verification: internal_cc PUT is still attempted and succeeds despite Site ID failure!
        mock_jira_client._make_request.assert_called_once_with(
            "PUT",
            "/rest/api/3/issue/PROJ-106",
            json_data={"fields": {"customfield_10181": [{"accountId": "agent-cc-1"}]}},
            force_basic=False,
        )
        mock_log.assert_called_once()
        assert mock_log.call_args[1]["internal_cc_recipients"] == [{"accountId": "agent-cc-1"}]


def test_create_ticket_secondary_update_core_put_exception_returns_201_with_warning(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": "valid-agent-acc-id", "active": True})
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-107"})
    # Core PUT fails with exception, but internal-CC PUT is still attempted and succeeds
    mock_jira_client._make_request = AsyncMock(side_effect=[
        Exception("Jira PUT network timeout"),
        {"success": True},
    ])
    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002"), \
         patch("features.jira.services.support_request_service.INTERNAL_CC_CUSTOM_FIELD", "customfield_10181"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()) as mock_log, \
         patch("routes.jira._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.support_request_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "valid-agent-acc-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
                "customfield_10002": [10],
                "internal_cc": [{"accountId": "agent-cc-1"}],
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        data = response.json()
        assert data["issue_key"] == "PROJ-107"
        assert "warning" in data
        assert "Failed to link Organization or Site ID" in data["warning"]
        assert "Jira PUT network timeout" in data["warning"]
        # Fault isolation verification: internal_cc PUT is still attempted and succeeds!
        assert mock_jira_client._make_request.call_count == 2
        mock_log.assert_called_once()
        assert mock_log.call_args[1]["internal_cc_recipients"] == [{"accountId": "agent-cc-1"}]


def test_create_ticket_secondary_update_internal_cc_exception_returns_201_with_warning(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": "valid-agent-acc-id", "active": True})
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-107B"})
    # Core PUT succeeds, but internal-CC PUT raises an unexpected network exception
    mock_jira_client._make_request = AsyncMock(side_effect=[
        {"success": True},
        Exception("Internal CC network error"),
    ])
    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002"), \
         patch("features.jira.services.support_request_service.INTERNAL_CC_CUSTOM_FIELD", "customfield_10181"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()) as mock_log, \
         patch("routes.jira._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.support_request_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "valid-agent-acc-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
                "customfield_10002": [10],
                "internal_cc": [{"accountId": "agent-cc-1"}],
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        data = response.json()
        assert data["issue_key"] == "PROJ-107B"
        assert "warning" in data
        assert "Failed to attach internal CC recipients" in data["warning"]
        assert "Internal CC network error" in data["warning"]
        mock_log.assert_called_once()
        assert mock_log.call_args[1]["internal_cc_recipients"] is None



def test_create_ticket_priority_options_exception_returns_201(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": "valid-agent-acc-id", "active": True})
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-108"})
    mock_jira_client._make_request = AsyncMock(return_value={"success": True})
    # get_jira_priorty_options raises an unexpected exception
    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(side_effect=Exception("Jira priority API timeout"))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()) as mock_log, \
         patch("routes.jira._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.support_request_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "valid-agent-acc-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
                "customfield_10002": [10],
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        data = response.json()
        assert data["issue_key"] == "PROJ-108"
        # Ticket creation succeeds, activity logger was still called with fallback priority
        mock_log.assert_called_once()


def test_create_ticket_activity_logger_exception_returns_201(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "accountType": "atlassian"}
    mock_jira_client.get_user_account_type = AsyncMock(return_value={"accountId": "valid-agent-acc-id", "active": True})
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-109"})
    mock_jira_client._make_request = AsyncMock(return_value={"success": True})
    # activity_logger.log raises an unexpected DynamoDB exception
    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock(side_effect=Exception("DynamoDB connection error"))), \
         patch("routes.jira._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])), patch("features.jira.services.support_request_service._get_site_ids_from_entra", AsyncMock(return_value=["SiteA"])):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "valid-agent-acc-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
                "customfield_10002": [10],
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        data = response.json()
        assert data["issue_key"] == "PROJ-109"


def test_agent_create_ticket_resolves_site_id_from_customer_display_name(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "email": "agent@mips.com", "accountType": "atlassian"}
    # Agent lookup returns agent accountId
    mock_jira_client.get_user_account_type = AsyncMock(side_effect=[
        # 1st call: validating target customer raiseOnBehalfOf (emailAddress is None, but displayName is the customer email)
        {"accountId": "cust-acc-id", "displayName": "customer@globalfoundries.com", "emailAddress": None, "active": True},
        # 2nd call: caller account info
        {"accountId": "agent-acc-id", "accountType": "atlassian", "active": True},
    ])
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-110"})
    mock_jira_client._make_request = AsyncMock(return_value={"success": True})
    mock_entra = AsyncMock(return_value=["SiteGF1", "SiteGF2"])

    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002"), \
         patch("features.jira.services.support_request_service.SITEID_CUSTOM_FIELD", "customfield_10552"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()), \
         patch("routes.jira._get_site_ids_from_entra", mock_entra), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", mock_entra), patch("features.jira.services.support_request_service._get_site_ids_from_entra", mock_entra):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "cust-acc-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
                "customfield_10002": [10],
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        assert response.json()["issue_key"] == "PROJ-110"
        # Verify Entra was called with the target customer email, NOT the acting agent's email
        mock_entra.assert_called_once_with("customer@globalfoundries.com")
        # Verify PUT included customer's Site IDs
        put_call = mock_jira_client._make_request.call_args[1]["json_data"]["fields"]
        assert put_call["customfield_10552"] == "SiteGF1, SiteGF2"


def test_agent_create_ticket_does_not_leak_agent_site_id_when_customer_email_unresolvable(test_client, override_deps, mock_jira_client, mock_session_data):
    agent_session = {**mock_session_data, "email": "agent@mips.com", "accountType": "atlassian"}
    # Customer account has no email and displayName is not an email
    mock_jira_client.get_user_account_type = AsyncMock(side_effect=[
        # 1st call: target customer has no email anywhere
        {"accountId": "cust-unknown-id", "displayName": "Anonymous Customer", "emailAddress": None, "active": True},
        # 2nd call: caller account info
        {"accountId": "agent-acc-id", "accountType": "atlassian", "active": True},
    ])
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-111"})
    mock_jira_client._make_request = AsyncMock(return_value={"success": True})
    mock_entra = AsyncMock(return_value=["AgentSite1"])

    with patch("features.jira.routes.get_user_session_data", return_value=agent_session), \
         patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.support_request_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002"), \
         patch("features.jira.services.support_request_service.SITEID_CUSTOM_FIELD", "customfield_10552"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()), \
         patch("routes.jira._get_site_ids_from_entra", mock_entra), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", mock_entra), patch("features.jira.services.support_request_service._get_site_ids_from_entra", mock_entra):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "cust-unknown-id",
            "requestFieldValues": {
                "summary": "Test Summary",
                "description": "Test Description",
                "priority": "Low",
                "customfield_10002": [10],
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        assert response.json()["issue_key"] == "PROJ-111"
        # Critical security check: Entra must NOT be called with the agent's email!
        mock_entra.assert_not_called()
        # Verify PUT did not include Site ID field
        put_call = mock_jira_client._make_request.call_args[1]["json_data"]["fields"]
        assert "customfield_10552" not in put_call


def test_customer_self_create_ticket_falls_back_to_session_email_for_site_id(test_client, override_deps, mock_jira_client, mock_session_data):
    customer_session = {**mock_session_data, "email": "customer@globalfoundries.com", "accountType": "customer"}
    # Customer raises for themselves, but Jira user has emailAddress: None
    mock_jira_client.get_user_account_type = AsyncMock(return_value={
        "accountId": "cust-self-id", "displayName": "Customer User", "emailAddress": None, "active": True
    })
    mock_jira_client.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-112"})
    mock_jira_client._make_request = AsyncMock(return_value={"success": True})
    mock_entra = AsyncMock(return_value=["SiteGF3"])

    with patch("features.jira.routes.get_user_session_data", return_value=customer_session), \
         patch("routes.jira.get_user_session_data", return_value=customer_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=customer_session), \
         patch("features.jira.services.support_request_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002"), \
         patch("features.jira.services.support_request_service.SITEID_CUSTOM_FIELD", "customfield_10552"), \
         patch("features.jira.services.support_request_service.get_jira_priorty_options", AsyncMock(return_value=({}, {}, {}, {}, {}, {}))), \
         patch("features.jira.services.support_request_service.activity_logger.log", AsyncMock()), \
         patch("routes.jira._get_site_ids_from_entra", mock_entra), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", mock_entra), patch("features.jira.services.support_request_service._get_site_ids_from_entra", mock_entra):
        payload = {
            "serviceDeskId": "1",
            "requestTypeId": "1",
            "raiseOnBehalfOf": "cust-self-id",
            "requestFieldValues": {
                "summary": "Customer Self Summary",
                "description": "Customer Description",
                "priority": "Low",
            },
        }
        response = test_client.post("/api/jira/tickets", cookies={"user_session": "valid-session"}, json=payload)
        assert response.status_code == 201
        assert response.json()["issue_key"] == "PROJ-112"
        # Customer self-service safely falls back to customer session email
        mock_entra.assert_called_once_with("customer@globalfoundries.com")
        put_call = mock_jira_client._make_request.call_args[1]["json_data"]["fields"]
        assert put_call["customfield_10552"] == "SiteGF3"
