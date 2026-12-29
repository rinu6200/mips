"""
Comprehensive endpoint-level tests for routes/jira.py

Tests routes via TestClient(app) black-box pattern to ensure tests
remain fully valid even if routes/jira.py is split or refactored into
smaller modules.
"""

import pytest
from contextlib import ExitStack
from unittest.mock import MagicMock, AsyncMock, patch
from fastapi.testclient import TestClient
from application import app
from config.settings import settings

client = TestClient(app)

MOCK_SESSION = {
    "email": "user@mips.com",
    "name": "Test User",
    "displayName": "Test User",
    "groups": ["group-1"],
    "accountType": "customer",
    "accountId": "jira-acc-1",
}


@pytest.fixture
def mock_jira_setup(monkeypatch):
    monkeypatch.setattr(settings, "JIRA_PROJECT_KEY", "PROJ")
    monkeypatch.setattr(settings, "JIRA_SERVICE_DESK_ID", "10")
    monkeypatch.setattr(settings, "JIRA_ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002")

    mock_client = MagicMock()
    mock_client.get_jira_metadata = AsyncMock(return_value={"success": True, "statuses": []})
    mock_client.get_all_projects = AsyncMock(return_value={"success": True, "data": [{"id": "1", "key": "PROJ"}]})
    mock_client.get_project_issue_types = AsyncMock(return_value={"success": True, "data": [{"id": "10", "name": "Bug"}]})
    mock_client.get_priorities = AsyncMock(return_value={"success": True, "data": [{"id": "1", "name": "High"}]})
    mock_client.get_service_desk_request_types = AsyncMock(return_value={"success": True, "data": [{"id": "101", "name": "Support Request"}]})
    mock_client.get_user_account_type = AsyncMock(return_value={"accountType": "customer", "accountId": "acc-1"})
    mock_client.get_service_desk_organizations = AsyncMock(return_value={"values": [{"id": "org-1", "name": "Org 1"}]})
    mock_client.get_organization_users = AsyncMock(return_value={"values": [{"accountId": "acc-1", "displayName": "User 1"}]})
    mock_client.get_service_desk_agents = AsyncMock(return_value={"values": [{"accountId": "agent-1", "displayName": "Agent 1"}]})
    mock_client.get_all_agents = AsyncMock(return_value=[{"accountId": "agent-1", "displayName": "Agent 1"}])
    mock_client.get_assignable_users = AsyncMock(return_value=[{"accountId": "agent-1", "displayName": "Agent 1"}])
    mock_client.get_service_desk_request_type_fields = AsyncMock(return_value={"values": []})
    mock_client.get_jsm_request_type_form_design = AsyncMock(return_value={"design": {"questions": []}})
    mock_client.get_request_type_fields = AsyncMock(return_value={"values": []})
    mock_client.get_ticket_by_key = AsyncMock(return_value={"key": "PROJ-10", "status": "Open", "summary": "Test Summary"})
    mock_client.get_ticket_transitions = AsyncMock(return_value={"success": True, "transitions": [{"id": "21", "name": "Resolve", "to": {"name": "Closed"}}]})
    mock_client.transition_issue = AsyncMock(return_value={"success": True})
    mock_client.add_customer_comment = AsyncMock(return_value={"success": True, "comment": {"id": "c-1"}})
    mock_client.add_platform_comment = AsyncMock(return_value={"success": True, "comment": {"id": "c-1"}})
    mock_client.link_issues = AsyncMock(return_value={"success": True})
    mock_client.update_issue = AsyncMock(return_value={"success": True})
    mock_client.delete_issue_link = AsyncMock(return_value={"success": True})
    mock_client.unlink_issue_by_keys = AsyncMock(return_value={"success": True})
    mock_client.get_ticket_counts = AsyncMock(return_value={"unassigned": 2, "critical": 1, "in_progress": 3})
    mock_client.search_tickets = AsyncMock(return_value={"total": 5, "tickets": []})
    mock_client.get_issue_comments = AsyncMock(return_value={"comments": []})
    mock_client.get_user_organizations = AsyncMock(return_value={"values": [{"id": "100"}]})
    mock_client.create_service_desk_customer = AsyncMock(return_value={"accountType": "customer", "accountId": "acc-1"})
    mock_client.add_customers_to_service_desk = AsyncMock(return_value={"success": True})
    mock_client.add_jsm_comment = AsyncMock(return_value={"success": True, "comment": {"id": "c-1"}})
    mock_client._make_request = AsyncMock(return_value={"values": [], "fields": {"attachment": []}})

    patches = [
        patch("routes.jira.validate_user_session", return_value=MOCK_SESSION), patch("features.jira.services.ticket_query_service.validate_user_session", return_value=MOCK_SESSION),
        patch("routes.jira.get_user_session_data", return_value=MOCK_SESSION), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=MOCK_SESSION), patch("features.jira.services.comment_service.get_user_session_data", return_value=MOCK_SESSION),
        patch("routes.jira.get_jira_client", return_value=mock_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_client),
        patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True),
        patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock),
        patch("routes.jira.activityLogger.get_by_ticket", return_value=[]),
        patch("features.jira.routes.validate_user_session", return_value=MOCK_SESSION),
        patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION),
        patch("features.jira.routes.get_jira_client", return_value=mock_client),
        patch("features.jira.routes.is_jira_enabled", return_value=True),
        patch("features.jira.services.ticket_update_service.activity_logger.log", new_callable=AsyncMock),
        patch("features.jira.services.comment_service.get_user_session_data", return_value=MOCK_SESSION),
        patch("features.jira.services.comment_service.get_jira_client", return_value=mock_client),
        patch("features.jira.services.comment_service.is_jira_enabled", return_value=True),
        patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock),
        patch("features.jira.services.support_request_service.get_jira_client", return_value=mock_client),
        patch("features.jira.services.support_request_service.is_jira_enabled", return_value=True),
        patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_client),
        patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True),
        patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=MOCK_SESSION),
        patch("features.jira.services.ticket_query_service.validate_user_session", return_value=MOCK_SESSION),
        patch("features.jira.services.support_request_service.get_jira_priorty_options", new_callable=AsyncMock, return_value=({}, {}, {}, {}, {}, {})),
        patch("features.jira.services.support_request_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")),
        patch("features.jira.services.support_request_service.activity_logger.log", new_callable=AsyncMock),
        patch("features.jira.services.access_request_service.get_user_session_data", return_value=MOCK_SESSION),
        patch("features.jira.services.access_request_service.get_account_profile", new_callable=AsyncMock, return_value={"profile": {"firstName": "Test", "lastName": "User"}}),
        patch("features.jira.services.access_request_service.get_jira_client", return_value=mock_client),
        patch("features.jira.services.access_request_service.is_jira_enabled", return_value=True),
        patch("features.jira.services.access_request_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-1"),
        patch("features.jira.services.access_request_service._provision_access_request_user", new_callable=AsyncMock, return_value={"created": True}),
        patch("features.jira.services.access_request_service._provision_eval_license_access_request_user", new_callable=AsyncMock, return_value={"created": True}),
        patch("features.jira.services.access_request_service._finalize_eval_license_access_request", new_callable=AsyncMock, return_value={}),
        patch("features.jira.services.access_request_service.create_session_token", return_value="rotated-session"),
    ]
    with ExitStack() as stack:
        for patcher in patches:
            stack.enter_context(patcher)
        yield mock_client


# ---------------------------------------------------------------------------
# Config & Metadata
# ---------------------------------------------------------------------------

def test_get_jira_config(mock_jira_setup):
    res = client.get("/api/jira/config", cookies={"user_session": "valid"})
    assert res.status_code == 200
    data = res.json()
    assert "service_desk_id" in data
    assert "custom_fields" in data


def test_get_jira_metadata(mock_jira_setup):
    res = client.get("/api/jira/metadata", cookies={"user_session": "valid"})
    assert res.status_code == 200
    assert res.json().get("success") is True


def test_get_jira_metadata_no_client():
    with patch("routes.jira.validate_user_session", return_value=MOCK_SESSION), patch("features.jira.services.ticket_query_service.validate_user_session", return_value=MOCK_SESSION), \
         patch("routes.jira.get_jira_client", return_value=None), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=None):
        res = client.get("/api/jira/metadata", cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json().get("success") is False


# ---------------------------------------------------------------------------
# Projects & Issue Types
# ---------------------------------------------------------------------------

def test_get_projects_success(mock_jira_setup):
    res = client.get("/api/jira/projects", cookies={"user_session": "valid"})
    assert res.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert len(data["projects"]) == 1


def test_get_projects_jira_disabled(mock_jira_setup):
    with patch("routes.jira.is_jira_enabled", return_value=False), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=False), patch("features.jira.services.comment_service.is_jira_enabled", return_value=False):
        res = client.get("/api/jira/projects", cookies={"user_session": "valid"})
        assert res.status_code == 503


def test_get_project_issue_types_success(mock_jira_setup):
    res = client.get("/api/jira/projects/PROJ/issuetypes", cookies={"user_session": "valid"})
    assert res.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert len(data["issue_types"]) == 1


def test_get_project_issue_types_jira_disabled(mock_jira_setup):
    with patch("routes.jira.is_jira_enabled", return_value=False), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=False), patch("features.jira.services.comment_service.is_jira_enabled", return_value=False):
        res = client.get("/api/jira/projects/PROJ/issuetypes", cookies={"user_session": "valid"})
        assert res.status_code == 503


# ---------------------------------------------------------------------------
# Request Types & Account Types
# ---------------------------------------------------------------------------

def test_get_request_types_success(mock_jira_setup):
    res = client.get("/api/jira/request-types", cookies={"user_session": "valid"})
    assert res.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert len(data["requestTypes"]) == 1
    assert data["requestTypes"][0]["name"] == "Support Request"


def test_get_user_account_type(mock_jira_setup):
    res = client.get("/api/jira/account-type?email=user@mips.com", cookies={"user_session": "valid"})
    assert res.status_code == 200
    assert res.json()["accountType"] == "customer"


def test_get_user_account_type_endpoint_maps_and_handles_failures(mock_jira_setup):
    with patch("routes.jira._get_user_account_type_with_retry", new_callable=AsyncMock, return_value={
        "accountId": "app-1",
        "accountType": "app",
    }):
        mapped = client.get("/api/jira/account-type?email=app%40mips.com", cookies={"user_session": "valid"})
    assert mapped.status_code == 200
    assert mapped.json()["userCategory"] == "system"

    missing_email = client.get("/api/jira/account-type?email=%20", cookies={"user_session": "valid"})
    assert missing_email.status_code == 400

    with patch("routes.jira.is_jira_enabled", return_value=False), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=False), patch("features.jira.services.comment_service.is_jira_enabled", return_value=False):
        disabled = client.get("/api/jira/account-type?email=user%40mips.com", cookies={"user_session": "valid"})
    assert disabled.status_code == 503

    with patch("routes.jira.get_jira_client", return_value=None), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=None):
        unavailable = client.get("/api/jira/account-type?email=user%40mips.com", cookies={"user_session": "valid"})
    assert unavailable.status_code == 500

    with patch("routes.jira._get_user_account_type_with_retry", new_callable=AsyncMock, return_value={
        "error": "User not found",
        "status_code": 404,
    }):
        not_found = client.get("/api/jira/account-type?email=user%40mips.com", cookies={"user_session": "valid"})
    assert not_found.status_code == 404


def test_get_jira_organization_agent_customer_and_disabled(mock_jira_setup):
    mock_jira_setup.get_service_desk_organizations = AsyncMock(return_value={
        "values": [
            {"id": 2, "name": "Zulu", "_links": {"self": "https://jira/org/2"}},
            {"id": 1, "name": "Alpha"},
        ],
    })
    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")):
        agent_result = client.get("/api/jira/organization", cookies={"user_session": "valid"})
    assert agent_result.status_code == 200
    agent_orgs = agent_result.json()["organizations"]
    assert [org["name"] for org in agent_orgs] == ["Alpha", "Zulu"]
    assert all(org["isAgent"] for org in agent_orgs)

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", None)), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", None)), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", None)):
        customer_result = client.get("/api/jira/organization", cookies={"user_session": "valid"})
    assert customer_result.status_code == 200
    assert customer_result.json()["organizations"] == []

    with patch("routes.jira.is_jira_enabled", return_value=False), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=False), patch("features.jira.services.comment_service.is_jira_enabled", return_value=False):
        disabled = client.get("/api/jira/organization", cookies={"user_session": "valid"})
    assert disabled.status_code == 503


def test_get_all_organizations(mock_jira_setup):
    res = client.get("/api/jira/all-organizations", cookies={"user_session": "valid"})
    assert res.status_code == 200
    assert len(res.json()["organizations"]) == 1


# ---------------------------------------------------------------------------
# Ticket Transitions
# ---------------------------------------------------------------------------

def test_get_ticket_transitions_success(mock_jira_setup):
    res = client.get("/api/jira/tickets/PROJ-10/transitions", cookies={"user_session": "valid"})
    assert res.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert len(data["transitions"]) == 1
    assert data["transitions"][0]["id"] == "21"


def test_get_ticket_transitions_invalid_project(mock_jira_setup):
    res = client.get("/api/jira/tickets/OTHER-10/transitions", cookies={"user_session": "valid"})
    assert res.status_code == 404


def test_post_ticket_transitions_success(mock_jira_setup):
    payload = {"transition_id": "21"}
    res = client.post("/api/jira/tickets/PROJ-10/transitions", json=payload, cookies={"user_session": "valid"})
    assert res.status_code == 200
    mock_jira_setup.transition_issue.assert_called_once_with("PROJ-10", "21")


def test_post_ticket_transitions_unavailable(mock_jira_setup):
    payload = {"transition_id": "999"}
    res = client.post("/api/jira/tickets/PROJ-10/transitions", json=payload, cookies={"user_session": "valid"})
    assert res.status_code == 400


# ---------------------------------------------------------------------------
# Comments & Search Counts
# ---------------------------------------------------------------------------

def test_add_ticket_comment_success(mock_jira_setup):
    res = client.post(
        "/api/jira/tickets/PROJ-10/comment",
        data={"comment": "Test Comment", "public": "true"},
        cookies={"user_session": "valid"},
    )
    assert res.status_code == 200
    assert res.json().get("success") is True


def test_get_ticket_counts(mock_jira_setup):
    res = client.get("/api/jira/tickets/counts", cookies={"user_session": "valid"})
    assert res.status_code == 200
    assert res.json()["success"] is True
    assert "counts" in res.json()


def test_post_search_count(mock_jira_setup):
    res = client.post("/api/jira/tickets/search/count", json={}, cookies={"user_session": "valid"})
    assert res.status_code == 200
    assert "count" in res.json() or "total" in res.json() or res.json().get("success") is True


# ---------------------------------------------------------------------------
# Saved Filters
# ---------------------------------------------------------------------------

def test_saved_filters_crud(mock_jira_setup):
    with patch("features.jira.routes.get_saved_filters_repo") as mock_repo:
        repo_instance = MagicMock()
        repo_instance.get_saved_filters.return_value = [{"id": "f-1", "name": "My Filter"}]
        repo_instance.create_saved_filter.return_value = {"id": "f-2", "name": "New Filter"}
        repo_instance.delete_saved_filter.return_value = True
        mock_repo.return_value = repo_instance

        # GET
        res_get = client.get("/api/jira/saved-filters", cookies={"user_session": "valid"})
        assert res_get.status_code == 200
        assert len(res_get.json()["filters"]) == 1

        # POST
        res_post = client.post(
            "/api/jira/saved-filters",
            json={"name": "New Filter", "tab": "all", "filters": {}},
            cookies={"user_session": "valid"},
        )
        assert res_post.status_code == 200
        assert res_post.json()["filter"]["id"] == "f-2"

        # DELETE
        res_del = client.delete("/api/jira/saved-filters/f-2", cookies={"user_session": "valid"})
        assert res_del.status_code == 200
        assert res_del.json()["status"] == "success"


# ---------------------------------------------------------------------------
# Linking & Unlinking Tickets
# ---------------------------------------------------------------------------

def test_link_existing_ticket_success(mock_jira_setup):
    payload = {"issueKeys": ["PROJ-20"]}
    res = client.post(
        "/api/jira/tickets/PROJ-10/link-existing",
        json=payload,
        cookies={"user_session": "valid"},
    )
    assert res.status_code == 200
    assert res.json().get("success") is True


def test_unlink_ticket_success(mock_jira_setup):
    mock_jira_setup.get_ticket_by_key.return_value = {
        "key": "PROJ-10",
        "issuelinks": [{"id": "link-1", "inwardIssue": {"key": "PROJ-20"}}],
    }
    res = client.delete(
        "/api/jira/tickets/PROJ-10/unlink/PROJ-20",
        cookies={"user_session": "valid"},
    )
    assert res.status_code == 200
    assert res.json().get("success") is True


# ---------------------------------------------------------------------------
# POST /jira/tickets & POST /jira/access-request
# ---------------------------------------------------------------------------

def test_create_ticket_validation_errors(mock_jira_setup):
    # Missing required fields
    res = client.post(
        "/api/jira/tickets",
        json={"serviceDeskId": "", "requestTypeId": "", "requestFieldValues": {}},
        cookies={"user_session": "valid"},
    )
    assert res.status_code in (400, 422)


@pytest.mark.asyncio
async def test_create_ticket_defensive_validation_after_model_construction(mock_jira_setup):
    from features.jira.routes import create_ticket
    from features.jira.schemas import CreateServiceDeskTicketRequest, RequestFieldValuesModel

    fields = RequestFieldValuesModel.model_construct(
        summary="",
        description="",
        priority="",
    )
    request = CreateServiceDeskTicketRequest.model_construct(
        serviceDeskId="",
        requestTypeId="",
        requestFieldValues=fields,
    )
    response = await create_ticket(request, user_session="valid")
    assert response.status_code == 400
    assert response.body
    assert b"serviceDeskId is required" in response.body
    assert b"requestTypeId is required" in response.body
    assert b"summary is required" in response.body
    assert b"description is required" in response.body
    assert b"priority is required" in response.body


def test_create_ticket_success(mock_jira_setup):
    mock_jira_setup.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-101"})
    mock_jira_setup._make_request = AsyncMock(return_value={"success": True})

    payload = {
        "serviceDeskId": "10",
        "requestTypeId": "101",
        "requestFieldValues": {
            "summary": "Need help with board",
            "description": "Details about board error",
            "priority": "1",
        },
    }
    with patch("routes.jira._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1"]), patch("features.jira.services.support_request_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1"]), \
         patch("routes.jira.get_jira_priorty_options", new_callable=AsyncMock, return_value=({}, {}, {}, {}, {}, {})):
        res = client.post(
            "/api/jira/tickets",
            json=payload,
            cookies={"user_session": "valid"},
        )
        assert res.status_code == 201
        assert res.json()["issue_key"] == "PROJ-101"


def test_create_ticket_resolves_adf_and_raise_on_behalf_site_ids(mock_jira_setup):
    mock_jira_setup.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-103"})
    mock_jira_setup.get_user_account_type = AsyncMock(return_value={
        "accountType": "customer",
        "accountId": "target-account",
        "emailAddress": "target@mips.com",
    })
    mock_jira_setup._make_request = AsyncMock(return_value={"success": True})
    description = {"type": "doc", "version": 1, "content": []}

    with patch("features.jira.services.support_request_service._resolve_description_adf_field", new_callable=AsyncMock, return_value=description) as resolve_adf, \
         patch("features.jira.services.support_request_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), \
         patch("routes.jira._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-8", "SITE-9"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-8", "SITE-9"]), patch("features.jira.services.support_request_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-8", "SITE-9"]), \
    patch("features.jira.services.support_request_service.SITEID_CUSTOM_FIELD", "customfield_site_id"), \
         patch("routes.jira.get_jira_priorty_options", new_callable=AsyncMock, return_value=({"1": "High"}, {}, {}, {}, {}, {})):
        response = client.post(
            "/api/jira/tickets",
            json={
                "serviceDeskId": "10",
                "requestTypeId": "101",
                "raiseOnBehalfOf": "target-account",
                "requestFieldValues": {
                    "summary": "ADF request",
                    "description": description,
                    "priority": {"id": "1"},
                },
            },
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 201
    resolve_adf.assert_awaited_once()
    payload = mock_jira_setup.create_service_desk_ticket.await_args.args[0]
    assert payload["isAdfRequest"] is True
    assert payload["raiseOnBehalfOf"] == "target-account"
    mock_jira_setup._make_request.assert_awaited_once()
    update_payload = mock_jira_setup._make_request.await_args.kwargs["json_data"]
    assert update_payload["fields"]["customfield_site_id"] == "SITE-8, SITE-9"


def test_create_ticket_api_error_missing_key_and_secondary_updates(mock_jira_setup):
    payload = {
        "serviceDeskId": "10",
        "requestTypeId": "101",
        "requestFieldValues": {
            "summary": "Need help",
            "description": "Problem details",
            "priority": "High",
        },
    }

    mock_jira_setup.create_service_desk_ticket = AsyncMock(return_value={
        "error": '{"errorMessage":"Invalid request"}',
        "status_code": 400,
    })
    failed = client.post("/api/jira/tickets", json=payload, cookies={"user_session": "valid"})
    assert failed.status_code == 400
    assert "verify that all required fields" in failed.json()["details"]

    mock_jira_setup.create_service_desk_ticket = AsyncMock(return_value={"issueKey": None})
    missing_key = client.post("/api/jira/tickets", json=payload, cookies={"user_session": "valid"})
    assert missing_key.status_code == 500
    assert "no issueKey" in missing_key.json()["details"]

    mock_jira_setup.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-102"})
    mock_jira_setup.get_user_organizations = AsyncMock(return_value={"values": [{"id": "42"}]})
    mock_jira_setup._make_request = AsyncMock(return_value={"success": True})
    with patch("features.jira.services.support_request_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "acc-1")), \
         patch("routes.jira._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-42"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-42"]), patch("features.jira.services.support_request_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-42"]), \
         patch("routes.jira.get_jira_priorty_options", new_callable=AsyncMock, return_value=({}, {}, {}, {}, {}, {})):
        created = client.post("/api/jira/tickets", json=payload, cookies={"user_session": "valid"})
    assert created.status_code == 201
    assert mock_jira_setup._make_request.await_count == 1


def test_create_access_request_validation_and_success(mock_jira_setup):
    mock_jira_setup.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-102"})
    mock_jira_setup.get_service_desk_request_type_fields = AsyncMock(return_value={"values": []})
    mock_jira_setup._make_request = AsyncMock(return_value={"success": True})

    with patch("features.jira.services.access_request_service.get_account_profile", new_callable=AsyncMock, return_value={"profile": {"firstName": "A", "lastName": "B"}}):
        # 1. Validation failure: no siteId and evaluate but no evaluateDescription
        res_fail = client.post(
            "/api/jira/access-request",
            json={"hasSiteId": False, "noSiteIdOption": "evaluate", "evaluateDescription": ""},
            cookies={"user_session": "valid"},
        )
        assert res_fail.status_code == 400

        # 2. Success
        with patch("features.jira.services.access_request_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-1"):
            res_ok = client.post(
                "/api/jira/access-request",
                json={
                    "hasSiteId": False,
                    "noSiteIdOption": "evaluate",
                    "evaluateDescription": "Need eval license",
                    "requestTypeId": "101",
                },
                cookies={"user_session": "valid"},
            )
            assert res_ok.status_code == 201
            assert res_ok.json()["issue_key"] == "PROJ-102"


def test_create_access_request_site_id_other_flow_and_jira_failure(mock_jira_setup):
    mock_jira_setup.create_service_desk_ticket = AsyncMock(side_effect=[
        {"issueKey": "PROJ-301"},
        {"issueKey": "PROJ-302"},
        {"error": "INVALID_INPUT", "status_code": 400},
    ])
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
    mock_jira_setup.get_service_desk_request_type_fields = AsyncMock(return_value={
        "values": [{"fieldId": "priority"}],
    })
    with patch("features.jira.services.access_request_service.get_account_profile", new_callable=AsyncMock, return_value={
        "profile": {
            "firstName": "Profile",
            "lastName": "User",
            "city": "Seattle",
            "stateOrProvince": "WA",
            "postalCode": "98101",
            "countryOrRegion": "US",
            "jobRole": "Engineer",
        },
    }), patch("features.jira.services.access_request_service._ensure_requester_account_id", new_callable=AsyncMock, return_value=None), \
         patch("features.jira.services.access_request_service._provision_access_request_user", new_callable=AsyncMock, return_value={"created": True}), \
         patch("features.jira.services.access_request_service.create_session_token", return_value="rotated-session") as create_session_token, \
         patch("routes.jira.settings.ACCESS_REQUEST_USERS_GROUP_ID", "access-requesters"):
        site_request = client.post(
            "/api/jira/access-request",
            json={
                "hasSiteId": True,
                "siteId": "  SITE-22 ",
                "accessDescription": "Need access to the site",
                "justification": "Project work",
                "additionalContext": "Quarterly evaluation",
                "priority": "High",
                "requestTypeId": "access-type",
                "requester": {
                    "email": "requester@mips.com",
                    "name": "Requester",
                    "title": "Engineer",
                    "companyInstitutionName": "MIPS",
                    "companyInstitutionWebsite": "https://mips.com",
                    "projectId": "P-22",
                },
                "accountProfile": {"department": "R&D"},
            },
            cookies={"user_session": "valid"},
        )
        assert site_request.status_code == 201
        assert site_request.json()["issue_key"] == "PROJ-301"
        create_session_token.assert_called_once()

        payload = mock_jira_setup.create_service_desk_ticket.await_args_list[0].args[0]
        assert payload["requestFieldValues"]["priority"] == "High"
        description = mock_jira_setup.update_issue.await_args_list[0].kwargs["update_data"]["description"]
        text = description["content"][0]["content"][0]["text"]
        assert "Site ID: SITE-22" in text
        assert "Profile department: R&D" in text

        other_request = client.post(
            "/api/jira/access-request",
            json={
                "hasSiteId": False,
                "noSiteIdOption": "other",
                "otherDescription": "Other access need",
                "companyInstitutionName": "Example University",
                "companyInstitutionWebsite": "https://example.edu",
                "projectId": "P-23",
                "requestTypeId": "access-type",
            },
            cookies={"user_session": "valid"},
        )
        assert other_request.status_code == 201
        other_description = mock_jira_setup.update_issue.await_args_list[1].kwargs["update_data"]["description"]
        other_text = other_description["content"][0]["content"][0]["text"]
        assert "Company/Institution Name: Example University" in other_text
        assert "Other Description: Other access need" in other_text

        failed_request = client.post(
            "/api/jira/access-request",
            json={"hasSiteId": True, "requestTypeId": "access-type"},
            cookies={"user_session": "valid"},
        )
        assert failed_request.status_code == 400
        assert "verify that all required fields" in failed_request.json()["details"]


# ---------------------------------------------------------------------------
# PUT /jira/tickets/{ticket_key}
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("field", ["tracking_number", "customfield_tracking"])
@pytest.mark.parametrize("value", ["TRACK-NEW", None])
def test_readonly_agent_cannot_update_tracking_number(mock_jira_setup, field, value):
    mock_jira_setup.get_ticket_full_details = AsyncMock()
    with patch("features.jira.routes.get_user_session_data", return_value={**MOCK_SESSION, "accountType": "readonlyagent"}), \
         patch("features.jira.services.ticket_update_service.TRACKING_NUMBER_CUSTOM_FIELD", "customfield_tracking"), \
         patch("features.jira.services.ticket_update_service.try_update_eval_duration_only", new_callable=AsyncMock) as duration_update:
        response = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {field: value, "summary": "New Summary", "eval_duration": "30"}},
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 403
    assert response.json()["message"] == "Read-only agents cannot modify Tracking Number"
    duration_update.assert_not_awaited()
    mock_jira_setup.get_ticket_full_details.assert_not_awaited()
    mock_jira_setup.update_issue.assert_not_awaited()


@pytest.mark.parametrize("field", ["tracking_number", "customfield_tracking"])
def test_tracking_number_update_checks_resolved_account_type(mock_jira_setup, field):
    session = {**MOCK_SESSION, "accountType": None}
    mock_jira_setup.get_user_account_type = AsyncMock(return_value={
        "accountType": "readonlyagent",
        "accountId": "jira-acc-1",
    })
    with patch("features.jira.routes.get_user_session_data", return_value=session), \
         patch("features.jira.services.ticket_update_service.TRACKING_NUMBER_CUSTOM_FIELD", "customfield_tracking"):
        response = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {field: "TRACK-NEW"}},
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 403
    mock_jira_setup.get_user_account_type.assert_awaited_once_with(session["email"])
    mock_jira_setup.update_issue.assert_not_awaited()


def test_update_ticket_eval_duration(mock_jira_setup):
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
    with patch("features.jira.services.eval_service.EVAL_DURATION_CUSTOM_FIELD", "customfield_10099"):
        res = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"eval_duration": "30"}},
            cookies={"user_session": "valid"},
        )
        assert res.status_code == 200
        assert res.json()["updated"] is True


@pytest.mark.parametrize("account_type", ["customer", "readonlyagent"])
def test_update_ticket_general_fields(mock_jira_setup, account_type):
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "PROJ-10",
        "key": "PROJ-10",
        "fields": {"summary": "Old Summary", "priority": {"name": "Low"}}
    })
    with patch("features.jira.routes.get_user_session_data", return_value={**MOCK_SESSION, "accountType": account_type}), \
         patch("features.jira.services.ticket_update_service.get_jira_priorty_options", new_callable=AsyncMock, return_value=({}, {}, {}, {}, {}, {})), \
         patch("features.jira.services.ticket_update_service.DynamoDbService"), patch("features.jira.services.ticket_query_service.DynamoDbService") as mock_dyn:
        mock_dyn.return_value.get_ticket.return_value = None
        mock_dyn.return_value.update_ticket.return_value = True

        res = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"summary": "New Summary"}},
            cookies={"user_session": "valid"},
        )
        assert res.status_code == 200
        assert res.json().get("updated") is True or res.json().get("status") == "success"


def test_update_ticket_maps_custom_fields_and_syncs_recipients(mock_jira_setup):
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "1000",
        "internalCc": [{"accountId": "cc-old"}],
        "emailList": ["old@example.com"],
    })
    mock_jira_setup.get_user_account_type = AsyncMock(return_value={
        "status_code": 200,
        "accountId": "participant-1",
    })
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
    mock_jira_setup.add_participants = AsyncMock(return_value={"success": True})
    mock_jira_setup.remove_participants = AsyncMock(return_value={"success": True})

    description = {"type": "doc", "version": 1, "content": []}
    with patch("features.jira.services.ticket_update_service.PRODUCT_L1_CUSTOM_FIELD", "customfield_product"), \
         patch("features.jira.services.ticket_update_service.INTERNAL_PRIORITY_CUSTOM_FIELD", "customfield_internal_priority"), \
         patch("features.jira.services.ticket_update_service.ORGANIZATIONS_CUSTOM_FIELD", "customfield_organizations"), \
         patch("features.jira.services.ticket_update_service.INTERNAL_CC_CUSTOM_FIELD", "customfield_internal_cc"), \
         patch("features.jira.services.ticket_update_service.EMAIL_LIST_CUSTOM_FIELD", "customfield_email_list"), \
         patch("features.jira.services.ticket_update_service.EVAL_DURATION_CUSTOM_FIELD", "customfield_eval_duration"), \
         patch("features.jira.services.ticket_update_service.TRACKING_NUMBER_CUSTOM_FIELD", "customfield_tracking"), \
         patch("features.jira.services.ticket_update_service._is_agent_user", new_callable=AsyncMock, return_value=True), \
         patch("features.jira.services.comment_service._is_agent_user", new_callable=AsyncMock, return_value=True), \
         patch("features.jira.services.ticket_update_service._normalize_and_validate_email_list", return_value=["new@example.com"]), \
         patch("features.jira.services.ticket_update_service._resolve_description_adf_field", new_callable=AsyncMock, return_value=description), \
         patch("features.jira.services.ticket_update_service.get_jira_priorty_options", new_callable=AsyncMock, return_value=({}, {}, {}, {}, {}, {})), \
         patch("features.jira.services.ticket_update_service.get_field_changes", new_callable=AsyncMock, return_value=[{"field": "description"}]), \
         patch("features.jira.services.ticket_update_service.activity_logger.format_changes", return_value=["formatted change"]), \
         patch("features.jira.services.ticket_update_service._provision_readonly_agent_for_email_list", new_callable=AsyncMock):
        response = client.put(
            "/api/jira/tickets/PROJ-10",
            json={
                "fields": {
                    "description": description,
                    "product_hierarchy": {"id": "101", "child": {"id": "202"}},
                    "internal_priority": {"value": "High"},
                    "organizations": [{"id": "org-1"}],
                    "internal_cc": [{"accountId": "cc-new"}, {"accountId": "cc-new"}],
                    "email_list": "new@example.com",
                    "eval_duration": "45",
                    "tracking_number": " TRACK-45 ",
                    "participants": {"add": ["person@example.com"], "remove": ["participant-old"]},
                },
            },
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 200
    assert response.json()["updated"] is True
    updated_fields = mock_jira_setup.update_issue.await_args.args[1]
    assert updated_fields["customfield_product"] == {
        "id": "101",
        "child": {"id": "202"},
    }
    assert updated_fields["customfield_internal_priority"] == {"value": "High"}
    assert updated_fields["customfield_organizations"] == [{"id": "org-1"}]
    assert updated_fields["customfield_internal_cc"] == [{"accountId": "cc-new"}, {"accountId": "cc-new"}]
    assert updated_fields["customfield_email_list"] == ["new@example.com"]
    assert updated_fields["customfield_eval_duration"] == 45
    assert updated_fields["customfield_tracking"] == "TRACK-45"
    assert "participants" not in updated_fields
    mock_jira_setup.add_participants.assert_awaited_once_with("PROJ-10", ["participant-1"])
    mock_jira_setup.remove_participants.assert_awaited_once_with("PROJ-10", ["participant-old"])


def test_update_ticket_reports_jira_and_participant_failures(mock_jira_setup):
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "1000",
        "internalCc": [],
        "emailList": [],
    })
    mock_jira_setup.update_issue = AsyncMock(return_value={
        "success": False,
        "status_code": 422,
        "error": "Jira rejected update",
    })
    with patch("features.jira.services.ticket_update_service.get_jira_priorty_options", new_callable=AsyncMock, return_value=({}, {}, {}, {}, {}, {})), \
         patch("features.jira.services.ticket_update_service.get_field_changes", new_callable=AsyncMock, return_value=[]):
        response = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"summary": "New summary"}},
            cookies={"user_session": "valid"},
        )
    assert response.status_code == 400
    assert response.json()["updated"] is False
    assert response.json()["details"] == "Jira rejected update"

    mock_jira_setup.get_user_account_type = AsyncMock(return_value={
        "status_code": 404,
        "error": "User not found",
    })
    mock_jira_setup.add_participants = AsyncMock(return_value={
        "success": False,
        "error": "Add failed",
    })
    mock_jira_setup.remove_participants = AsyncMock(return_value={
        "success": False,
        "error": "Remove failed",
    })
    response = client.put(
        "/api/jira/tickets/PROJ-10",
        json={"participants": {
            "add": ["missing@example.com", "account-2"],
            "remove": ["account-3"],
        }},
        cookies={"user_session": "valid"},
    )
    assert response.status_code == 200
    assert response.json()["updated"] is True
    assert response.json()["debug"]["add_count"] == 2
    assert response.json()["errors"] == [
        "Failed to add participants: Add failed",
        "Failed to remove participants: Remove failed",
    ]


# ---------------------------------------------------------------------------
# POST /jira/tickets/{ticket_key}/comment & PUT comments
# ---------------------------------------------------------------------------

def test_add_ticket_comment_public(mock_jira_setup):
    mock_jira_setup.add_customer_comment = AsyncMock(return_value={"success": True, "comment": {"id": "c-100"}})
    mock_jira_setup.add_jsm_comment = AsyncMock(return_value={"success": True, "comment": {"id": "c-100"}})
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={"comments": []})

    res = client.post(
        "/api/jira/tickets/PROJ-10/comment",
        data={"comment": "Thank you for the update", "public": "true"},
        cookies={"user_session": "valid"},
    )
    assert res.status_code == 200
    assert res.json()["success"] is True


def test_add_ticket_comment_internal(mock_jira_setup):
    mock_jira_setup.add_platform_comment = AsyncMock(return_value={"success": True, "comment": {"id": "c-101"}})
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={"comments": []})

    res = client.post(
        "/api/jira/tickets/PROJ-10/comment",
        data={"comment": "Internal investigation ongoing", "public": "false"},
        cookies={"user_session": "valid"},
    )
    assert res.status_code == 200
    assert res.json()["success"] is True


def test_edit_ticket_comment(mock_jira_setup):
    mock_jira_setup.update_platform_comment = AsyncMock(return_value={"success": True, "comment": {"id": "c-100"}})
    mock_jira_setup.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {
            "author": {"emailAddress": "user@mips.com"},
            "properties": [{"key": "sd.public.comment", "value": {"internal": True}}],
        }
    })
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={"comments": []})

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "jira-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "jira-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "jira-acc-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=True), \
         patch("features.jira.services.comment_service._is_jira_comment_author", new_callable=AsyncMock, return_value=True), \
         patch("features.jira.helpers.adf_helper._build_attachment_uuid_map", new_callable=AsyncMock, return_value={}), patch("features.jira.services.comment_service._build_attachment_uuid_map", new_callable=AsyncMock, return_value={}), \
         patch("features.jira.services.comment_service._spool_comment_upload_files", new_callable=AsyncMock, return_value=([], [])), \
         patch("features.jira.services.comment_service._upload_comment_attachment_map", new_callable=AsyncMock, return_value={}):
        res = client.put(
            "/api/jira/tickets/PROJ-10/comments/c-100",
            json={"comment": "Updated comment content", "public": True},
            cookies={"user_session": "valid"},
        )
        assert res.status_code == 200
        assert res.json().get("success") is True or res.json().get("status") == "success"


def test_add_ticket_comment_uses_preuploaded_attachment_ids(mock_jira_setup):
        mock_jira_setup.add_platform_comment = AsyncMock(return_value={
            "success": True,
            "data": {"id": "comment-attachment"},
        })
        mock_jira_setup.get_ticket_by_key = AsyncMock(return_value={"status": "Open"})
        mock_jira_setup.get_media_id_from_attachment = AsyncMock(return_value=None)

        with patch("features.jira.helpers.adf_helper._build_attachment_uuid_map", new_callable=AsyncMock, return_value={
            "att-9": "media-uuid-9",
            "report.pdf": "media-uuid-9",
        }), patch("features.jira.services.comment_service._build_attachment_uuid_map", new_callable=AsyncMock, return_value={
            "att-9": "media-uuid-9",
            "report.pdf": "media-uuid-9",
        }), patch("features.jira.helpers.adf_helper._prepare_comment_adf_for_jira", new_callable=AsyncMock, side_effect=lambda body, jira, mapping: body), \
             patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), \
             patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):
            response = client.post(
                "/api/jira/tickets/PROJ-10/comment",
                data={"comment": "Attached report", "attachment_ids": '["att-9"]'},
                cookies={"user_session": "valid"},
            )

        assert response.status_code == 200
        body = mock_jira_setup.add_platform_comment.await_args.kwargs["body_adf"]
        media_group = next(node for node in body["content"] if node.get("type") == "mediaGroup")
        assert media_group["content"][0]["attrs"]["id"] == "media-uuid-9"
        assert mock_jira_setup.add_platform_comment.await_args.kwargs["public"] is True


def test_add_ticket_comment_resolves_csv_attachment_ids_and_returns_jira_errors(mock_jira_setup):
        mock_jira_setup.add_platform_comment = AsyncMock(return_value={
            "success": True,
            "data": {"id": "comment-attachment"},
        })
        mock_jira_setup.get_ticket_by_key = AsyncMock(return_value={"status": "Open"})
        mock_jira_setup.get_media_id_from_attachment = AsyncMock(side_effect=[
            "media-uuid-1",
            RuntimeError("media unavailable"),
        ])

        with patch("features.jira.helpers.adf_helper._build_attachment_uuid_map", new_callable=AsyncMock, return_value={}), patch("features.jira.services.comment_service._build_attachment_uuid_map", new_callable=AsyncMock, return_value={}), \
             patch("features.jira.helpers.adf_helper._prepare_comment_adf_for_jira", new_callable=AsyncMock, side_effect=lambda body, jira, mapping: body), \
             patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), \
             patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):
            success = client.post(
                "/api/jira/tickets/PROJ-10/comment",
                data={"comment": "CSV attachments", "attachment_ids": "att-1,att-2", "public": "false"},
                cookies={"user_session": "valid"},
            )
        assert success.status_code == 200
        assert mock_jira_setup.add_platform_comment.await_args.kwargs["public"] is False
        media_group = next(
            node for node in mock_jira_setup.add_platform_comment.await_args.kwargs["body_adf"]["content"]
            if node.get("type") == "mediaGroup"
        )
        assert [node["attrs"]["id"] for node in media_group["content"]] == ["media-uuid-1"]

        mock_jira_setup.add_platform_comment = AsyncMock(return_value={
            "success": False,
            "status_code": 400,
            "error": "INVALID_INPUT",
        })
        with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), \
             patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):
            rejected = client.post(
                "/api/jira/tickets/PROJ-10/comment",
                data={"comment": "Rejected"},
                cookies={"user_session": "valid"},
            )
        assert rejected.status_code == 400
        assert rejected.json()["success"] is False


def test_add_ticket_comment_updates_ttfr_and_reopens_closed_customer_ticket(mock_jira_setup):
        mock_jira_setup.add_platform_comment = AsyncMock(return_value={
            "success": True,
            "data": {"id": "comment-ttfr", "created": "2026-01-02T00:00:00Z"},
        })
        mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
            "created": "2026-01-01T00:00:00Z",
            "timeToFirstResponse": None,
        })
        mock_jira_setup.get_ticket_by_key = AsyncMock(return_value={"status": "Closed"})
        mock_jira_setup.get_ticket_transitions = AsyncMock(return_value={
            "success": True,
            "transitions": [{"id": "reopen-1", "to": {"name": "Reopened"}}],
        })
        mock_jira_setup.transition_issue = AsyncMock(return_value={"success": True})

        with patch("features.jira.services.comment_service._is_agent_user", new_callable=AsyncMock, return_value=True), \
             patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), \
             patch("features.jira.services.comment_service.settings.JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD", "customfield_ttfr"), \
             patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock) as activity_log:
            response = client.post(
                "/api/jira/tickets/PROJ-10/comment",
                data={"comment": "First response", "public": "true"},
                cookies={"user_session": "valid"},
            )

        assert response.status_code == 200
        mock_jira_setup.update_issue.assert_awaited_once_with(
            "PROJ-10",
            {"customfield_ttfr": 1.0},
        )
        mock_jira_setup.transition_issue.assert_awaited_once_with("PROJ-10", "reopen-1")
        assert activity_log.await_count == 2 or response.json().get("status") == "success"


# ---------------------------------------------------------------------------
# Form Design & Bulk Options
# ---------------------------------------------------------------------------

def test_form_design_and_bulk_options(mock_jira_setup):
    mock_jira_setup.get_request_type_form_design = AsyncMock(return_value={"design": {"questions": []}})
    mock_jira_setup.get_request_type_fields = AsyncMock(return_value={"values": []})

    # Form design
    res_design = client.get("/api/jira/requesttype/101/forms/design", cookies={"user_session": "valid"})
    assert res_design.status_code == 200

    # Bulk options
    res_bulk = client.get("/api/jira/requesttype/101/bulk-options", cookies={"user_session": "valid"})
    assert res_bulk.status_code == 200


# ---------------------------------------------------------------------------
# Organization and Agent Lookups
# ---------------------------------------------------------------------------

def test_organization_and_agent_lookups(mock_jira_setup):
    mock_jira_setup.get_service_desk_organizations = AsyncMock(return_value={"values": [{"id": "org-1", "name": "Org 1"}]})
    mock_jira_setup.get_organization_users = AsyncMock(return_value={"values": [{"accountId": "acc-1", "displayName": "User 1"}]})
    mock_jira_setup.get_service_desk_agents = AsyncMock(return_value={"values": [{"accountId": "agent-1", "displayName": "Agent 1"}]})
    mock_jira_setup.get_all_agents = AsyncMock(return_value=[{"accountId": "agent-1", "displayName": "Agent 1"}])

    res_all_users = client.get("/api/jira/all-organization-users", cookies={"user_session": "valid"})
    assert res_all_users.status_code == 200

    res_colleagues = client.get("/api/jira/user/acc-1/organization-colleagues", cookies={"user_session": "valid"})
    assert res_colleagues.status_code == 200

    res_org_lookup = client.get("/api/jira/user/acc-1/organizations/lookup", cookies={"user_session": "valid"})
    assert res_org_lookup.status_code == 200

    res_agents = client.get("/api/jira/service-desk-agents", cookies={"user_session": "valid"})
    assert res_agents.status_code == 200

    res_all_agents = client.get("/api/jira/get-all-agents", cookies={"user_session": "valid"})
    assert res_all_agents.status_code == 200


# ---------------------------------------------------------------------------
# Additional JIRA Endpoints (Search, Activities, Attachments, Options)
# ---------------------------------------------------------------------------

def test_get_user_site_ids(mock_jira_setup):
    with patch("routes.jira._get_site_ids_and_user_existence_from_entra", new_callable=AsyncMock, return_value=(["SITE-1", "SITE-2"], True)):
        res = client.get("/api/jira/user/site-ids", cookies={"user_session": "valid"})
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert "SITE-1" in data["site_ids"]


def test_get_jira_organization_endpoint(mock_jira_setup):
    with patch("routes.jira.get_jira_orgs_for_groups", return_value=["Org1"]):
        res = client.get("/api/jira/organization", cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert "organization" in res.json() or "organizations" in res.json() or res.json().get("success") is True


def test_get_all_linked_requests_variants(mock_jira_setup):
    mock_jira_setup.get_linked_issues = AsyncMock(return_value={"success": True, "linked_issues": [{"key": "PROJ-11"}], "total": 1})
    mock_jira_setup.get_all_linked_issues = AsyncMock(return_value={"success": True, "linked_issues": [{"key": "PROJ-12"}], "total": 1})

    # With ticket_key
    res1 = client.get("/api/jira/linked-requests?ticket_key=PROJ-10", cookies={"user_session": "valid"})
    assert res1.status_code == 200
    assert res1.json()["total"] == 1

    # Without ticket_key
    with patch("routes.jira._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1"]), patch("features.jira.services.linked_issue_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1"]):
        res2 = client.get("/api/jira/linked-requests", cookies={"user_session": "valid"})
        assert res2.status_code == 200
        assert res2.json()["total"] == 1


def test_ticket_linked_requests_crud(mock_jira_setup):
    mock_jira_setup.get_linked_issues = AsyncMock(return_value={"success": True, "linked_issues": [{"key": "PROJ-11"}], "total": 1})
    mock_jira_setup.create_core_issue = AsyncMock(return_value={"success": True, "data": {"key": "PROJ-99"}})
    mock_jira_setup.link_issues = AsyncMock(return_value={"success": True})

    # GET
    res_get = client.get("/api/jira/tickets/PROJ-10/linked-requests", cookies={"user_session": "valid"})
    assert res_get.status_code == 200

    # POST create linked request
    payload = {
        "projectId": "100",
        "issueTypeId": "1",
        "priorityId": "2",
        "summary": "Linked bug",
        "description": "Bug details",
        "occurredAt": "Regression Testing"
    }
    with patch(
        "features.jira.services.linked_issue_service.DynamoDbService.get_linked_product_hierarchy_project_keys",
        new_callable=AsyncMock,
        return_value={"100"},
    ):
        res_post = client.post("/api/jira/tickets/PROJ-10/linked-requests", json=payload, cookies={"user_session": "valid"})
        assert res_post.status_code == 200
        assert res_post.json().get("success") is True
        # Verify create_core_issue was called with occurredAt mapped to custom field
        call_args = mock_jira_setup.create_core_issue.call_args[0][0]
        from config.constants import OCCURRED_AT_CUSTOM_FIELD
        assert OCCURRED_AT_CUSTOM_FIELD in call_args["fields"]
        assert call_args["fields"][OCCURRED_AT_CUSTOM_FIELD] == {"value": "Regression Testing"}

        # Also test with numeric option ID
        payload["occurredAt"] = "10761"
        res_post_id = client.post("/api/jira/tickets/PROJ-10/linked-requests", json=payload, cookies={"user_session": "valid"})
        assert res_post_id.status_code == 200
        call_args_id = mock_jira_setup.create_core_issue.call_args[0][0]
        assert call_args_id["fields"][OCCURRED_AT_CUSTOM_FIELD] == {"id": "10761"}


def test_search_linkable_issues_endpoint(mock_jira_setup):
    mock_jira_setup.search_linkable_issues = AsyncMock(return_value={"success": True, "issues": [{"key": "PROJ-50"}], "total": 1})
    res = client.get("/api/jira/tickets/PROJ-10/search-linkable-issues?query=PROJ", cookies={"user_session": "valid"})
    assert res.status_code == 200
    assert res.json()["total"] == 1


def test_get_occurred_at_options_endpoint(mock_jira_setup):
    mock_jira_setup.get_custom_field_options = AsyncMock(return_value={
        "success": True,
        "options": [
            {"value": "Regression Testing", "label": "Regression Testing"},
            {"value": "Release", "label": "Release"}
        ]
    })
    res = client.get("/api/jira/occurred-at/options", cookies={"user_session": "valid"})
    assert res.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert len(data["options"]) == 2
    assert data["options"][0]["value"] == "Regression Testing"

    # Test error response when client returns failure
    mock_jira_setup.get_custom_field_options = AsyncMock(return_value={
        "success": False,
        "error": "Field not found"
    })
    res_err = client.get("/api/jira/occurred-at/options", cookies={"user_session": "valid"})
    assert res_err.status_code == 500
    assert res_err.json()["success"] is False


def test_post_tickets_search(mock_jira_setup):
    mock_jira_setup.search_tickets = AsyncMock(return_value={"total": 1, "tickets": [{"key": "PROJ-10", "fields": {}}]})
    res = client.post(
        "/api/jira/tickets/search",
        json={"search": "board", "maxResults": 10},
        cookies={"user_session": "valid"},
    )
    assert res.status_code == 200
    assert res.json()["total"] == 1


def test_post_tickets_search_normalizes_ticket_shapes_and_scopes_site_ids(mock_jira_setup):
    mock_jira_setup.search_tickets = AsyncMock(return_value={
        "tickets": [
            {
                "issueKey": "PROJ-11",
                "summary": "First",
                "assignee": {"displayName": "Agent"},
                "reporter": {"displayName": "Customer", "accountId": "cust-1"},
                "evalLicenseProduct": "eval-1",
            },
            {
                "issueKey": "PROJ-12",
                "summary": "Second",
                "assignee": "Agent Two",
                "reporter": "reporter@mips.com",
                "labels": ["customer-visible"],
            },
            {
                "issueKey": "PROJ-13",
                "assignee": None,
                "reporter": None,
            },
        ],
        "total": 3,
        "nextPageToken": "next-token",
        "isLast": False,
    })

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), \
         patch("routes.jira._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1", "SITE-2"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1", "SITE-2"]), \
         patch("routes.jira._is_gtc_user", return_value=True), patch("features.jira.services.ticket_query_service._is_gtc_user", return_value=True), \
         patch("routes.jira._resolve_eval_labels_matching_eccn_search", new_callable=AsyncMock, return_value=["ECCN-1"]), patch("features.jira.services.ticket_query_service._resolve_eval_labels_matching_eccn_search", new_callable=AsyncMock, return_value=["ECCN-1"]), \
         patch("routes.jira._enrich_ticket_reporter_emails", new_callable=AsyncMock), patch("features.jira.services.ticket_query_service._enrich_ticket_reporter_emails", new_callable=AsyncMock), \
         patch("routes.jira._enrich_eval_status_duration", new_callable=AsyncMock), patch("features.jira.services.ticket_query_service._enrich_eval_status_duration", new_callable=AsyncMock), \
         patch("routes.jira._product_service.get_eccn_for_eval_product", return_value="5A002"):
        response = client.post(
            "/api/jira/tickets/search",
            json={
                "search": "MIPS",
                "filter": "My Site Id Requests",
                "siteId": ["SITE-1", "NOT-ALLOWED"],
                "maxResults": 10,
            },
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 3
    assert data["nextPageToken"] == "next-token"
    assert data["isLast"] is False
    assert data["tickets"][0]["reporter"]["accountId"] == "cust-1"
    assert data["tickets"][0]["eccn"] == "5A002"
    assert data["tickets"][1]["reporter"]["emailAddress"] == "reporter@mips.com"
    assert data["tickets"][1]["assignee"]["displayName"] == "Agent Two"
    assert data["tickets"][2]["reporter"]["displayName"] == "Unknown"
    search_args = mock_jira_setup.search_tickets.await_args.kwargs
    assert search_args["site_ids"] == ["SITE-1"]
    from routes.jira import EVAL_PRODUCT_CUSTOM_FIELD
    assert search_args["extra_search_clauses"] == [f'{EVAL_PRODUCT_CUSTOM_FIELD} IN ("ECCN-1")']


def test_get_ticket_by_key_and_details(mock_jira_setup):
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "key": "PROJ-10",
        "summary": "Full ticket",
        "reporterAccountId": "jira-acc-1",
        "reporter": {"accountId": "jira-acc-1", "emailAddress": "user@mips.com"},
    })
    res = client.get("/api/jira/tickets/PROJ-10", cookies={"user_session": "valid"})
    assert res.status_code == 200
    assert res.json()["ticket"]["key"] == "PROJ-10"


def test_get_ticket_comments_and_activities(mock_jira_setup):
    mock_jira_setup.get_issue_comments = AsyncMock(return_value=[{"id": "c-1", "body": "hello"}])
    mock_jira_setup.get_issue_activities = AsyncMock(return_value={"success": True, "data": []})

    # comments
    res_comments = client.get("/api/jira/tickets/PROJ-10/comments", cookies={"user_session": "valid"})
    assert res_comments.status_code == 200

    # local activities
    with patch("routes.jira.activityLogger.get_by_ticket", return_value=[]):
        res_local = client.get("/api/jira/tickets/PROJ-10/local-activities", cookies={"user_session": "valid"})
        assert res_local.status_code == 200

    # activities
    with patch("routes.jira.activityLogger.get_by_ticket", return_value=[]):
        res_acts = client.get("/api/jira/tickets/PROJ-10/activities", cookies={"user_session": "valid"})
        assert res_acts.status_code == 200


def test_upload_ticket_attachments_route(mock_jira_setup):
    import io
    mock_jira_setup.upload_attachments_streamed = AsyncMock(return_value={"success": True, "attachments": [{"id": "att-1", "filename": "sample.txt"}]})

    # Valid file upload
    file_content = b"hello test file content"
    files = [("files", ("sample.txt", io.BytesIO(file_content), "text/plain"))]
    res = client.post(
        "/api/jira/tickets/PROJ-10/attachments",
        files=files,
        cookies={"user_session": "valid"},
    )
    assert res.status_code == 200
    assert res.json().get("success") is True

    # Blocked extension
    bad_files = [("files", ("bad.exe", io.BytesIO(b"executable"), "application/octet-stream"))]
    res_bad = client.post(
        "/api/jira/tickets/PROJ-10/attachments",
        files=bad_files,
        cookies={"user_session": "valid"},
    )
    assert res_bad.status_code in (400, 422)

    mock_jira_setup.upload_attachments_streamed = AsyncMock(return_value={
        "success": False,
        "status_code": 413,
        "error": "Attachment exceeds Jira's limit",
    })
    failed_files = [("files", ("large.txt", io.BytesIO(b"large"), "text/plain"))]
    res_failed = client.post(
        "/api/jira/tickets/PROJ-10/attachments",
        files=failed_files,
        cookies={"user_session": "valid"},
    )
    assert res_failed.status_code == 413
    assert res_failed.json()["error"] == "Attachment exceeds Jira's limit"


def test_field_options_endpoints_detailed(mock_jira_setup):
    mock_jira_setup.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "priority",
                "validValues": [{"id": "1", "name": "Highest", "value": "1"}]
            },
            {
                "fieldId": "customfield_10387",
                "validValues": [{"id": "10", "name": "Critical", "value": "10"}]
            },
            {
                "fieldId": "customfield_10025",
                "validValues": [{"id": "20", "name": "Support Ticket", "label": "Support Ticket"}]
            },
            {
                "fieldId": "customfield_10026",
                "validValues": [{"id": "30", "name": "Atlas Portal", "label": "Atlas Portal", "children": [{"id": "31", "name": "MIPS"}]}]
            },
            {
                "fieldId": "customfield_99999",
                "validValues": [{"id": "99", "name": "Custom Val"}]
            }
        ]
    })

    with patch("routes.jira.INTERNAL_PRIORITY_CUSTOM_FIELD", "customfield_10387"), \
         patch("features.jira.services.support_request_service.SUPPORT_REQUEST_TYPE_CUSTOM_FIELD", "customfield_10025"), \
         patch("routes.jira.PRODUCT_L1_CUSTOM_FIELD", "customfield_10026"):

        # 1. priority
        res1 = client.get("/api/jira/requesttype/101/field/priority/options", cookies={"user_session": "valid"})
        assert res1.status_code == 200
        assert len(res1.json()) == 1

        # 2. internal-priority
        res2 = client.get("/api/jira/requesttype/101/field/internal-priority/options", cookies={"user_session": "valid"})
        assert res2.status_code == 200
        assert len(res2.json()) == 1

        # 3. support-request-type
        res3 = client.get("/api/jira/requesttype/101/field/support-request-type/options", cookies={"user_session": "valid"})
        assert res3.status_code == 200
        assert len(res3.json()) == 1

        # 4. product-hierarchy
        res4 = client.get("/api/jira/requesttype/101/field/product-hierarchy/options", cookies={"user_session": "valid"})
        assert res4.status_code == 200
        assert len(res4.json()) == 1
        assert len(res4.json()[0]["children"]) == 1

        # 5. generic custom field
        res5 = client.get("/api/jira/requesttype/101/field/customfield_99999/options", cookies={"user_session": "valid"})
        assert res5.status_code == 200


def test_organization_users_endpoint(mock_jira_setup):
    mock_jira_setup.get_organization_users = AsyncMock(return_value={"values": [{"accountId": "acc-10"}]})
    res = client.get("/api/jira/organization/100/users", cookies={"user_session": "valid"})
    assert res.status_code == 200
    assert len(res.json()) == 1


def test_attachment_download_endpoint(mock_jira_setup):
    from routes.attachments import clear_ticket_access_cache
    from routes.jira import clear_ticket_attachments_cache
    clear_ticket_access_cache()
    clear_ticket_attachments_cache()
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "key": "PROJ-10",
        "labels": [],
        "reporterAccountId": "jira-acc-1",
        "attachments": [{"id": "att-100"}],
    })
    mock_jira_setup.get_attachment_content = AsyncMock(return_value=(b"data", "text/plain"))
    with patch("routes.attachments.get_jira_client", return_value=mock_jira_setup), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")):
        res = client.get("/api/jira/attachments/att-100?ticketKey=PROJ-10", cookies={"user_session": "valid"})
    assert res.status_code == 200


def test_add_ticket_comment_upload_and_jira_error_paths(mock_jira_setup):
    import io

    mock_jira_setup.upload_attachments_streamed = AsyncMock(return_value={
        "success": False,
        "status_code": 502,
        "error": "Jira upload failed",
    })
    upload_error = client.post(
        "/api/jira/tickets/PROJ-10/comment",
        data={"comment": "see attachment"},
        files=[("files", ("note.txt", io.BytesIO(b"data"), "text/plain"))],
        cookies={"user_session": "valid"},
    )
    assert upload_error.status_code == 502

    mock_jira_setup.add_platform_comment = AsyncMock(return_value={
        "success": False,
        "status_code": 400,
        "error": "INVALID_INPUT",
    })
    comment_error = client.post(
        "/api/jira/tickets/PROJ-10/comment",
        data={"comment": "bad comment"},
        cookies={"user_session": "valid"},
    )
    assert comment_error.status_code == 400
    assert comment_error.json()["success"] is False


def test_add_ticket_comment_ttfr_and_customer_auto_transition(mock_jira_setup):
    agent_session = {**MOCK_SESSION, "accountType": "atlassian", "accountId": "agent-1"}
    mock_jira_setup.add_platform_comment = AsyncMock(return_value={
        "success": True,
        "data": {"created": "2026-11-16T00:00:00Z"},
    })
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "created": "2026-11-15T00:00:00Z",
        "timeToFirstResponse": None,
    })
    with patch("routes.jira.get_user_session_data", return_value=agent_session), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=agent_session), patch("features.jira.services.comment_service.get_user_session_data", return_value=agent_session), \
         patch("features.jira.services.comment_service._is_agent_user", new_callable=AsyncMock, return_value=True), \
         patch("features.jira.services.comment_service.settings.JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD", "customfield_ttfr"):
        agent_response = client.post(
            "/api/jira/tickets/PROJ-10/comment",
            data={"comment": "First response"},
            cookies={"user_session": "valid"},
        )
    assert agent_response.status_code == 200
    mock_jira_setup.update_issue.assert_awaited_with("PROJ-10", {"customfield_ttfr": 1.0})

    mock_jira_setup.get_ticket_by_key = AsyncMock(return_value={"status": "Closed"})
    mock_jira_setup.get_ticket_transitions = AsyncMock(return_value={
        "success": True,
        "transitions": [{"id": "31", "to": {"name": "Reopened"}}],
    })
    with patch("routes.jira.get_user_session_data", return_value=MOCK_SESSION), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=MOCK_SESSION), patch("features.jira.services.comment_service.get_user_session_data", return_value=MOCK_SESSION), \
         patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "acc-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "acc-1")), \
         patch("features.jira.services.comment_service.settings.JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD", ""), \
         patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock) as log_activity:
        customer_response = client.post(
            "/api/jira/tickets/PROJ-10/comment",
            data={"comment": "Please reopen"},
            cookies={"user_session": "valid"},
        )
    assert customer_response.status_code == 200
    mock_jira_setup.transition_issue.assert_awaited_with("PROJ-10", "31")
    assert log_activity.await_count == 2


@pytest.mark.asyncio
async def test_get_jira_organization_direct_agent_customer_and_empty():
    from routes.jira import get_jira_organization

    jira = MagicMock()
    jira.get_service_desk_organizations = AsyncMock(return_value={
        "values": [
            {"id": 2, "name": "zeta", "_links": {"self": "/org/2"}},
            {"id": 1, "name": "Alpha"},
        ]
    })
    with patch("routes.jira.validate_user_session", return_value={}), patch("features.jira.services.ticket_query_service.validate_user_session", return_value={}), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True), \
         patch("routes.jira.get_jira_client", return_value=jira), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=jira), \
         patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")):
        agent_result = await get_jira_organization("valid")
    assert [org["name"] for org in agent_result["organizations"]] == ["Alpha", "zeta"]
    assert agent_result["organizations"][1]["isAgent"] is True

    jira.get_user_organizations = AsyncMock(return_value={
        "values": [{"id": 7, "name": "Customer Org"}]
    })
    with patch("routes.jira.validate_user_session", return_value={}), patch("features.jira.services.ticket_query_service.validate_user_session", return_value={}), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True), \
         patch("routes.jira.get_jira_client", return_value=jira), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=jira), \
         patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "acct-7")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "acct-7")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "acct-7")):
        customer_result = await get_jira_organization("valid")
    assert customer_result["organizations"][0]["isFallback"] is False

    with patch("routes.jira.validate_user_session", return_value={}), patch("features.jira.services.ticket_query_service.validate_user_session", return_value={}), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True), \
         patch("routes.jira.get_jira_client", return_value=jira), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=jira), \
         patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", None)), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", None)), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", None)):
        empty_result = await get_jira_organization("valid")
    assert empty_result["organizations"] == []


@pytest.mark.asyncio
async def test_get_all_linked_requests_direct_filters_and_errors():
    from fastapi import HTTPException
    from features.jira.routes import get_all_linked_requests

    jira = MagicMock()
    jira.get_linked_issues = AsyncMock(return_value={"success": False, "status_code": 404})
    with patch("features.jira.routes.validate_user_session", return_value=MOCK_SESSION), \
         patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.get_jira_client", return_value=jira):
        with pytest.raises(HTTPException) as not_found:
            await get_all_linked_requests(" PROJ-1 ", None, None, "valid")
    assert not_found.value.status_code == 404
    jira.get_linked_issues.assert_awaited_once_with("PROJ-1", exclude_restricted=False)

    jira.get_all_linked_issues = AsyncMock(return_value={"success": True, "linked_issues": [], "total": 0})
    with patch("features.jira.routes.validate_user_session", return_value=MOCK_SESSION), \
         patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.get_jira_client", return_value=jira), \
         patch("features.jira.services.linked_issue_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1", "SITE-2"]):
        result = await get_all_linked_requests(None, "SITE-2,UNKNOWN", None, "valid")
    assert result["success"] is True
    jira.get_all_linked_issues.assert_awaited_with(site_ids=["SITE-2"], exclude_restricted=False)

    jira.get_all_linked_issues = AsyncMock(return_value={"success": False, "error": "Jira offline"})
    with patch("features.jira.routes.validate_user_session", return_value=MOCK_SESSION), \
         patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.get_jira_client", return_value=jira), \
         patch("features.jira.services.linked_issue_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=[]):
        error_result = await get_all_linked_requests(None, None, None, "valid")
    assert error_result.status_code == 500
    assert error_result.body == b'{"success":false,"error":"Jira offline"}'


@pytest.mark.asyncio
async def test_create_linked_request_fallback_reporter_and_link_failure():
    from features.jira.schemas import CreateLinkedRequest
    from features.jira.routes import create_linked_request

    jira = MagicMock()
    jira.get_user_account_type = AsyncMock(return_value={"accountId": "account-9"})
    jira.create_core_issue = AsyncMock(return_value={"success": True, "data": {"key": "PROJ-9"}})
    jira.link_issues = AsyncMock(return_value={"success": False, "error": "link denied"})
    request = CreateLinkedRequest(
        projectId="PROJ",
        issueTypeId="1",
        priorityId="High",
        summary="Request",
        description="Details",
        occurredAt="Regression Testing",
    )
    with patch("features.jira.routes.validate_user_session", return_value={"email": "user@mips.com"}), \
         patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.get_jira_client", return_value=jira), \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_linked_product_hierarchy_project_keys", new_callable=AsyncMock, return_value={"PROJ"}), \
         patch("features.jira.services.linked_issue_service._populate_linked_issue_custom_fields", new_callable=AsyncMock) as populate:
        result = await create_linked_request("PROJ-1", request, "valid")

    assert result["success"] is True
    assert result["link_error"] == "link denied"
    payload = jira.create_core_issue.await_args.args[0]
    assert payload["fields"]["reporter"] == {"id": "account-9"}
    assert payload["fields"]["project"] == {"key": "PROJ"}
    assert payload["fields"]["priority"] == {"name": "High"}
    populate.assert_not_awaited()

    jira.create_core_issue = AsyncMock(return_value={"success": True, "data": {}})
    with patch("features.jira.routes.validate_user_session", return_value={}), \
         patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.get_jira_client", return_value=jira), \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_linked_product_hierarchy_project_keys", new_callable=AsyncMock, return_value={"PROJ"}):
        missing_key = await create_linked_request("PROJ-1", request, "valid")
    assert missing_key.status_code == 500


# ============================================================================
# ADF & Media Handling Unit Tests
# ============================================================================

@pytest.mark.asyncio
async def test_prepare_comment_adf_for_jira_unit(mock_jira_setup):
    from routes.jira import _prepare_comment_adf_for_jira, _is_uuid_string

    assert _is_uuid_string("12345678-1234-1234-1234-123456789abc") is True
    assert _is_uuid_string("not-a-valid-uuid") is False

    mock_jira_setup.get_media_id_from_attachment = AsyncMock(return_value="12345678-1234-1234-1234-123456789abc")

    raw_adf = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {
                        "type": "text",
                        "text": "Check color",
                        "marks": [
                            {"type": "textColor", "attrs": {"color": "black"}},
                            {"type": "textColor", "attrs": {"color": "#123456"}},
                            {"type": "textColor", "attrs": {"color": "invalid_color_xyz"}},
                            {"type": "strong"}
                        ]
                    },
                    {"type": "text", "text": ""},  # Empty text node, should be dropped
                ]
            },
            {
                "type": "mediaSingle",
                "content": [
                    {
                        "type": "media",
                        "attrs": {
                            "id": "placeholder-1?width=100",
                            "alt": "sample.png"
                        }
                    }
                ]
            },
            {
                "type": "mediaSingle",
                "content": []  # Empty mediaSingle, should be dropped
            },
            {
                "type": "mediaGroup",
                "content": [
                    {
                        "type": "media",
                        "attrs": {"id": "12345678-1234-1234-1234-123456789abc"}  # Valid UUID
                    },
                    {
                        "type": "media",
                        "attrs": {"id": "unresolved-media-id"}  # Non-UUID, should be dropped
                    }
                ]
            }
        ]
    }

    attachment_map = {
        "placeholder-1": "12345678-1234-1234-1234-123456789abc"
    }

    cleaned = await _prepare_comment_adf_for_jira(
        raw_adf,
        mock_jira_setup,
        attachment_map=attachment_map,
        is_create=False,
    )

    assert cleaned["type"] == "doc"
    para = cleaned["content"][0]
    marks = para["content"][0]["marks"]
    colors = [m["attrs"]["color"] for m in marks if m.get("type") == "textColor"]
    assert "#000000" in colors
    assert "#123456" in colors
    assert "invalid_color_xyz" not in colors


def test_strip_embedded_preview_media_and_size_validation():
    from routes.jira import _strip_embedded_preview_media, _validate_adf_size_for_jira
    from fastapi import HTTPException

    adf_with_previews = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA"},
                    {"type": "text", "text": "Valid text"}
                ]
            },
            {
                "type": "mediaSingle",
                "content": [
                    {"type": "media", "attrs": {"type": "external", "url": "https://external.com/img.png"}}
                ]
            }
        ]
    }

    stripped = _strip_embedded_preview_media(adf_with_previews, is_create=False)
    assert len(stripped["content"]) == 1  # External media dropped
    para = stripped["content"][0]
    assert len(para["content"]) == 1
    assert para["content"][0]["text"] == "Valid text"

    # Test size validation when small enough
    small_adf = {"type": "doc", "content": []}
    _validate_adf_size_for_jira(small_adf, allow_file_uploads=False)

    # Test size validation when oversized
    huge_adf = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "A" * 35000}]}]}
    with pytest.raises(HTTPException) as exc:
        _validate_adf_size_for_jira(huge_adf, allow_file_uploads=False)
    assert exc.value.status_code == 413


@pytest.mark.asyncio
async def test_cleanup_orphaned_comment_attachments_unit(mock_jira_setup):
    from routes.jira import _cleanup_orphaned_comment_attachments

    # 1. Non-numeric or S3 IDs ignored
    res_empty = await _cleanup_orphaned_comment_attachments(
        mock_jira_setup, "PROJ-10", "comm-1", ["s3-100-abc", "invalid"], {}
    )
    assert res_empty == []

    # 2. Attachment still referenced in description -> skipped
    mock_jira_setup._make_request = AsyncMock(return_value={
        "fields": {
            "description": {
                "type": "doc",
                "content": [{"type": "media", "attrs": {"id": "1001"}}]
            },
            "comment": {
                "comments": [
                    {"id": "comm-2", "body": {"type": "doc", "content": []}}
                ]
            }
        }
    })
    mock_jira_setup.delete_attachment = AsyncMock(return_value={"success": True})

    res_skipped = await _cleanup_orphaned_comment_attachments(
        mock_jira_setup, "PROJ-10", "comm-1", ["1001"], {"1001": "uuid-1"}
    )
    assert res_skipped == []

    # 3. Unreferenced attachment -> deleted successfully
    mock_jira_setup._make_request = AsyncMock(return_value={
        "fields": {
            "description": {"type": "doc", "content": []},
            "comment": {"comments": []}
        }
    })
    res_deleted = await _cleanup_orphaned_comment_attachments(
        mock_jira_setup, "PROJ-10", "comm-1", ["1002"], {"1002": "uuid-2"}
    )
    assert res_deleted == ["1002"]
    mock_jira_setup.delete_attachment.assert_called_once_with("1002")


@pytest.mark.asyncio
async def test_provision_readonly_agent_for_email_list_unit(mock_jira_setup):
    from routes.jira import _provision_readonly_agent_for_email_list

    mock_graph = AsyncMock()
    mock_graph.search_user.return_value = None
    mock_graph.invite_user.return_value = {"id": "new-uid"}
    mock_graph.check_user_in_group.return_value = False
    mock_graph.add_user_to_group.return_value = True

    mock_jira_setup.get_user_account_type = AsyncMock(return_value={"accountType": "other"})

    with patch("features.jira.helpers.helper.external_graph_client", mock_graph), \
         patch("features.jira.helpers.helper.settings.READONLY_AGENT_GROUP_ID", "grp-ro"), \
         patch("features.jira.helpers.helper.EMAIL_LIST_ALLOWED_DOMAINS", {"mips.com", "partner.com"}), \
         patch("asyncio.sleep", new_callable=AsyncMock):

        # Skip disallowed domain
        await _provision_readonly_agent_for_email_list(["bad@hacker.com"], mock_jira_setup)
        assert not mock_graph.invite_user.called

        # Success for allowed domain
        await _provision_readonly_agent_for_email_list(["test@partner.com"], mock_jira_setup)
        assert mock_graph.invite_user.called
        assert mock_graph.add_user_to_group.called


# ============================================================================
# update_ticket Endpoint Tests (Duration, Email List, Reporter, Assignee)
# ============================================================================

def test_update_ticket_duration_only(mock_jira_setup):
    with patch("features.jira.services.eval_service.EVAL_DURATION_CUSTOM_FIELD", "customfield_10099"):
        # Success
        mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
        res = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"eval_duration": "45"}},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        assert res.json().get("updated") is True

        # Failure
        mock_jira_setup.update_issue = AsyncMock(return_value={"success": False, "status_code": 500})
        res_fail = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"eval_duration": "45"}},
            cookies={"user_session": "valid"}
        )
        assert res_fail.status_code == 500


def test_update_ticket_auth_configuration_and_existing_ticket_failures(mock_jira_setup):
    with patch("routes.jira.get_user_session_data", return_value=None), patch("features.jira.routes.get_user_session_data", return_value=None), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=None), patch("features.jira.services.comment_service.get_user_session_data", return_value=None):
        unauthenticated = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"summary": "New summary"}},
            cookies={"user_session": "expired"},
        )
    assert unauthenticated.status_code == 401

    with patch("routes.jira.is_jira_enabled", return_value=False), patch("features.jira.routes.is_jira_enabled", return_value=False), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=False), patch("features.jira.services.comment_service.is_jira_enabled", return_value=False):
        disabled = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"summary": "New summary"}},
            cookies={"user_session": "valid"},
        )
    assert disabled.status_code == 503

    with patch("routes.jira.get_jira_client", return_value=None), patch("features.jira.routes.get_jira_client", return_value=None), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=None):
        unavailable = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"summary": "New summary"}},
            cookies={"user_session": "valid"},
        )
    assert unavailable.status_code == 500

    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={})
    failed_fetch = client.put(
        "/api/jira/tickets/PROJ-10",
        json={"fields": {"summary": "New summary"}},
        cookies={"user_session": "valid"},
    )
    assert failed_fetch.status_code == 500
    assert "Failed to fetch existing ticket" in failed_fetch.json()["message"]


def test_update_ticket_email_list(mock_jira_setup):
    with patch("features.jira.services.ticket_update_service.EMAIL_LIST_CUSTOM_FIELD", "customfield_10088"):
        # 1. Non-agent user trying to modify email list -> 403
        with patch("features.jira.services.ticket_update_service._is_agent_user", new_callable=AsyncMock, return_value=False), \
             patch("features.jira.services.comment_service._is_agent_user", new_callable=AsyncMock, return_value=False):
            res_forbidden = client.put(
                "/api/jira/tickets/PROJ-10",
                json={"fields": {"email_list": "test@mips.com"}},
                cookies={"user_session": "valid"}
            )
            assert res_forbidden.status_code == 403

        # 2. Agent user with invalid email list -> 400
        with patch("features.jira.services.ticket_update_service._is_agent_user", new_callable=AsyncMock, return_value=True), \
             patch("features.jira.services.comment_service._is_agent_user", new_callable=AsyncMock, return_value=True), \
             patch("features.jira.services.ticket_update_service._normalize_and_validate_email_list", side_effect=ValueError("Invalid email domain")):
            res_invalid = client.put(
                "/api/jira/tickets/PROJ-10",
                json={"fields": {"email_list": "invalid-email"}},
                cookies={"user_session": "valid"}
            )
            assert res_invalid.status_code == 400


def test_update_ticket_reporter_interception(mock_jira_setup):
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "1000",
        "key": "PROJ-10",
        "reporterAccountId": "old-acc-1",
        "reporterEmail": "old@mips.com",
        "organizations": [{"id": "org-1"}]
    })
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
    mock_jira_setup.add_participants = AsyncMock(return_value={"success": True})
    mock_jira_setup.get_user_account_info = AsyncMock(return_value={
        "accountId": "new-acc-2",
        "displayName": "New User",
        "emailAddress": "new@mips.com",
        "accountType": "customer"
    })

    with patch("features.jira.services.ticket_update_service.SITEID_CUSTOM_FIELD", "customfield_10077"), \
         patch("features.jira.services.ticket_update_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1", "SITE-2"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1", "SITE-2"]), \
         patch("features.jira.services.ticket_update_service.activity_logger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):

        # 1. Organization mismatch -> 400
        mock_jira_setup.get_user_organizations = AsyncMock(return_value={"values": [{"id": "org-99"}]})
        res_mismatch = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"reporter": {"accountId": "new-acc-2"}}},
            cookies={"user_session": "valid"}
        )
        assert res_mismatch.status_code == 400

        # 2. Successful reporter change
        mock_jira_setup.get_user_organizations = AsyncMock(return_value={"values": [{"id": "org-1"}]})
        res_ok = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"reporter": {"accountId": "new-acc-2"}}},
            cookies={"user_session": "valid"}
        )
        assert res_ok.status_code == 200
        assert mock_jira_setup.add_participants.called


def test_update_ticket_reporter_string_and_account_lookup_fallbacks(mock_jira_setup):
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "1000",
        "key": "PROJ-10",
        "reporterAccountId": "old-acc",
        "organizations": [],
    })
    mock_jira_setup.get_user_account_info = AsyncMock(side_effect=RuntimeError("profile endpoint unavailable"))
    mock_jira_setup.get_user_account_type = AsyncMock(side_effect=RuntimeError("user endpoint unavailable"))
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
    mock_jira_setup.add_participants = AsyncMock(return_value={"success": True})

    with patch("features.jira.services.ticket_update_service.get_jira_priorty_options", new_callable=AsyncMock, return_value=({}, {}, {}, {}, {}, {})), \
         patch("features.jira.services.ticket_update_service.get_field_changes", new_callable=AsyncMock, return_value=[]):
        response = client.put(
            "/api/jira/tickets/PROJ-10",
            json={"fields": {"reporter": "new-acc"}},
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 200
    mock_jira_setup.get_user_account_info.assert_awaited_once_with("new-acc")
    mock_jira_setup.get_user_account_type.assert_awaited_once_with("new-acc")
    assert mock_jira_setup.update_issue.await_args.args[1]["reporter"] == {"accountId": "new-acc"}


def test_update_ticket_assignee_and_product_hierarchy(mock_jira_setup):
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "1000",
        "key": "PROJ-10",
        "assignee": {"accountId": "agent-1"},
    })
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
    mock_jira_setup.get_user_account_type = AsyncMock(return_value={"status_code": 200, "accountId": "agent-2", "displayName": "Agent Two"})

    with patch("features.jira.services.ticket_update_service.PRODUCT_L1_CUSTOM_FIELD", "customfield_10026"), \
         patch("features.jira.services.ticket_update_service.activity_logger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):

        res = client.put(
            "/api/jira/tickets/PROJ-10",
            json={
                "fields": {
                    "assignee": {"accountId": "agent2@mips.com"},
                    "product_hierarchy": {"id": "10", "child": {"id": "20"}}
                }
            },
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200


# ============================================================================
# Comment Endpoints (Multipart, Blocked Extensions, Attachment IDs)
# ============================================================================

def test_add_ticket_comment_with_files_and_blocked_extensions(mock_jira_setup):
    import io

    # 1. Blocked extension -> 400
    bad_files = [("files", ("exploit.exe", io.BytesIO(b"binary"), "application/octet-stream"))]
    res_bad = client.post(
        "/api/jira/tickets/PROJ-10/comment",
        data={"comment": "Malicious upload"},
        files=bad_files,
        cookies={"user_session": "valid"}
    )
    assert res_bad.status_code in (400, 422)

    # 2. Valid file upload and streaming
    mock_jira_setup.upload_attachments_streamed = AsyncMock(return_value={
        "success": True,
        "data": [{"id": "1001", "filename": "valid.txt"}]
    })
    mock_jira_setup.get_media_id_from_attachment = AsyncMock(return_value="uuid-1001")
    mock_jira_setup.add_platform_comment = AsyncMock(return_value={"success": True, "id": "comm-1"})

    with patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):
        good_files = [("files", ("valid.txt", io.BytesIO(b"Hello world"), "text/plain"))]
        res_ok = client.post(
            "/api/jira/tickets/PROJ-10/comment",
            data={"comment": "Here is file", "public": "true"},
            files=good_files,
            cookies={"user_session": "valid"}
        )
        assert res_ok.status_code == 200
        assert mock_jira_setup.upload_attachments_streamed.called


@pytest.mark.parametrize("with_file", [False, True])
def test_direct_comment_activity_uses_author_summary_and_sends_email(mock_jira_setup, with_file):
    import io

    session = {"displayName": "Alice Customer", "email": "alice@customer.com"}
    mock_jira_setup.upload_attachments_streamed = AsyncMock(return_value={
        "success": True,
        "data": [{"id": "1001", "filename": "report.pdf"}],
    })
    mock_jira_setup.get_media_id_from_attachment = AsyncMock(return_value="uuid-1001")
    files = [("files", ("report.pdf", io.BytesIO(b"%PDF sample"), "application/pdf"))] if with_file else []
    with patch("features.jira.services.comment_service.get_user_session_data", return_value=session), \
         patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock) as log_activity:
        response = client.post(
            "/api/jira/tickets/PROJ-10/comment",
            data={"comment": "Thanks for the update!", "public": "true"},
            files=files,
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 200
    log_activity.assert_awaited_once()
    activity = log_activity.await_args.kwargs
    expected = "Alice Customer (alice@customer.com) commented: Thanks for the update!"
    if with_file:
        expected += " with file report.pdf"
    assert activity["metadata"][0]["summary"] == expected
    assert activity["metadata"][0]["comment"] == mock_jira_setup.add_platform_comment.await_args.kwargs["body_adf"]
    assert activity["skip_email"] is False


def test_update_ticket_comment_multipart_and_orphan_cleanup(mock_jira_setup):
    import io

    mock_jira_setup.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {
            "id": "comm-1",
            "jsmPublic": False,
            "author": {"emailAddress": "user@mips.com", "displayName": "Test User"},
            "body": {"type": "doc", "version": 1, "content": []}
        }
    })
    mock_jira_setup._make_request = AsyncMock(return_value={
        "fields": {
            "attachment": [{"id": "1001", "filename": "old.png", "mediaId": "uuid-1"}],
            "description": {"type": "doc", "content": []},
            "comment": {"comments": []}
        }
    })
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "key": "PROJ-10",
        "fields": {
            "attachment": [{"id": "1001", "filename": "old.png", "mediaId": "uuid-1"}]
        }
    })
    mock_jira_setup.delete_attachment = AsyncMock(return_value={"success": True})
    mock_jira_setup.update_platform_comment = AsyncMock(return_value={"success": True, "data": {"id": "comm-1"}})
    mock_jira_setup.upload_attachments_streamed = AsyncMock(return_value={"success": True, "data": []})

    with patch("routes.jira._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("agent", "agent-acc-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=True), \
         patch("features.jira.services.comment_service._is_jira_comment_author", new_callable=AsyncMock, return_value=True), \
         patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):
        form_data = {
            "comment": "Edited comment",
            "keptAttachmentIds": "[]",
            "deleted_attachment_ids": '["1001"]',
        }
        res = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-1",
            data=form_data,
            files=[("files", ("dummy.txt", io.BytesIO(b"content"), "text/plain"))],
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200

        # Also JSON edit
        res_json = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-1",
            json={"comment": "Edited comment JSON"},
            cookies={"user_session": "valid"}
        )
        assert res_json.status_code == 200


def test_update_ticket_comment_author_checks_and_attachment_retry(mock_jira_setup):
    comment_data = {
        "id": "comm-2",
        "jsmPublic": False,
        "author": {"emailAddress": "user@mips.com", "displayName": "Test User"},
        "body": {"type": "doc", "version": 1, "content": []},
    }
    mock_jira_setup.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": comment_data,
    })
    mock_jira_setup.update_platform_comment = AsyncMock(side_effect=[
        {"success": False, "error": "ATTACHMENT_VALIDATION_ERROR"},
        {"success": True, "data": {"id": "comm-2"}},
    ])

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=False):
        public_comment = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-2",
            json={"comment": "Edit attempt"},
            cookies={"user_session": "valid"},
        )
        assert public_comment.status_code == 403

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=True), \
         patch("features.jira.services.comment_service._is_jira_comment_author", new_callable=AsyncMock, return_value=False):
        wrong_author = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-2",
            json={"comment": "Edit attempt"},
            cookies={"user_session": "valid"},
        )
        assert wrong_author.status_code == 403

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=True), \
         patch("features.jira.services.comment_service._is_jira_comment_author", new_callable=AsyncMock, return_value=True), \
         patch("features.jira.helpers.adf_helper._build_attachment_uuid_map", new_callable=AsyncMock, return_value={}), patch("features.jira.services.comment_service._build_attachment_uuid_map", new_callable=AsyncMock, return_value={}), \
         patch("features.jira.helpers.adf_helper._prepare_comment_adf_for_jira", new_callable=AsyncMock, side_effect=lambda body, jira, mapping: body), \
         patch("features.jira.services.comment_service._cleanup_orphaned_comment_attachments", new_callable=AsyncMock, return_value=[]), \
         patch("routes.jira.asyncio.sleep", new_callable=AsyncMock), \
         patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):
        retried = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-2",
            json={"comment": "Updated after indexing"},
            cookies={"user_session": "valid"},
        )

    assert retried.status_code == 200
    assert mock_jira_setup.update_platform_comment.await_count == 2
    assert mock_jira_setup.update_platform_comment.await_args.kwargs["public"] is False


def test_update_ticket_comment_error_responses(mock_jira_setup):
    empty = client.put(
        "/api/jira/tickets/PROJ-10/comments/comm-3",
        json={},
        cookies={"user_session": "valid"},
    )
    assert empty.status_code == 400

    with patch("routes.jira.get_user_session_data", return_value=None), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=None), patch("features.jira.services.comment_service.get_user_session_data", return_value=None):
        unauthenticated = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-3",
            json={"comment": "Edit"},
            cookies={"user_session": "expired"},
        )
    assert unauthenticated.status_code == 401

    with patch("routes.jira.is_jira_enabled", return_value=False), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=False), patch("features.jira.services.comment_service.is_jira_enabled", return_value=False):
        disabled = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-3",
            json={"comment": "Edit"},
            cookies={"user_session": "valid"},
        )
    assert disabled.status_code == 503

    mock_jira_setup.get_issue_comment = AsyncMock(return_value={
        "success": False,
        "status_code": 404,
        "error": "Comment not found",
    })
    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")):
        missing = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-3",
            json={"comment": "Edit"},
            cookies={"user_session": "valid"},
        )
    assert missing.status_code == 404
    assert missing.json()["error"] == "Comment not found"

    mock_jira_setup.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {
            "id": "comm-3",
            "jsmPublic": False,
            "author": {"emailAddress": "user@mips.com", "displayName": "Test User"},
            "body": {"type": "doc", "version": 1, "content": []},
        },
    })
    mock_jira_setup.update_platform_comment = AsyncMock(return_value={
        "success": False,
        "status_code": 413,
        "error": "CONTENT_LIMIT_EXCEEDED",
    })
    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=True), \
         patch("features.jira.services.comment_service._is_jira_comment_author", new_callable=AsyncMock, return_value=True), \
         patch("features.jira.helpers.adf_helper._build_attachment_uuid_map", new_callable=AsyncMock, return_value={}), patch("features.jira.services.comment_service._build_attachment_uuid_map", new_callable=AsyncMock, return_value={}), \
         patch("features.jira.helpers.adf_helper._prepare_comment_adf_for_jira", new_callable=AsyncMock, side_effect=lambda body, jira, mapping: body):
        too_large = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-3",
            json={"comment": "Edit"},
            cookies={"user_session": "valid"},
        )
    assert too_large.status_code == 413
    assert "too large" in too_large.json()["error"]


def test_update_ticket_comment_preserves_kept_attachments_and_tracks_s3_changes(mock_jira_setup):
    old_body = {
        "type": "doc",
        "version": 1,
        "content": [{
            "type": "paragraph",
            "content": [{
                "type": "text",
                "text": "Old note [[S3_ATTACHMENT|old.txt|https://files/old]]",
            }],
        }],
    }
    mock_jira_setup.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {
            "id": "comm-4",
            "jsmPublic": False,
            "author": {"emailAddress": "user@mips.com", "displayName": "Test User"},
            "body": old_body,
        },
    })
    mock_jira_setup.get_media_id_from_attachment = AsyncMock(return_value="fedcba98-7654-3210-fedc-ba9876543210")
    mock_jira_setup.update_platform_comment = AsyncMock(return_value={
        "success": True,
        "data": {"id": "comm-4"},
    })

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("agent", "agent-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=True), \
         patch("features.jira.services.comment_service._is_jira_comment_author", new_callable=AsyncMock, return_value=True), \
         patch("features.jira.helpers.adf_helper._build_attachment_uuid_map", new_callable=AsyncMock, return_value={
             "att-9": "abcdef00-0000-0000-0000-000000000009",
             "report.pdf": "abcdef00-0000-0000-0000-000000000009",
         }), patch("features.jira.services.comment_service._build_attachment_uuid_map", new_callable=AsyncMock, return_value={
             "att-9": "abcdef00-0000-0000-0000-000000000009",
             "report.pdf": "abcdef00-0000-0000-0000-000000000009",
         }), \
         patch("features.jira.helpers.adf_helper._prepare_comment_adf_for_jira", new_callable=AsyncMock, side_effect=lambda body, jira, mapping: body), \
         patch("features.jira.helpers.adf_helper._merge_existing_media_attrs", new_callable=AsyncMock), \
         patch("features.jira.services.comment_service._cleanup_orphaned_comment_attachments", new_callable=AsyncMock, return_value=["old-att"]), \
         patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock) as activity_log:
        response = client.put(
            "/api/jira/tickets/PROJ-10/comments/comm-4",
            json={
                "comment": "New note [[S3_ATTACHMENT|new.txt|https://files/new]]",
                "keptAttachmentIds": ["att-9", "inline-image.png", "att-10"],
                "deleted_attachment_ids": ["old-att"],
            },
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 200
    assert mock_jira_setup.get_media_id_from_attachment.await_args.args[0] == "att-10"
    metadata = activity_log.await_args.kwargs["metadata"][0]
    assert metadata["deleted_attachments"] == ["old-att"]
    assert "old.txt" in metadata["deleted_attachment_names"]
    assert "new.txt" in metadata["summary"]


# ============================================================================
# Additional Comprehensive Deep-Path Unit Tests for routes/jira.py
# ============================================================================

@pytest.mark.asyncio
async def test_merge_preserved_media_attrs():
    from routes.jira import _merge_existing_media_attrs

    existing_adf = {
        "type": "doc",
        "content": [
            {
                "type": "media",
                "attrs": {
                    "id": "1001",
                    "collection": "col-orig",
                    "width": 200,
                    "height": 100,
                    "alt": "orig-alt",
                    "type": "file"
                }
            }
        ]
    }

    new_adf = {
        "type": "doc",
        "content": [
            {
                "type": "media",
                "attrs": {"id": "1001"}
            }
        ]
    }

    mock_jira = MagicMock()
    mock_jira.get_media_id_from_attachment = AsyncMock(return_value="uuid-1001")

    await _merge_existing_media_attrs(
        new_adf=new_adf,
        existing_adf=existing_adf,
        jira_client=mock_jira,
        attachment_map={"1001": "uuid-1001"}
    )

    attrs = new_adf["content"][0]["attrs"]
    assert attrs["collection"] == "col-orig"
    assert attrs["width"] == 200
    assert attrs["height"] == 100
    assert attrs["alt"] == "orig-alt"


def test_append_standard_attachments_mediagroup():
    from routes.jira import _append_unreferenced_attachment_media_group

    # 1. Empty adf or empty map
    assert _append_unreferenced_attachment_media_group({}, {}) == {}

    # 2. Append non-inline uuid to mediaGroup
    adf = {"type": "doc", "content": []}
    att_map = {
        "doc.pdf": "12345678-1234-1234-1234-123456789abc",
        "inline_img.png": "87654321-4321-4321-4321-cba987654321"  # inline file name pattern
    }

    result = _append_unreferenced_attachment_media_group(adf, att_map)
    assert len(result["content"]) == 1
    media_group = result["content"][0]
    assert media_group["type"] == "mediaGroup"
    assert media_group["content"][0]["attrs"]["id"] == "12345678-1234-1234-1234-123456789abc"


@pytest.mark.asyncio
async def test_get_site_ids_from_entra_and_endpoint():
    import routes.jira as jira_routes
    from fastapi import HTTPException
    from routes.jira import _get_site_ids_and_user_existence_from_entra

    # 1. Empty email or no graph client
    assert await _get_site_ids_and_user_existence_from_entra("") == ([], False)

    mock_graph = AsyncMock()
    with patch("features.jira.helpers.helper.resolve_graph_client_and_user_for_email", new_callable=AsyncMock) as mock_resolve:
        # User not found in graph
        mock_resolve.return_value = None
        assert await _get_site_ids_and_user_existence_from_entra("missing@mips.com") == ([], False)

        # User found, no groups
        mock_resolve.return_value = (mock_graph, {"id": "uid-1"}, "external")
        mock_graph.get_user_group_names.return_value = []
        assert await _get_site_ids_and_user_existence_from_entra("user@mips.com") == ([], True)

        # User found with matching partner group names
        mock_graph.get_user_group_names.return_value = [
            "partner-abc-pyrenees-site1",
            "partner-xyz-pyrenees-SITE2",
            "unrelated-group"
        ]
        sites, exists = await _get_site_ids_and_user_existence_from_entra("user@mips.com")
        assert exists is True
        assert sites == ["site1", "site2"]

        # Exception branch
        mock_graph.get_user_group_names.side_effect = RuntimeError("Graph fail")
        assert await _get_site_ids_and_user_existence_from_entra("err@mips.com") == ([], False)

    # Test the API endpoint /api/jira/user/site-ids
    with patch("routes.jira.get_user_session_data", return_value={"email": "u@m.com"}), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value={"email": "u@m.com"}), patch("features.jira.services.comment_service.get_user_session_data", return_value={"email": "u@m.com"}), \
         patch("routes.jira._get_site_ids_and_user_existence_from_entra", new_callable=AsyncMock, return_value=(["s1"], True)):
        res = client.get("/api/jira/user/site-ids", cookies={"user_session": "val"})
        assert res.status_code == 200
        assert res.json()["site_ids"] == ["s1"]

    with patch.object(jira_routes, "get_user_session_data", return_value=None):
        with pytest.raises(HTTPException) as exc:
            await jira_routes.get_user_site_ids(email=None, account_id=None, user_session=None)
        assert exc.value.status_code == 401

    jira_client = MagicMock()
    jira_client.get_user_account_info = AsyncMock(return_value={"email": "resolved@mips.com"})
    with patch.object(jira_routes, "get_user_session_data", return_value=None), \
         patch.object(jira_routes, "get_jira_client", return_value=jira_client), \
         patch.object(jira_routes, "_get_site_ids_and_user_existence_from_entra", new_callable=AsyncMock, return_value=(["site"], True)):
        result = await jira_routes.get_user_site_ids(email=None, account_id=" account ", user_session=None)
        assert result == {"success": True, "user_exists": True, "site_ids": ["site"]}
        jira_client.get_user_account_info.assert_awaited_once_with("account")

    jira_client.get_user_account_info = AsyncMock(return_value=None)
    jira_client.get_user_account_type = AsyncMock(return_value={"emailAddress": "fallback@mips.com"})
    with patch.object(jira_routes, "get_user_session_data", return_value=None), \
         patch.object(jira_routes, "get_jira_client", return_value=jira_client), \
         patch.object(jira_routes, "_get_site_ids_and_user_existence_from_entra", new_callable=AsyncMock, return_value=([], False)):
        result = await jira_routes.get_user_site_ids(email=None, account_id="account", user_session=None)
        assert result == {"success": True, "user_exists": False, "site_ids": []}
        jira_client.get_user_account_type.assert_awaited_once_with("account")

    dynamo = MagicMock()
    dynamo.get_agent_by_account_id = AsyncMock(return_value={"emailAddress": "agent@mips.com"})
    jira_client.get_user_account_info = AsyncMock(return_value=None)
    jira_client.get_user_account_type = AsyncMock(return_value=None)
    with patch.object(jira_routes, "get_user_session_data", return_value=None), \
         patch.object(jira_routes, "get_jira_client", return_value=jira_client), \
         patch.object(jira_routes, "DynamoDbService", return_value=dynamo), \
         patch.object(jira_routes, "_get_site_ids_and_user_existence_from_entra", new_callable=AsyncMock, return_value=(["agent-site"], True)):
        result = await jira_routes.get_user_site_ids(email=None, account_id="agent-id", user_session=None)
        assert result["site_ids"] == ["agent-site"]
        dynamo.get_agent_by_account_id.assert_awaited_once_with("agent-id")

    with patch.object(jira_routes, "get_user_session_data", return_value=None), \
         patch.object(jira_routes, "get_jira_client", side_effect=RuntimeError("jira unavailable")):
        result = await jira_routes.get_user_site_ids(email=None, account_id="unknown", user_session=None)
        assert result == {"success": True, "user_exists": False, "site_ids": []}


@pytest.mark.asyncio
async def test_enrich_ticket_reporter_emails():
    from routes.jira import _enrich_ticket_reporter_emails

    mock_jira = MagicMock()
    # Account 101 resolved via get_user_account_info
    mock_jira.get_user_account_info = AsyncMock(return_value={"emailAddress": "user101@mips.com"})
    # Account 102 fails get_user_account_info, resolved via get_user_account_type
    mock_jira.get_user_account_type = AsyncMock(return_value={"emailAddress": "user102@mips.com"})

    tickets = [
        {"key": "T-1", "reporter": {"accountId": "101"}},
        {"key": "T-2", "reporter": {"accountId": "102"}},
        {"key": "T-3", "reporter": {"accountId": "103", "emailAddress": "already@mips.com"}},
        {"key": "T-4", "reporter": "not-a-dict"}
    ]

    await _enrich_ticket_reporter_emails(mock_jira, tickets)
    # Note: the function queries and gathers email_by_account mapping internally
    mock_jira.get_user_account_info.assert_called()


@pytest.mark.asyncio
async def test_enrich_ticket_reporter_email_fallbacks_and_failures():
    from routes.jira import _enrich_ticket_reporter_emails

    jira_client = MagicMock()
    async def get_account_info(account_id):
        if account_id == "type":
            raise RuntimeError("temporary error")
        return None

    async def get_account_type(account_id):
        if account_id == "type":
            return {"emailAddress": "from-type@example.com"}
        if account_id == "unresolved":
            raise RuntimeError("offline")
        return None

    jira_client.get_user_account_info = AsyncMock(side_effect=get_account_info)
    jira_client.get_user_account_type = AsyncMock(side_effect=get_account_type)
    tickets = [
        {"reporter": {"accountId": "type"}},
        {"reporter": {"accountId": "session"}},
        {"reporter": {"accountId": "unresolved"}},
        {"reporter": {"accountId": "   "}},
        {"reporter": {"emailAddress": "existing@example.com", "accountId": "already"}},
        {"reporter": None},
    ]

    await _enrich_ticket_reporter_emails(
        jira_client,
        tickets,
        session_email=" Session@Example.com ",
        session_account_id="session",
    )

    assert tickets[0]["reporter"]["emailAddress"] == "from-type@example.com"
    assert tickets[1]["reporter"]["emailAddress"] == "session@example.com"
    assert "emailAddress" not in tickets[2]["reporter"]
    assert tickets[4]["reporter"]["emailAddress"] == "existing@example.com"
    assert jira_client.get_user_account_info.await_count == 3


def test_get_priorities_for_project_endpoint(mock_jira_setup):
    mock_jira_setup.get_priorities = AsyncMock(return_value={
        "success": True,
        "data": [{"id": "1", "name": "High"}, {"id": "2", "name": "Low"}]
    })

    with patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True):
        res = client.get("/api/jira/projects/10001/priorities", cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert len(res.json()["priorities"]) == 2

    # With issueTypeId query param (e.g. Story where priority was removed)
    mock_jira_setup.get_priorities = AsyncMock(return_value={"success": True, "data": []})
    with patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True):
        res_it = client.get("/api/jira/projects/10001/priorities?issueTypeId=20002", cookies={"user_session": "valid"})
        assert res_it.status_code == 200
        assert res_it.json()["priorities"] == []
        mock_jira_setup.get_priorities.assert_awaited_once_with("10001", issue_type_id="20002")

    # Error from JIRA
    mock_jira_setup.get_priorities = AsyncMock(return_value={"success": False, "error": "Project not found"})
    with patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True):
        res_err = client.get("/api/jira/projects/10001/priorities", cookies={"user_session": "valid"})
        assert res_err.status_code == 500


def test_update_ticket_sync_raw_participants(mock_jira_setup):
    mock_jira_setup.get_ticket_by_key = AsyncMock(return_value={"id": "10001", "key": "PROJ-1", "fields": {}})
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={"id": "10001", "key": "PROJ-1", "fields": {}})
    mock_jira_setup.get_user_account_type = AsyncMock(return_value={"status_code": 200, "accountId": "acc-new"})
    mock_jira_setup.add_participants = AsyncMock(return_value={"success": True})
    mock_jira_setup.remove_participants = AsyncMock(return_value={"success": True})
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})

    with patch("routes.jira._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("agent", "agent-acc-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=True), \
         patch("features.jira.services.comment_service._is_jira_comment_author", new_callable=AsyncMock, return_value=True), \
         patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):
        payload = {
            "ticket_key": "PROJ-1",
            "participants": {
                "add": ["new_user@mips.com", "existing_id_123"],
                "remove": ["old_id_456"]
            }
        }
        res = client.put(
            "/api/jira/tickets/PROJ-1",
            json=payload,
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        mock_jira_setup.add_participants.assert_called_once_with("PROJ-1", ["acc-new", "existing_id_123"])
        mock_jira_setup.remove_participants.assert_called_once_with("PROJ-1", ["old_id_456"])


def test_add_ticket_comment_ttfr_and_customer_automove(mock_jira_setup):
    from config.settings import settings

    # 1. Agent public comment calculates TTFR
    mock_jira_setup.add_platform_comment = AsyncMock(return_value={
        "success": True,
        "id": "comm-ttfr",
        "data": {"id": "comm-ttfr", "created": "2026-11-04T12:00:00.000Z"}
    })
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "key": "PROJ-1",
        "created": "2026-11-04T10:00:00.000Z",
        "timeToFirstResponse": None  # Not yet calculated
    })
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
    mock_jira_setup.get_ticket_by_key = AsyncMock(return_value={"status": "Open"})

    with patch("routes.jira._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("agent", "agent-acc-1")), \
         patch("features.jira.services.comment_service._is_agent_user", new_callable=AsyncMock, return_value=True), \
         patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock), \
         patch.object(settings, "JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD", "customfield_10099"):

        res = client.post(
            "/api/jira/tickets/PROJ-1/comment",
            data={"comment": "Hello, agent here", "public": "true"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        mock_jira_setup.update_issue.assert_called_once()
        assert "customfield_10099" in mock_jira_setup.update_issue.call_args[0][1]

    # 2. Customer comments on 'Waiting for Customer' ticket -> auto-moves to 'In Progress'
    mock_jira_setup.get_ticket_by_key = AsyncMock(return_value={"status": "Waiting for Customer"})
    mock_jira_setup.get_ticket_transitions = AsyncMock(return_value={
        "success": True,
        "transitions": [{"id": "tr-in-progress", "to": {"name": "In Progress"}}]
    })
    mock_jira_setup.transition_issue = AsyncMock(return_value={"success": True})

    with patch("routes.jira._resolve_account_info", return_value=("customer", "cust-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("customer", "cust-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("customer", "cust-acc-1")), \
         patch("features.jira.services.comment_service._is_agent_user", new_callable=AsyncMock, return_value=False), \
         patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):

        res_cust = client.post(
            "/api/jira/tickets/PROJ-1/comment",
            data={"comment": "Customer update reply", "public": "true"},
            cookies={"user_session": "valid"}
        )
        assert res_cust.status_code == 200
        mock_jira_setup.transition_issue.assert_called_once_with("PROJ-1", "tr-in-progress")


def test_update_comment_retry_and_error_branches(mock_jira_setup):
    mock_jira_setup.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {
            "id": "c-1",
            "body": {"type": "doc", "content": []},
            "author": {"accountId": "agent-acc-1", "displayName": "Agent"}
        }
    })
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "fields": {"attachment": []}
    })

    # ATTACHMENT_VALIDATION_ERROR then success on retry
    mock_jira_setup.update_platform_comment = AsyncMock(side_effect=[
        {"success": False, "error": "ATTACHMENT_VALIDATION_ERROR: Media not ready"},
        {"success": True, "data": {"id": "c-1"}}
    ])

    with patch("routes.jira._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("agent", "agent-acc-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=True), \
         patch("features.jira.services.comment_service._is_jira_comment_author", new_callable=AsyncMock, return_value=True), \
         patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock), \
         patch("asyncio.sleep", new_callable=AsyncMock):

        res = client.put(
            "/api/jira/tickets/PROJ-1/comments/c-1",
            json={"comment": "Retrying comment edit"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        assert mock_jira_setup.update_platform_comment.call_count == 2

    # CONTENT_LIMIT_EXCEEDED -> 413
    mock_jira_setup.update_platform_comment = AsyncMock(return_value={
        "success": False,
        "error": "CONTENT_LIMIT_EXCEEDED: payload size limit"
    })
    with patch("routes.jira._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("agent", "agent-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("agent", "agent-acc-1")), \
         patch("features.jira.services.comment_service._comment_is_internal_from_jira", return_value=True), \
         patch("features.jira.services.comment_service._is_jira_comment_author", new_callable=AsyncMock, return_value=True), \
         patch("routes.jira.activityLogger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):

        res_413 = client.put(
            "/api/jira/tickets/PROJ-1/comments/c-1",
            json={"comment": "Too big"},
            cookies={"user_session": "valid"}
        )
        assert res_413.status_code == 413




# ============================================================================
# Additional Comprehensive Endpoint Tests for 100% routes/jira.py Coverage
# ============================================================================

def test_link_existing_issues_and_unlink(mock_jira_setup):
    # 1. Empty issueKeys -> 400
    res_empty = client.post(
        "/api/jira/tickets/PROJ-1/link-existing",
        json={"issueKeys": []},
        cookies={"user_session": "valid"}
    )
    assert res_empty.status_code == 400

    # 2. Valid link-existing
    mock_jira_setup.link_issues = AsyncMock(return_value={"success": True})
    mock_jira_setup.update_issue = AsyncMock(return_value={"success": True})
    res_link = client.post(
        "/api/jira/tickets/PROJ-1/link-existing",
        json={"issueKeys": ["PROJ-2"]},
        cookies={"user_session": "valid"}
    )
    assert res_link.status_code == 200
    assert res_link.json()["success"] is True

    # 3. Disallowed project prefix
    res_disallowed = client.post(
        "/api/jira/tickets/PROJ-1/link-existing",
        json={"issueKeys": ["DISALLOWED-99"]},
        cookies={"user_session": "valid"}
    )
    assert res_disallowed.status_code == 200
    assert res_disallowed.json()["success"] is False
    assert len(res_disallowed.json()["errors"]) == 1

    # 4. Unlink success
    mock_jira_setup.unlink_issue_by_keys = AsyncMock(return_value={"success": True})
    res_unlink = client.delete(
        "/api/jira/tickets/PROJ-1/unlink/PROJ-2",
        cookies={"user_session": "valid"}
    )
    assert res_unlink.status_code == 200
    assert res_unlink.json()["success"] is True

    # 5. Unlink failure
    mock_jira_setup.unlink_issue_by_keys = AsyncMock(return_value={"success": False, "error": "Unlink failed"})
    res_unlink_fail = client.delete(
        "/api/jira/tickets/PROJ-1/unlink/PROJ-2",
        cookies={"user_session": "valid"}
    )
    assert res_unlink_fail.status_code == 500


def test_link_existing_issues_normalizes_keys_and_aggregates_failures(mock_jira_setup):
    mock_jira_setup.get_all_projects = AsyncMock(return_value={
        "success": True,
        "data": [{"key": "PROJ"}, {"key": "CORE"}],
    })
    mock_jira_setup.get_ticket_by_key = AsyncMock(side_effect=RuntimeError("parent unavailable"))
    mock_jira_setup.link_issues = AsyncMock(side_effect=[
        {"success": True},
        {"success": False, "error": "Jira rejected link"},
    ])

    with patch("features.jira.services.linked_issue_service._populate_linked_issue_custom_fields", new_callable=AsyncMock, return_value={"success": True}):
        response = client.post(
            "/api/jira/tickets/1/link-existing",
            json={"issueKeys": ["", "PROJ-1", "CORE-2", "CORE-3", "BAD-4"]},
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 200
    data = response.json()
    assert data["linked"] == ["CORE-2"]
    assert data["total_linked"] == 1
    assert [item["key"] for item in data["errors"]] == ["CORE-3", "BAD-4"]
    assert mock_jira_setup.link_issues.await_args_list[0].kwargs["inward_issue_key"] == "PROJ-1"


def test_dashboard_counts_endpoint(mock_jira_setup):
    # Success as agent
    with patch("routes.jira._resolve_account_info", return_value=("atlassian", "agent-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("atlassian", "agent-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("atlassian", "agent-acc-1")):
        res_agent = client.get("/api/jira/tickets/counts", cookies={"user_session": "valid"})
        assert res_agent.status_code == 200
        assert res_agent.json()["counts"]["unassigned"] == 2

    # Success as customer
    with patch("routes.jira._resolve_account_info", return_value=("customer", "cust-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("customer", "cust-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("customer", "cust-acc-1")):
        mock_jira_setup.get_user_organizations = AsyncMock(return_value={"values": [{"name": "Org 1"}]})
        res_cust = client.get("/api/jira/tickets/counts", cookies={"user_session": "valid"})
        assert res_cust.status_code == 200


def test_get_issue_activities_auth_configuration_and_jira_failures(mock_jira_setup):
    endpoint = "/api/jira/tickets/PROJ-10/activities"
    with patch("routes.jira.get_user_session_data", return_value=None), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value=None), patch("features.jira.services.comment_service.get_user_session_data", return_value=None):
        assert client.get(endpoint, cookies={"user_session": "valid"}).status_code == 401

    with patch("routes.jira.get_user_session_data", return_value={"email": "user@example.com"}), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value={"email": "user@example.com"}), patch("features.jira.services.comment_service.get_user_session_data", return_value={"email": "user@example.com"}), \
         patch("routes.jira.is_jira_enabled", return_value=False), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=False), patch("features.jira.services.comment_service.is_jira_enabled", return_value=False):
        assert client.get(endpoint, cookies={"user_session": "valid"}).status_code == 503

    with patch("routes.jira.get_user_session_data", return_value={"email": "user@example.com"}), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value={"email": "user@example.com"}), patch("features.jira.services.comment_service.get_user_session_data", return_value={"email": "user@example.com"}), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True):
        assert client.get(
            "/api/jira/tickets/OTHER-10/activities",
            cookies={"user_session": "valid"},
        ).status_code == 404

    mock_jira_setup.get_issue_activities = AsyncMock(return_value={
        "success": False,
        "error": "Jira unavailable",
    })
    with patch("routes.jira.get_user_session_data", return_value={"email": "user@example.com"}), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value={"email": "user@example.com"}), patch("features.jira.services.comment_service.get_user_session_data", return_value={"email": "user@example.com"}), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True):
        failed = client.get(endpoint, cookies={"user_session": "valid"})
    assert failed.status_code == 500
    assert failed.json()["message"] == "Jira unavailable"


def test_get_ticket_detail_access_controls(mock_jira_setup):
    # Outside project -> 404
    res_outside = client.get("/api/jira/tickets/OTHER-10", cookies={"user_session": "valid"})
    assert res_outside.status_code == 404

    # Ticket not found -> 404
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value=None)
    res_not_found = client.get("/api/jira/tickets/PROJ-10", cookies={"user_session": "valid"})
    assert res_not_found.status_code == 404

    # Valid ticket for reporter
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "10001",
        "key": "PROJ-10",
        "reporterAccountId": "jira-acc-1",
        "organizations": [{"name": "Org 1"}],
        "comments": [{"id": "c-1", "isInternal": False}, {"id": "c-2", "isInternal": True}],
        "attachments": [{"id": "att-1"}]
    })
    with patch("routes.jira._resolve_account_info", return_value=("customer", "jira-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("customer", "jira-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("customer", "jira-acc-1")):
        mock_jira_setup.get_user_organizations = AsyncMock(return_value={"values": [{"name": "Org 1"}]})
        res_ok = client.get("/api/jira/tickets/PROJ-10", cookies={"user_session": "valid"})
        assert res_ok.status_code == 200
        # Internal comment filtered for customer
        assert len(res_ok.json()["ticket"]["comments"]) == 1


def test_get_ticket_detail_customer_site_match_filters_internal_attachments(mock_jira_setup):
    from config.constants import EMAIL_LIST_CUSTOM_FIELD

    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "10002",
        "key": "PROJ-11",
        "reporterAccountId": "another-customer",
        "siteId": "SITE-2, SITE-1",
        "organizations": [{"id": "org-1", "name": "Org 1"}],
        "comments": [
            {
                "id": "private",
                "authorEmail": "agent@example.com",
                "isInternal": True,
                "body": {"content": [{"type": "media", "attrs": {"id": "att-private"}}]},
            },
            {
                "id": "public",
                "authorEmail": "customer@example.com",
                "isInternal": False,
                "body": {"content": [{"type": "media", "attrs": {"id": "att-public"}}]},
            },
        ],
        "attachments": [{"id": "att-private"}, {"id": "att-public"}],
        "emailList": "hidden@example.com",
        EMAIL_LIST_CUSTOM_FIELD: "hidden@example.com",
        "fields": {EMAIL_LIST_CUSTOM_FIELD: "hidden@example.com"},
        "evalLicenseProduct": "Eval Product",
    })
    mock_jira_setup.get_user_organizations = AsyncMock(
        return_value={"values": [{"name": "Org 1"}]}
    )

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")), \
         patch("routes.jira._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["site-1"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["site-1"]), \
         patch("routes.jira._is_gtc_user", return_value=True), patch("features.jira.services.ticket_query_service._is_gtc_user", return_value=True), \
         patch("routes.jira._product_service.get_eccn_for_eval_product", return_value={"code": "ECCN-1"}):
        response = client.get(
            "/api/jira/tickets/PROJ-11",
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 200
    ticket = response.json()["ticket"]
    assert [comment["id"] for comment in ticket["comments"]] == ["public"]
    assert ticket["attachments"] == [{"id": "att-public"}]
    assert "emailList" not in ticket
    assert EMAIL_LIST_CUSTOM_FIELD not in ticket
    assert EMAIL_LIST_CUSTOM_FIELD not in ticket["fields"]
    assert ticket["eccn"] == {"code": "ECCN-1"}


def test_get_ticket_detail_uses_safe_comment_filter_after_malformed_media(mock_jira_setup):
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "10003",
        "key": "PROJ-15",
        "siteId": "SITE-1",
        "organizations": [],
        "comments": [
            {
                "id": "broken-private",
                "isInternal": True,
                "body": {"type": "media", "attrs": None},
            },
            {"id": "public", "isInternal": False, "body": "public text"},
        ],
        "attachments": [{"id": "att-1"}],
    })

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "customer-1")), \
         patch("routes.jira._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["site-1"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["site-1"]), \
         patch("routes.jira._is_gtc_user", return_value=False), patch("features.jira.services.ticket_query_service._is_gtc_user", return_value=False):
        response = client.get(
            "/api/jira/tickets/PROJ-15",
            cookies={"user_session": "valid"},
        )

    assert response.status_code == 200
    assert [comment["id"] for comment in response.json()["ticket"]["comments"]] == ["public"]


def test_get_ticket_detail_restricted_agent_requires_group(mock_jira_setup):
    from routes.jira import RESTRICTED_ORG_AGENT_GROUP

    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "10003",
        "key": "PROJ-12",
        "labels": ["restricted_org"],
        "emailList": " ONE@example.com, two@example.com ",
        "fields": {},
        "comments": [],
    })

    with patch("routes.jira.get_user_session_data", return_value={
        **MOCK_SESSION,
        "groups": [],
    }), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value={
        **MOCK_SESSION,
        "groups": [],
    }), patch("features.jira.services.comment_service.get_user_session_data", return_value={
        **MOCK_SESSION,
        "groups": [],
    }), patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")):
        denied = client.get("/api/jira/tickets/PROJ-12", cookies={"user_session": "valid"})
    assert denied.status_code == 404

    with patch("routes.jira.get_user_session_data", return_value={
        **MOCK_SESSION,
        "groups": [RESTRICTED_ORG_AGENT_GROUP],
    }), patch("features.jira.services.ticket_query_service.get_user_session_data", return_value={
        **MOCK_SESSION,
        "groups": [RESTRICTED_ORG_AGENT_GROUP],
    }), patch("features.jira.services.comment_service.get_user_session_data", return_value={
        **MOCK_SESSION,
        "groups": [RESTRICTED_ORG_AGENT_GROUP],
    }), patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")):
        allowed = client.get("/api/jira/tickets/PROJ-12", cookies={"user_session": "valid"})
    assert allowed.status_code == 200
    assert allowed.json()["ticket"]["emailList"] == ["one@example.com", "two@example.com"]


def test_get_ticket_detail_enforces_customer_org_and_eval_reporter_access(mock_jira_setup):
    mock_jira_setup.get_user_organizations = AsyncMock(return_value={
        "values": [{"name": "Allowed Org"}],
    })
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "id": "10004",
        "key": "PROJ-13",
        "reporterAccountId": "jira-acc-1",
        "organizations": [{"name": "Different Org"}],
        "comments": [],
    })

    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")):
        outside_org = client.get("/api/jira/tickets/PROJ-13", cookies={"user_session": "valid"})
    assert outside_org.status_code == 404

    from config.settings import settings
    mock_jira_setup.get_ticket_full_details.return_value = {
        "id": "10005",
        "key": "PROJ-14",
        "reporterAccountId": "another-reporter",
        "requestTypeId": str(settings.JIRA_EVAL_REQUEST_TYPE_ID),
        "watchers": [{"accountId": "jira-acc-1"}],
        "organizations": [{"name": "Allowed Org"}],
        "comments": [],
    }
    with patch("routes.jira._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")):
        other_reporters_eval = client.get("/api/jira/tickets/PROJ-14", cookies={"user_session": "valid"})
    assert other_reporters_eval.status_code == 404


def test_get_ticket_comments_and_local_activities(mock_jira_setup):
    # Comments
    mock_jira_setup.get_issue_comments = AsyncMock(return_value=[
        {"id": "c-1", "isInternal": False, "authorEmail": "u@mips.com"},
        {"id": "c-2", "isInternal": True, "authorEmail": "staff@mips.com"}
    ])
    with patch("routes.jira._resolve_account_info", return_value=("customer", "jira-acc-1")), patch("features.jira.services.ticket_query_service._resolve_account_info", return_value=("customer", "jira-acc-1")), patch("features.jira.services.comment_service._resolve_account_info", return_value=("customer", "jira-acc-1")):
        res_comms = client.get("/api/jira/tickets/PROJ-10/comments", cookies={"user_session": "valid"})
        assert res_comms.status_code == 200
        assert len(res_comms.json()["comments"]) == 1

    # Local activities
    with patch("routes.jira.activityLogger.get_by_ticket", return_value=[{"id": 1, "action": "COMMENT"}]):
        res_act = client.get("/api/jira/tickets/PROJ-10/local-activities", cookies={"user_session": "valid"})
        assert res_act.status_code == 200
        assert res_act.json()["count"] == 1


def test_create_ticket_validation_and_errors(mock_jira_setup):
    # Pydantic 422 when summary is missing
    res_bad = client.post(
        "/api/jira/tickets",
        json={"serviceDeskId": "10", "requestTypeId": "101", "requestFieldValues": {}},
        cookies={"user_session": "valid"}
    )
    assert res_bad.status_code == 422

    # Route 400 when description/priority are missing
    res_missing_desc = client.post(
        "/api/jira/tickets",
        json={"serviceDeskId": "10", "requestTypeId": "101", "requestFieldValues": {"summary": "Valid summary"}},
        cookies={"user_session": "valid"}
    )
    assert res_missing_desc.status_code == 400
    assert "description is required" in res_missing_desc.json()["details"]

    # Valid payload, priority as digit string
    mock_jira_setup.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "PROJ-50"})
    res_ok = client.post(
        "/api/jira/tickets",
        json={
            "serviceDeskId": "10",
            "requestTypeId": "101",
            "requestFieldValues": {
                "summary": "Valid Support Ticket",
                "description": "Valid Description",
                "priority": "1"
            }
        },
        cookies={"user_session": "valid"}
    )
    assert res_ok.status_code == 201
    assert res_ok.json()["issue_key"] == "PROJ-50"


def test_bulk_field_options_and_org_users(mock_jira_setup):
    # Bulk field options
    mock_jira_setup.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "priority",
                "validValues": [
                    {"value": "1", "label": "High", "children": [{"value": "11", "label": "Child High"}]}
                ]
            }
        ]
    })
    res_opts = client.get("/api/jira/requesttype/101/bulk-options", cookies={"user_session": "valid"})
    assert res_opts.status_code == 200
    assert "priority" in res_opts.json()["options"]

    # All organization users
    mock_jira_setup.get_service_desk_organizations = AsyncMock(return_value={"values": [{"id": "org-1", "name": "Org 1"}]})
    mock_jira_setup.get_organization_users = AsyncMock(return_value={"values": [{"accountId": "acc-1", "displayName": "User A"}]})
    res_users = client.get("/api/jira/all-organization-users", cookies={"user_session": "valid"})
    assert res_users.status_code == 200
    assert len(res_users.json()) == 1

    # Organization colleagues
    mock_jira_setup.get_user_organizations = AsyncMock(return_value={"values": [{"id": "org-1"}]})
    res_colleagues = client.get("/api/jira/user/acc-1/organization-colleagues", cookies={"user_session": "valid"})
    assert res_colleagues.status_code == 200

    # User organizations lookup
    res_lookup = client.get("/api/jira/user/acc-1/organizations/lookup", cookies={"user_session": "valid"})
    assert res_lookup.status_code == 200
    assert res_lookup.json()["accountId"] == "acc-1"

    # Service desk agents
    mock_jira_setup.get_assignable_users = AsyncMock(return_value=[
        {"accountId": "agent-1", "accountType": "atlassian", "displayName": "Agent A"}
    ])
    res_agents = client.get("/api/jira/service-desk-agents", cookies={"user_session": "valid"})
    assert res_agents.status_code == 200
    assert len(res_agents.json()) == 1


def test_attachment_proxy_and_transitions(mock_jira_setup):
    # Proxy attachment with forced octet-stream for .tar
    from routes.attachments import clear_ticket_access_cache
    from routes.jira import clear_ticket_attachments_cache
    clear_ticket_access_cache()
    clear_ticket_attachments_cache()
    mock_jira_setup.get_ticket_full_details = AsyncMock(return_value={
        "key": "PROJ-10",
        "labels": [],
        "reporterAccountId": "jira-acc-1",
        "attachments": [{"id": "att-100"}],
    })
    mock_jira_setup.get_attachment_content = AsyncMock(return_value=(b"tar content", "application/x-gzip"))
    with patch("routes.attachments.get_jira_client", return_value=mock_jira_setup), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "jira-acc-1")):
        res_att = client.get("/api/jira/attachments/att-100?filename=archive.tar&ticketKey=PROJ-10", cookies={"user_session": "valid"})
    assert res_att.status_code == 200
    assert res_att.headers["content-type"] == "application/octet-stream"
    assert "archive.tar" in res_att.headers["content-disposition"]

    # Transitions
    mock_jira_setup.get_ticket_by_key = AsyncMock(return_value={"key": "PROJ-10", "status": "Open"})
    mock_jira_setup.get_ticket_transitions = AsyncMock(return_value={
        "transitions": [{"id": "21", "name": "Resolve", "to": {"name": "Closed"}}]
    })
    mock_jira_setup.transition_issue = AsyncMock(return_value={"success": True})
    with patch("features.jira.services.ticket_update_service.trade_compliance_transition_block_reason", return_value=None):
        res_trans = client.post(
            "/api/jira/tickets/PROJ-10/transitions",
            json={"transition_id": "21"},
            cookies={"user_session": "valid"}
        )
        assert res_trans.status_code == 200


def test_saved_filters_crud(mock_jira_setup):
    mock_repo = MagicMock()
    mock_repo.get_saved_filters.return_value = [{"id": "f1", "name": "My Filter"}]
    mock_repo.create_saved_filter.return_value = {"id": "f1", "name": "My Filter"}
    mock_repo.update_saved_filter.return_value = {"id": "f1", "name": "Updated Filter"}
    mock_repo.delete_saved_filter.return_value = True

    with patch("features.jira.routes.get_saved_filters_repo", return_value=mock_repo):
        # GET
        res_get = client.get("/api/jira/saved-filters", cookies={"user_session": "valid"})
        assert res_get.status_code == 200
        assert len(res_get.json()["filters"]) == 1

        # POST
        res_post = client.post(
            "/api/jira/saved-filters",
            json={"name": "My Filter", "tab": "all", "filters": {"status": "Open"}},
            cookies={"user_session": "valid"}
        )
        assert res_post.status_code == 200

        # PUT
        res_put = client.put(
            "/api/jira/saved-filters/f1",
            json={"name": "Updated Filter"},
            cookies={"user_session": "valid"}
        )
        assert res_put.status_code == 200

        # DELETE
        res_del = client.delete("/api/jira/saved-filters/f1", cookies={"user_session": "valid"})
        assert res_del.status_code == 200


# ============================================================================
# Additional Comprehensive Tests for routes/jira.py
# ============================================================================

from routes.jira import (
    _resolve_eval_labels_matching_eccn_search,
    _normalize_adf_document,
    _try_parse_adf_from_string,
    _parse_comment_to_adf_with_meta,
    _populate_linked_issue_custom_fields,
)


@pytest.mark.asyncio
async def test_resolve_eval_product_labels_for_eccn_search():
    mock_jira = MagicMock()
    # Empty search term
    assert await _resolve_eval_labels_matching_eccn_search(mock_jira, "") == []

    # Error in fields_resp
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={"error": "failed"})
    assert await _resolve_eval_labels_matching_eccn_search(mock_jira, "5A002") == []

    # Success matching product ECCN
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "customfield_10354",
                "validValues": [{"label": "Product Alpha"}, {"label": "Product Beta"}]
            }
        ]
    })
    with patch("routes.jira._product_service.get_eccn_for_eval_product") as mock_eccn, \
         patch("routes.jira.EVAL_PRODUCT_CUSTOM_FIELD", "customfield_10354"):
        mock_eccn.side_effect = lambda lbl: {"eccn": "5A002.a.1"} if "Alpha" in lbl else {"eccn": "EAR99"}
        matches = await _resolve_eval_labels_matching_eccn_search(mock_jira, "5a002")
        assert matches == ["Product Alpha"]


def test_adf_parsers_and_validation():
    # _normalize_adf_document
    assert _normalize_adf_document("not-a-dict") == {"type": "doc", "version": 1, "content": []}
    assert _normalize_adf_document({"type": "paragraph"}) == {"type": "paragraph"}
    doc = _normalize_adf_document({"type": "doc"})
    assert doc["version"] == 1
    assert doc["content"] == []

    # _try_parse_adf_from_string
    assert _try_parse_adf_from_string("") is None
    assert _try_parse_adf_from_string("   ") is None
    assert _try_parse_adf_from_string("plain text") is None
    valid_adf_str = '{"type": "doc", "version": 1, "content": []}'
    assert _try_parse_adf_from_string(valid_adf_str) == {"type": "doc", "version": 1, "content": []}

    # _parse_comment_to_adf_with_meta
    adf_res, was_adf = _parse_comment_to_adf_with_meta(valid_adf_str)
    assert was_adf is True
    assert adf_res["type"] == "doc"

    plain_res, was_plain = _parse_comment_to_adf_with_meta("Hello there")
    assert was_plain is False
    assert plain_res["content"][0]["content"][0]["text"] == "Hello there"

    # Oversized payload error without uploads
    huge_comment = "a" * 150000
    with pytest.raises(Exception):
        _parse_comment_to_adf_with_meta(huge_comment, has_file_uploads=False)

    # Oversized payload with uploads falls back to empty doc
    empty_doc, was_adf2 = _parse_comment_to_adf_with_meta(huge_comment, has_file_uploads=True)
    assert was_adf2 is False
    assert empty_doc["content"] == []


@pytest.mark.asyncio
async def test_populate_custom_fields_from_parent():
    mock_jira = MagicMock()
    mock_jira.get_ticket_by_key = AsyncMock(return_value={
        "organizations": [{"name": "ParentOrg"}]
    })
    mock_jira.update_issue = AsyncMock(return_value={"success": True})

    with patch("features.jira.helpers.helper.CUSTOMER_LOGO_CUSTOM_FIELD", "customfield_logo"), \
         patch("features.jira.helpers.helper.SUPPORT_CASE_CUSTOM_FIELD", "customfield_case"):
        res = await _populate_linked_issue_custom_fields(mock_jira, "PROJ-1", "PROJ-2")
        assert res["success"] is True
        mock_jira.update_issue.assert_called_once_with(
            "PROJ-2",
            {"customfield_logo": "ParentOrg", "customfield_case": "PROJ-1"}
        )


def test_link_existing_issues_validation_and_success(mock_jira_setup):
    mock_client = mock_jira_setup
    mock_client.get_all_projects = AsyncMock(return_value={
        "success": True,
        "data": [{"key": "PROJ"}, {"key": "OTHER"}]
    })
    mock_client.get_ticket_by_key = AsyncMock(return_value={"organizations": ["Org1"]})
    mock_client.link_issues = AsyncMock(return_value={"success": True})
    mock_client.update_issue = AsyncMock(return_value={"success": True})

    with patch("routes.jira.get_jira_client", return_value=mock_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_client), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True):

        # Empty issueKeys -> 400
        res_empty = client.post(
            "/api/jira/tickets/PROJ-1/link-existing",
            json={"issueKeys": []},
            cookies={"user_session": "valid"}
        )
        assert res_empty.status_code == 400

        # Disallowed project key
        res_disallowed = client.post(
            "/api/jira/tickets/PROJ-1/link-existing",
            json={"issueKeys": ["INVALID-99"]},
            cookies={"user_session": "valid"}
        )
        assert res_disallowed.status_code == 200
        assert len(res_disallowed.json()["errors"]) == 1

        # Success linking
        res_success = client.post(
            "/api/jira/tickets/PROJ-1/link-existing",
            json={"issueKeys": ["OTHER-100"]},
            cookies={"user_session": "valid"}
        )
        assert res_success.status_code == 200
        assert "OTHER-100" in res_success.json()["linked"]


def test_tickets_search_site_id_filter_and_gtc_user(mock_jira_setup):
    mock_client = mock_jira_setup
    mock_client.search_tickets = AsyncMock(return_value={
        "tickets": [
            {
                "issueKey": "PROJ-1",
                "summary": "Ticket 1",
                "status": "Open",
                "evalLicenseProduct": "Alpha"
            }
        ],
        "total": 1
    })

    with patch("routes.jira.get_jira_client", return_value=mock_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_client), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True), \
         patch("routes.jira._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1", "SITE-2"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1", "SITE-2"]), \
         patch("routes.jira._is_gtc_user", return_value=True), patch("features.jira.services.ticket_query_service._is_gtc_user", return_value=True), \
         patch("routes.jira._resolve_eval_labels_matching_eccn_search", new_callable=AsyncMock, return_value=["Alpha"]), patch("features.jira.services.ticket_query_service._resolve_eval_labels_matching_eccn_search", new_callable=AsyncMock, return_value=["Alpha"]):

        # Search with My Site Id Requests
        res = client.post(
            "/api/jira/tickets/search",
            json={"filter": "My Site Id Requests", "siteId": "SITE-1", "search": "test"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        data = res.json()
        assert len(data["tickets"]) == 1


def test_tickets_count_site_id_filter_and_error(mock_jira_setup):
    mock_client = mock_jira_setup
    mock_client.search_tickets = AsyncMock(return_value={"total": 5})

    with patch("routes.jira.get_jira_client", return_value=mock_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_client), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True), \
         patch("routes.jira._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1"]), patch("features.jira.services.ticket_query_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["SITE-1"]):

        res = client.post(
            "/api/jira/tickets/search/count",
            json={"filter": "My Site Id Requests", "siteId": "all"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        assert res.json()["total"] == 5

        # Error branch
        mock_client.search_tickets.return_value = {"error": "Count JQL error", "status_code": 400}
        res_err = client.post(
            "/api/jira/tickets/search/count",
            json={"filter": "all"},
            cookies={"user_session": "valid"}
        )
        assert res_err.status_code == 400


def test_get_generic_field_options_dispatches(mock_jira_setup):
    mock_client = mock_jira_setup
    mock_client.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "customfield_99999",
                "validValues": [{"id": "1", "value": "Option 1", "label": "Option 1"}]
            }
        ]
    })

    with patch("routes.jira.get_jira_client", return_value=mock_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_client), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True):

        # 1. support-request-type dispatch
        res1 = client.get("/api/jira/requesttype/10/field/support-request-type/options", cookies={"user_session": "valid"})
        assert res1.status_code == 200

        # 2. priority dispatch
        res2 = client.get("/api/jira/requesttype/10/field/priority/options", cookies={"user_session": "valid"})
        assert res2.status_code == 200

        # 3. generic field found
        res3 = client.get("/api/jira/requesttype/10/field/customfield_99999/options", cookies={"user_session": "valid"})
        assert res3.status_code == 200
        assert len(res3.json()) == 1

        # 4. generic field not found
        res4 = client.get("/api/jira/requesttype/10/field/customfield_missing/options", cookies={"user_session": "valid"})
        assert res4.status_code == 200
        assert res4.json() == []


def test_get_generic_field_options_list_and_error_responses(mock_jira_setup):
    endpoint = "/api/jira/requesttype/10/field/customfield_777/options"

    mock_jira_setup.get_service_desk_request_type_fields = AsyncMock(return_value=[
        {"fieldId": "customfield_777", "validValues": [
            {"id": 7, "name": "Seven"},
            "ignored",
        ]},
    ])
    listed = client.get(endpoint, cookies={"user_session": "valid"})
    assert listed.status_code == 200
    assert listed.json() == [{"value": "7", "label": "Seven", "id": "7"}]

    mock_jira_setup.get_service_desk_request_type_fields = AsyncMock(return_value={
        "error": "Jira fields unavailable",
    })
    failed_response = client.get(endpoint, cookies={"user_session": "valid"})
    assert failed_response.status_code == 500

    mock_jira_setup.get_service_desk_request_type_fields = AsyncMock(
        side_effect=RuntimeError("Jira request failed")
    )
    failed_request = client.get(endpoint, cookies={"user_session": "valid"})
    assert failed_request.status_code == 500

    with patch("routes.jira.get_jira_client", return_value=None), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=None):
        unavailable = client.get(endpoint, cookies={"user_session": "valid"})
    assert unavailable.status_code == 500


def test_user_organization_colleagues_and_lookup(mock_jira_setup):
    mock_client = mock_jira_setup
    mock_client.get_user_account_type = AsyncMock(return_value={"accountId": "acc-101"})
    mock_client.get_user_organizations = AsyncMock(return_value={
        "values": [{"id": "org-1", "name": "Org 1"}]
    })
    mock_client.get_organization_users = AsyncMock(return_value={
        "values": [
            {"accountId": "acc-101", "displayName": "User A", "emailAddress": "a@org.com"},
            {"accountId": "acc-102", "displayName": "User B", "emailAddress": "b@org.com"},
        ]
    })

    with patch("routes.jira.get_jira_client", return_value=mock_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_client), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True):

        # Colleagues
        res_colleagues = client.get(
            "/api/jira/user/user@org.com/organization-colleagues",
            cookies={"user_session": "valid"}
        )
        assert res_colleagues.status_code == 200
        colleagues = res_colleagues.json()
        assert len(colleagues) == 2
        assert colleagues[0]["value"] == "acc-101"

        # Lookup
        res_lookup = client.get(
            "/api/jira/user/acc-101/organizations/lookup",
            cookies={"user_session": "valid"}
        )
        assert res_lookup.status_code == 200
        assert len(res_lookup.json()["organizationIds"]) == 1


def test_transition_ticket_status_validation_and_success(mock_jira_setup):
    mock_client = mock_jira_setup
    mock_client.get_ticket_by_key = AsyncMock(return_value={"status": "Open"})
    mock_client.get_ticket_transitions = AsyncMock(return_value={
        "transitions": [{"id": "21", "name": "In Progress", "to": {"name": "In Progress"}}]
    })
    mock_client.transition_issue = AsyncMock(return_value={"success": True})

    with patch("routes.jira.get_jira_client", return_value=mock_client), patch("features.jira.routes.get_jira_client", return_value=mock_client), patch("features.jira.services.ticket_query_service.get_jira_client", return_value=mock_client), \
         patch("routes.jira.is_jira_enabled", return_value=True), patch("features.jira.routes.is_jira_enabled", return_value=True), patch("features.jira.services.ticket_query_service.is_jira_enabled", return_value=True), patch("features.jira.services.comment_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_update_service.activity_logger.log", new_callable=AsyncMock), patch("features.jira.services.comment_service.activity_logger.log", new_callable=AsyncMock):

        # Wrong project prefix -> 404
        res_wrong = client.post(
            "/api/jira/tickets/WRONG-1/transitions",
            json={"transition_id": "21"},
            cookies={"user_session": "valid"}
        )
        assert res_wrong.status_code == 404

        # Transition ID not found -> 400
        res_not_found = client.post(
            "/api/jira/tickets/PROJ-1/transitions",
            json={"transition_id": "999"},
            cookies={"user_session": "valid"}
        )
        assert res_not_found.status_code == 400

        # Success transition
        res_ok = client.post(
            "/api/jira/tickets/PROJ-1/transitions",
            json={"transition_id": "21"},
            cookies={"user_session": "valid"}
        )
        assert res_ok.status_code == 200
        assert res_ok.json()["success"] is True


# ============================================================================
# Additional Comprehensive Helper & Branch Tests for routes/jira.py
# ============================================================================

def test_strip_embedded_preview_media_branches():
    from routes.jira import _strip_embedded_preview_media

    # Non-dict returns as-is
    assert _strip_embedded_preview_media("not a dict") == "not a dict"

    # ADF with external, blob, data, and placeholder images
    sample_adf = {
        "type": "doc",
        "version": 1,
        "content": [
            "raw-non-dict-node",
            {
                "type": "mediaSingle",
                "content": [{"type": "media", "attrs": {"type": "external", "url": "https://external.com/img.png"}}]
            },
            {
                "type": "mediaSingle",
                "content": [{"type": "media", "attrs": {"url": "data:image/png;base64,AAAA"}}]
            },
            {
                "type": "mediaSingle",
                "content": [{"type": "media", "attrs": {"url": "blob:http://localhost/1234"}}]
            },
            {
                "type": "mediaSingle",
                "content": [{"type": "media", "attrs": {"id": "placeholder_image.png"}}]
            },
            {
                "type": "media",
                "attrs": {"type": "external"}
            },
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Valid text"},
                    "non-dict-para-content"
                ]
            }
        ]
    }

    # is_create=False drops placeholder_image.png
    cleaned_comment = _strip_embedded_preview_media(dict(sample_adf), is_create=False)
    assert len(cleaned_comment["content"]) >= 1

    # is_create=True preserves placeholder_image.png
    cleaned_create = _strip_embedded_preview_media(dict(sample_adf), is_create=True)
    assert any(
        isinstance(node, dict) and node.get("type") == "mediaSingle" and
        any(c.get("attrs", {}).get("id") == "placeholder_image.png" for c in node.get("content", []))
        for node in cleaned_create["content"]
    )


@pytest.mark.asyncio
async def test_prepare_comment_adf_for_jira_and_clean_unresolved_media():
    from routes.jira import _prepare_comment_adf_for_jira

    mock_client = MagicMock()
    mock_client.get_media_id_from_attachment = AsyncMock(return_value="11111111-2222-3333-4444-555555555555")

    complex_adf = {
        "type": "doc",
        "version": 1,
        "content": [
            "non-dict-child",
            {
                "type": "paragraph",
                "marks": [
                    "non-dict-mark",
                    {"type": "textColor", "attrs": {"color": "black"}},
                    {"type": "textColor", "attrs": {"color": "#123"}},
                    {"type": "textColor", "attrs": {"color": "#123456"}},
                    {"type": "textColor", "attrs": {"color": "invalid_color"}},
                    {"type": "textColor", "attrs": {"color": 12345}},
                    {"type": "textColor"},
                    {"type": "strong"}
                ],
                "content": [
                    {"type": "text", "text": "Hello world"},
                    {"type": "text", "text": ""},  # empty text node
                ]
            },
            {
                "type": "mediaSingle",
                "content": []  # empty mediaSingle
            },
            {
                "type": "mediaSingle",
                "content": [{"type": "media", "attrs": {"id": "unresolved-media-id"}}]
            },
            {
                "type": "mediaGroup",
                "content": [
                    {"type": "media", "attrs": {"id": "11111111-2222-3333-4444-555555555555"}},
                    {"type": "media", "attrs": {"id": "unresolved-in-group"}}
                ]
            },
            {
                "type": "media",
                "attrs": {"id": "loose-unresolved"}
            }
        ]
    }

    # Test is_create=False (drops unresolved)
    res_comment = await _prepare_comment_adf_for_jira(
        complex_adf,
        is_create=False,
        jira_client=mock_client
    )
    assert res_comment["type"] == "doc"

    # Test is_create=True (keeps placeholders)
    res_create = await _prepare_comment_adf_for_jira(
        complex_adf,
        is_create=True,
        jira_client=mock_client
    )
    assert res_create["type"] == "doc"


@pytest.mark.asyncio
async def test_parse_update_comment_request_variations():
    import json
    from fastapi import HTTPException
    from routes.jira import _parse_update_comment_request

    # 1. Invalid JSON body
    mock_req_bad = MagicMock()
    mock_req_bad.headers = {"content-type": "application/json"}
    mock_req_bad.json = AsyncMock(side_effect=ValueError("bad json"))
    with pytest.raises(HTTPException):
        await _parse_update_comment_request(mock_req_bad)

    # 2. JSON body with various kept and deleted attachment formats
    mock_req_json = MagicMock()
    mock_req_json.headers = {"content-type": "application/json"}
    mock_req_json.json = AsyncMock(return_value={
        "comment": "Updated text",
        "keptAttachmentIds": json.dumps(["att-1", "att-2"]),
        "deletedAttachmentIds": json.dumps(["att-3"])
    })
    c, f, k, d = await _parse_update_comment_request(mock_req_json)
    assert c == "Updated text"
    assert k == ["att-1", "att-2"]
    assert d == ["att-3"]

    # 3. JSON body with string scalar deletedAttachmentIds
    mock_req_json2 = MagicMock()
    mock_req_json2.headers = {"content-type": "application/json"}
    mock_req_json2.json = AsyncMock(return_value={
        "comment": "Scalar delete",
        "keptAttachmentIds": ["att-5"],
        "deleted_attachment_ids": json.dumps("att-single")
    })
    c2, f2, k2, d2 = await _parse_update_comment_request(mock_req_json2)
    assert k2 == ["att-5"]
    assert d2 == ["att-single"]

    # 4. Multipart form data
    upload_item = MagicMock()
    upload_item.filename = "test.txt"
    upload_item.file = MagicMock()

    mock_form = {
        "comment": "Multipart comment",
        "keptAttachmentIds": json.dumps(["att-10"]),
        "deleted_attachment_ids": json.dumps(["att-20"]),
    }
    mock_req_multipart = MagicMock()
    mock_req_multipart.headers = {"content-type": "multipart/form-data; boundary=xyz"}
    mock_req_multipart.form = AsyncMock(return_value=MagicMock(
        get=lambda k, default=None: mock_form.get(k, default),
        getlist=lambda k: [upload_item] if k == "files" else []
    ))
    c3, f3, k3, d3 = await _parse_update_comment_request(mock_req_multipart)
    assert c3 == "Multipart comment"
    assert k3 == ["att-10"]
    assert d3 == ["att-20"]
    assert len(f3) == 1


@pytest.mark.asyncio
async def test_merge_existing_media_attrs_branches():
    from routes.jira import _merge_existing_media_attrs

    mock_client = MagicMock()
    mock_client.get_media_id_from_attachment = AsyncMock(return_value="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")

    new_adf = {
        "type": "doc",
        "version": 1,
        "content": [
            "non-dict",
            {
                "type": "media",
                "attrs": {"id": "100"}
            }
        ]
    }
    existing_adf = {
        "type": "doc",
        "version": 1,
        "content": [
            {
                "type": "media",
                "attrs": {
                    "id": "100",
                    "type": "file",
                    "collection": "jira-issue-1",
                    "width": 400,
                    "height": 300,
                    "alt": "Preview"
                }
            }
        ]
    }

    await _merge_existing_media_attrs(new_adf, existing_adf, mock_client, attachment_map={"100": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"})
    media_node = new_adf["content"][1]
    assert media_node["attrs"]["collection"] == "jira-issue-1"
    assert media_node["attrs"]["width"] == 400


@pytest.mark.asyncio
async def test_provision_readonly_agent_for_email_list_branches():
    from routes.jira import _provision_readonly_agent_for_email_list

    # 1. Empty emails
    await _provision_readonly_agent_for_email_list([])

    # 2. No external_graph_client
    with patch("features.jira.helpers.helper.external_graph_client", None):
        await _provision_readonly_agent_for_email_list(["test@mips.com"])

    # 3. Readonly group id empty
    mock_graph = MagicMock()
    with patch("features.jira.helpers.helper.external_graph_client", mock_graph), \
         patch("features.jira.helpers.helper.settings.READONLY_AGENT_GROUP_ID", ""):
        await _provision_readonly_agent_for_email_list(["test@mips.com"])

    # 4. Disallowed domain
    with patch("features.jira.helpers.helper.external_graph_client", mock_graph), \
         patch("features.jira.helpers.helper.settings.READONLY_AGENT_GROUP_ID", "grp-ro-123"):
        await _provision_readonly_agent_for_email_list(["test@unauthorized-domain.com"])

    # 5. Existing agent in Jira
    mock_jira = MagicMock()
    mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": "agent"})
    with patch("features.jira.helpers.helper.external_graph_client", mock_graph), \
         patch("features.jira.helpers.helper.settings.READONLY_AGENT_GROUP_ID", "grp-ro-123"):
        await _provision_readonly_agent_for_email_list(["existing@mips.com"], jira_client=mock_jira)

    # 6. User invited and added to group
    mock_jira_none = MagicMock()
    mock_jira_none.get_user_account_type = AsyncMock(return_value={"accountType": "other"})
    mock_graph.search_user = AsyncMock(return_value=None)
    mock_graph.invite_user = AsyncMock(return_value={"id": "entra-u-1"})
    mock_graph.check_user_in_group = AsyncMock(return_value=False)
    mock_graph.add_user_to_group = AsyncMock(return_value=True)

    with patch("features.jira.helpers.helper.external_graph_client", mock_graph), \
         patch("features.jira.helpers.helper.settings.READONLY_AGENT_GROUP_ID", "grp-ro-123"), \
         patch("asyncio.sleep", new_callable=AsyncMock):
        await _provision_readonly_agent_for_email_list(["new@mips.com"], jira_client=mock_jira_none)
        assert mock_graph.add_user_to_group.called


@pytest.mark.asyncio
async def test_get_generic_field_options_endpoint_dispatch(mock_jira_setup):
    # Test dispatching known field types
    with patch("features.jira.services.support_request_service.fetch_support_request_type_options", new_callable=AsyncMock, return_value={"options": ["Support"]}), \
         patch("routes.jira.get_product_hierarchy_options", new_callable=AsyncMock, return_value={"options": ["Hierarchy"]}), \
         patch("routes.jira.get_priority_options", new_callable=AsyncMock, return_value={"options": ["High"]}), \
         patch("routes.jira.get_internal_priority_options", new_callable=AsyncMock, return_value={"options": ["P1"]}):

        res1 = client.get("/api/jira/requesttype/10/field/support-request-type/options", cookies={"user_session": "valid"})
        assert res1.status_code == 200

        res2 = client.get("/api/jira/requesttype/10/field/product-hierarchy/options", cookies={"user_session": "valid"})
        assert res2.status_code == 200

        res3 = client.get("/api/jira/requesttype/10/field/priority/options", cookies={"user_session": "valid"})
        assert res3.status_code == 200

        res4 = client.get("/api/jira/requesttype/10/field/internal-priority/options", cookies={"user_session": "valid"})
        assert res4.status_code == 200

    # Test generic fallback customfield resolution
    mock_jira_setup.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "customfield_9999",
                "name": "Custom Dropdown",
                "validValues": [{"value": "Opt A", "label": "Option A"}]
            }
        ]
    })
    res_custom = client.get("/api/jira/requesttype/10/field/customfield_9999/options", cookies={"user_session": "valid"})
    assert res_custom.status_code == 200
    assert len(res_custom.json()) == 1


# ============================================================================
# Additional Comprehensive Unit Tests for routes/jira.py helpers & branch arcs
# ============================================================================

def test_resolve_attachment_filename_branches():
    from routes.jira import _resolve_attachment_filename

    assert _resolve_attachment_filename("", {}) == ""
    assert _resolve_attachment_filename("   ", {}) == ""

    # Human readable filename found in map
    uuid_map = {"report.pdf": "11111111-2222-3333-4444-555555555555", "100": "11111111-2222-3333-4444-555555555555"}
    assert _resolve_attachment_filename("100", uuid_map) == "report.pdf"

    # From existing ADF media attrs
    existing_adf = {
        "type": "doc",
        "content": [
            {"type": "media", "attrs": {"id": "200", "alt": "diagram.png"}}
        ]
    }
    assert _resolve_attachment_filename("200", {}, existing_adf=existing_adf) == "diagram.png"

    # Fallback to att_str
    assert _resolve_attachment_filename("999", {}, existing_adf=None) == "999"


def test_normalize_and_try_parse_adf_branches():
    import json
    from routes.jira import _normalize_adf_document, _try_parse_adf_from_string, _parse_comment_to_adf_with_meta, JIRA_ADF_MAX_CHARS
    from fastapi import HTTPException

    # _normalize_adf_document
    assert _normalize_adf_document("not-a-dict") == {"type": "doc", "version": 1, "content": []}
    assert _normalize_adf_document({"type": "paragraph"}) == {"type": "paragraph"}
    doc_no_version = {"type": "doc", "content": None}
    norm = _normalize_adf_document(doc_no_version)
    assert norm["version"] == 1
    assert norm["content"] == []

    # _try_parse_adf_from_string
    assert _try_parse_adf_from_string(None) is None
    assert _try_parse_adf_from_string("   ") is None
    assert _try_parse_adf_from_string("not valid json") is None
    assert _try_parse_adf_from_string('{"type": "paragraph"}') is None

    # Valid doc string
    valid_doc_str = json.dumps({"type": "doc", "content": []})
    assert _try_parse_adf_from_string(valid_doc_str) is not None

    # Nested stringified doc
    nested_doc_str = json.dumps(valid_doc_str)
    assert _try_parse_adf_from_string(nested_doc_str) is not None

    # _parse_comment_to_adf_with_meta oversized comments
    huge_comment = "A" * (JIRA_ADF_MAX_CHARS + 10)
    # with file uploads -> minimal empty doc
    empty_res, is_adf_false = _parse_comment_to_adf_with_meta(huge_comment, has_file_uploads=True)
    assert empty_res["type"] == "doc"
    assert is_adf_false is False

    # without file uploads -> raises 413
    with pytest.raises(HTTPException) as ei_413:
        _parse_comment_to_adf_with_meta(huge_comment, has_file_uploads=False)
    assert ei_413.value.status_code == 413


@pytest.mark.asyncio
async def test_is_jira_comment_author_branches():
    from routes.jira import _is_jira_comment_author

    # 1. Starling author matches displayName
    with patch("features.jira.helpers.helper.extract_starling_comment_author_name", return_value="Alice Smith"):
        assert await _is_jira_comment_author({}, {"displayName": "Alice Smith"}, None) is True

    # 2. Email matches author email
    with patch("features.jira.helpers.helper.extract_starling_comment_author_name", return_value=None):
        comment_email = {"author": {"emailAddress": "alice@mips.com", "displayName": "Other"}}
        assert await _is_jira_comment_author(comment_email, {"email": "alice@mips.com"}, None) is True

    # 3. Name matches author displayName
    with patch("features.jira.helpers.helper.extract_starling_comment_author_name", return_value=None):
        comment_name = {"author": {"displayName": "Alice Smith"}}
        assert await _is_jira_comment_author(comment_name, {"displayName": "Alice Smith"}, None) is True

    # 4. AccountId matches author accountId
    with patch("features.jira.helpers.helper.extract_starling_comment_author_name", return_value=None):
        comment_acc = {"author": {"accountId": "acc-1234"}}
        assert await _is_jira_comment_author(comment_acc, {"accountId": "acc-1234"}, None) is True

    # 5. None match -> False
    with patch("features.jira.helpers.helper.extract_starling_comment_author_name", return_value=None):
        comment_none = {"author": {"emailAddress": "bob@mips.com"}}
        assert await _is_jira_comment_author(comment_none, {"email": "alice@mips.com"}, None) is False


def test_append_unreferenced_attachment_media_group_branches():
    from routes.jira import _append_unreferenced_attachment_media_group

    assert _append_unreferenced_attachment_media_group({}, {}) == {}
    assert _append_unreferenced_attachment_media_group({"content": []}, {}) == {"content": []}

    adf_body = {
        "type": "doc",
        "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": "Comment"}]}
        ]
    }
    uuid_map = {
        "bad-uuid": "not-a-uuid",
        "inline_img_1": "11111111-1111-1111-1111-111111111111",  # inline name skipped
        "doc1.pdf": "22222222-2222-2222-2222-222222222222",
        "dup.pdf": "22222222-2222-2222-2222-222222222222",  # duplicate uuid skipped
    }
    appended = _append_unreferenced_attachment_media_group(dict(adf_body), uuid_map)
    assert len(appended["content"]) == 2
    assert appended["content"][1]["type"] == "mediaGroup"


@pytest.mark.asyncio
async def test_resolve_legacy_comment_emails_branches():
    import asyncio
    from routes.jira import _resolve_legacy_comment_emails

    # 1. No comments without authorEmail -> returns immediately
    comments_with_email = [{"authorEmail": "user@mips.com"}]
    await _resolve_legacy_comment_emails("PROJ-1", comments_with_email, [], [], None)

    # 2. Timeout error handled gracefully
    comments_missing = [{"body": "Hello", "author": {"displayName": "Alice"}}]
    mock_reg = MagicMock()
    mock_reg.get_entra_by_email = AsyncMock(side_effect=asyncio.TimeoutError())
    with patch("features.jira.helpers.helper.get_user_directory_registry", return_value=mock_reg), \
         patch("asyncio.wait_for", side_effect=asyncio.TimeoutError()):
        await _resolve_legacy_comment_emails("PROJ-1", comments_missing, [], ["org-1"], None)
        assert len(comments_missing) == 1
