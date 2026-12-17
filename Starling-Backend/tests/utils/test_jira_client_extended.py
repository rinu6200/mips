import pytest
from unittest.mock import MagicMock, AsyncMock, patch
from utils.jira_client import JiraClient
from config.settings import settings


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(settings, "JIRA_BASE_URL", "https://test.atlassian.net")
    monkeypatch.setattr(settings, "JIRA_API_TOKEN", "test-token")
    monkeypatch.setattr(settings, "JIRA_EMAIL", "test-user@mips.com")
    monkeypatch.setattr(settings, "JIRA_PROJECT_KEY", "PROJ")
    monkeypatch.setattr(settings, "JIRA_SERVICE_DESK_ID", "10")
    monkeypatch.setattr(settings, "JIRA_ORGANIZATIONS_CUSTOM_FIELD", "customfield_10001")
    monkeypatch.setattr(settings, "JIRA_REQUEST_PARTICIPANTS_CUSTOM_FIELD", "customfield_10006")
    inst = JiraClient()
    inst._make_request = AsyncMock()
    return inst


# ============================================================================
# Metadata & Options
# ============================================================================

@pytest.mark.asyncio
async def test_get_all_projects(client):
    client._make_request.return_value = {
        "values": [{"id": "1", "key": "PROJ", "projectTypeKey": "software"}]
    }
    res = await client.get_all_projects()
    assert res["success"] is True
    assert len(res["data"]) == 1


@pytest.mark.asyncio
async def test_get_project_issue_types(client):
    client._make_request.return_value = {
        "values": [{"id": "10", "name": "Bug"}]
    }
    res = await client.get_project_issue_types("PROJ")
    assert res["success"] is True
    assert len(res["data"]) == 1


@pytest.mark.asyncio
async def test_get_priorities(client):
    client._make_request.return_value = {
        "projects": [
            {
                "issuetypes": [
                    {
                        "fields": {
                            "priority": {
                                "allowedValues": [{"id": "1", "name": "High"}]
                            }
                        }
                    }
                ]
            }
        ]
    }
    res = await client.get_priorities("PROJ")
    assert res["success"] is True
    assert len(res["data"]) == 1


@pytest.mark.asyncio
async def test_get_priorities_scoped_by_issue_type(client):
    # Bug issue type has priority field
    client._make_request.return_value = {
        "fields": [
            {"fieldId": "summary", "key": "summary"},
            {
                "fieldId": "priority",
                "key": "priority",
                "allowedValues": [{"id": "1", "name": "High"}, {"id": "2", "name": "Medium"}],
            },
        ]
    }
    res_bug = await client.get_priorities("10400", issue_type_id="20001")
    assert res_bug["success"] is True
    assert [p["id"] for p in res_bug["data"]] == ["1", "2"]
    client._make_request.assert_awaited_with(
        "GET",
        "/rest/api/3/issue/createmeta/10400/issuetypes/20001",
        params={"startAt": 0, "maxResults": 200},
    )

    # Story/Epic issue type has priority field removed
    client._make_request.return_value = {
        "fields": [
            {"fieldId": "summary", "key": "summary"},
            {"fieldId": "description", "key": "description"},
        ]
    }
    res_story = await client.get_priorities("10400", issue_type_id="20002")
    assert res_story["success"] is True
    assert res_story["data"] == []

    # Paginated createmeta response where priority appears on page 2 + URL-encoded path segments
    client._make_request.reset_mock()
    client._make_request.side_effect = [
        {"fields": [{"fieldId": "summary", "key": "summary"}], "startAt": 0, "total": 2, "isLast": False},
        {
            "fields": [
                {"fieldId": "priority", "key": "priority", "allowedValues": [{"id": "3", "name": "Low"}]}
            ],
            "startAt": 1,
            "total": 2,
            "isLast": True,
        },
    ]
    res_paged = await client.get_priorities("PROJ/1", issue_type_id="IT/2")
    assert res_paged["success"] is True
    assert [p["id"] for p in res_paged["data"]] == ["3"]
    assert client._make_request.await_count == 2
    first_call_args, first_call_kwargs = client._make_request.await_args_list[0]
    assert first_call_args == ("GET", "/rest/api/3/issue/createmeta/PROJ%2F1/issuetypes/IT%2F2")
    assert first_call_kwargs["params"] == {"startAt": 0, "maxResults": 200}


@pytest.mark.asyncio
async def test_get_custom_field_options_returns_empty_without_global_fallback_when_absent_from_createmeta(client):
    client._make_request.return_value = {
        "fields": [
            {"fieldId": "summary", "key": "summary"},
            {"fieldId": "description", "key": "description"},
        ]
    }
    res = await client.get_custom_field_options("customfield_10354", project_id="10400", issue_type_id="20002")
    assert res == {"success": True, "options": []}
    # Must not fall through to /field/{id}/option or /context
    assert client._make_request.await_count == 1
    called_url = client._make_request.await_args_list[0][0][1]
    assert called_url == "/rest/api/3/issue/createmeta/10400/issuetypes/20002"

    # When Jira returns 'values' instead of 'fields', options are still parsed from createmeta
    client._make_request.reset_mock()
    client._make_request.return_value = {
        "values": [
            {
                "fieldId": "customfield_10354",
                "key": "customfield_10354",
                "allowedValues": [{"value": "Regression Testing"}],
            }
        ]
    }
    res_values = await client.get_custom_field_options("customfield_10354", project_id="10400", issue_type_id="20001")
    assert res_values == {
        "success": True,
        "options": [{"value": "Regression Testing", "label": "Regression Testing"}],
    }
    assert client._make_request.await_count == 1

    # When createmeta fails for a scoped (project_id, issue_type_id) lookup, never fall back to global endpoints
    client._make_request.reset_mock()
    client._make_request.return_value = {"error": "404 Not Found"}
    res_err = await client.get_custom_field_options("customfield_10354", project_id="10400", issue_type_id="20002")
    assert res_err["success"] is False
    assert client._make_request.await_count == 1


@pytest.mark.asyncio
async def test_get_service_desk_request_types(client):
    client._make_request.return_value = {
        "values": [{"id": "101", "name": "Service Request"}]
    }
    res = await client.get_service_desk_request_types("10")
    assert res["success"] is True
    assert len(res["data"]) == 1


@pytest.mark.asyncio
async def test_get_custom_field_options(client):
    client._make_request.return_value = {
        "values": [{"id": "opt-1", "value": "Option 1"}]
    }
    res = await client.get_custom_field_options("customfield_10001")
    assert res["success"] is True
    assert len(res["options"]) == 1


@pytest.mark.asyncio
async def test_get_requests_normalizes_service_desk_fields_and_errors(client):
    client._make_request.return_value = {
        "values": [
            {
                "issueId": "1",
                "issueKey": "PROJ-1",
                "requestFieldValues": [
                    {"fieldId": "summary", "value": "Field summary"},
                    {"fieldId": "priority", "label": "High"},
                ],
                "currentStatus": {"status": "Open"},
                "createdDate": {"iso8601": "2025-01-02T03:04:05Z"},
                "assignee": {"displayName": "Agent"},
            },
            {
                "issueId": "2",
                "issueKey": "PROJ-2",
                "requestFieldValues": [{"label": "Summary", "value": "Labeled summary"}],
                "summary": "Fallback summary",
                "currentStatus": {},
                "createdDate": {},
            },
            {
                "issueId": "3",
                "issueKey": "PROJ-3",
                "requestFieldValues": [],
                "summary": "Fallback summary",
            },
        ],
        "isLastPage": False,
        "start": 10,
        "limit": 3,
        "size": 20,
    }

    result = await client.get_requests("10", start=10, limit=3)

    assert result["isLastPage"] is False
    assert result["total"] == 20
    assert result["tickets"][0]["summary"] == "Field summary"
    assert result["tickets"][0]["priority"] == "High"
    assert result["tickets"][0]["assignee"] == "Agent"
    assert result["tickets"][1]["summary"] == "Labeled summary"
    assert result["tickets"][1]["status"] == "Unknown"
    assert result["tickets"][1]["priority"] == "Medium"
    assert result["tickets"][2]["summary"] == "Fallback summary"
    assert result["tickets"][2]["assignee"] == "Unassigned"
    assert result["tickets"][2]["projectName"] == "Support"

    client._make_request.return_value = {"error": "Jira unavailable", "status_code": 503}
    error_result = await client.get_requests("10")
    assert error_result["error"] == "Jira unavailable"
    assert error_result["status_code"] == 503

    client._make_request.side_effect = RuntimeError("transport failed")
    exception_result = await client.get_requests("10", start=4, limit=6)
    assert exception_result == {
        "tickets": [],
        "isLastPage": True,
        "start": 4,
        "limit": 6,
        "error": "transport failed",
    }


@pytest.mark.asyncio
async def test_make_request_auth_status_and_response_handling(client):
    import httpx
    from fastapi import HTTPException

    async_client = MagicMock()
    async_client.__aenter__ = AsyncMock(return_value=async_client)
    async_client.__aexit__ = AsyncMock(return_value=None)
    client.fallback_url = "https://fallback.atlassian.net"

    response = MagicMock()
    response.status_code = 200
    response.content = b'{"ok": true}'
    response.headers = {}
    response.json.return_value = {"ok": True}
    client._execute_with_retry = AsyncMock(return_value=response)
    make_request = JiraClient._make_request

    with patch("utils.jira_client.httpx.AsyncClient", return_value=async_client):
        result = await make_request(client, "POST", "/api", json_data={"x": 1})
        assert result == {"ok": True}
        request = client._execute_with_retry.await_args.kwargs
        assert request["url"] == "https://fallback.atlassian.net/api"
        assert request["headers"]["Authorization"].startswith("Basic ")
        assert request["headers"]["Content-Type"] == "application/json"

        response.status_code = 200
        response.content = b"not json"
        response.text = "plain response"
        response.json.side_effect = ValueError("invalid JSON")
        assert await make_request(client, "GET", "/api", force_basic=False) == {
            "text_response": "plain response"
        }
        assert client._execute_with_retry.await_args.kwargs["headers"]["Authorization"] == "Bearer test-token"

        response.status_code = 403
        response.text = "forbidden"
        assert (await make_request(client, "GET", "/api"))["type"] == "PERMISSION"

        response.status_code = 204
        response.content = b""
        assert await make_request(client, "GET", "/api") == {}

        response.status_code = 429
        response.content = b"rate limited"
        with pytest.raises(HTTPException) as exc_info:
            await make_request(client, "GET", "/api")
        assert exc_info.value.status_code == 429

        client._execute_with_retry.side_effect = httpx.ConnectError("offline")
        connection_error = await make_request(client, "GET", "/api")
        assert connection_error["type"] == "CONNECTION_ERROR"

        client._execute_with_retry.side_effect = RuntimeError("unexpected")
        internal_error = await make_request(client, "GET", "/api")
        assert internal_error["type"] == "INTERNAL_ERROR"


@pytest.mark.asyncio
async def test_custom_field_option_fallbacks_and_user_search_clauses(client):
    client._make_request.side_effect = [
        {"values": []},
        {"values": [{"id": "context-1"}]},
        {"values": [{"value": "First"}, {"value": ""}]},
    ]
    options = await client.get_custom_field_options("customfield_10001")
    assert options == {
        "success": True,
        "options": [{"value": "First", "label": "First"}],
    }

    client._make_request.side_effect = None
    client._make_request.return_value = {"values": [{"id": "context-without-options"}]}
    no_options = await client.get_custom_field_options("customfield_10002")
    assert no_options == {"success": True, "options": []}

    client._make_request.return_value = [
        {"accountId": 'acct-"1'},
        {"displayName": "No account ID"},
    ]
    clauses = await client._build_user_search_clauses("name")
    assert len(clauses) == 1
    assert 'reporter = "acct-\\"1"' in clauses[0]
    assert 'assignee = "acct-\\"1"' in clauses[0]
    assert '"Request participants" = "acct-\\"1"' in clauses[0]

    client._make_request.return_value = {"error": "unexpected shape"}
    assert await client._build_user_search_clauses("name") == []

    client._make_request.side_effect = RuntimeError("user API unavailable")
    assert await client._build_user_search_clauses("name") == []


@pytest.mark.asyncio
async def test_execute_with_retry_retries_rate_limits_and_returns_final_response(client):
    http_client = MagicMock()
    rate_limited = MagicMock(status_code=429)
    successful = MagicMock(status_code=200)
    http_client.request = AsyncMock(side_effect=[rate_limited, successful])

    with patch("utils.jira_client.asyncio.sleep", new_callable=AsyncMock) as sleep:
        result = await client._execute_with_retry(http_client, "GET", "https://jira.example/api")

    assert result is successful
    assert http_client.request.await_count == 2
    sleep.assert_awaited_once_with(0)

    http_client.request = AsyncMock(return_value=rate_limited)
    with patch("utils.jira_client.asyncio.sleep", new_callable=AsyncMock) as sleep:
        result = await client._execute_with_retry(http_client, "GET", "https://jira.example/api")
    assert result is rate_limited
    assert http_client.request.await_count == 4
    assert [call.args[0] for call in sleep.await_args_list] == [0, 2, 4]


# ============================================================================
# Organizations & Customers
# ============================================================================

@pytest.mark.asyncio
async def test_organization_methods(client):
    # get_service_desk_organizations
    client._make_request.return_value = {"values": [{"id": "org-1"}]}
    res = await client.get_service_desk_organizations("10")
    assert "values" in res

    # get_all_organizations
    client._make_request.return_value = {"values": [{"id": "org-1"}]}
    res_all = await client.get_all_organizations()
    assert "values" in res_all

    # get_organization_users
    client._make_request.return_value = {"values": [{"accountId": "acc-1"}]}
    res_users = await client.get_organization_users("org-1")
    assert "values" in res_users

    # get_user_organizations
    client._make_request.return_value = {"values": [{"id": "org-1"}]}
    res_user_orgs = await client.get_user_organizations("acc-1")
    assert "values" in res_user_orgs

    # create_organization
    client._make_request.return_value = {"id": "200", "name": "New Org"}
    res_create_org = await client.create_organization("New Org")
    assert res_create_org["success"] is True
    assert res_create_org["organization"]["id"] == "200"

    # add_organization_to_service_desk
    client._make_request.return_value = {}
    res_add_sd_org = await client.add_organization_to_service_desk("10", "200")
    assert res_add_sd_org["success"] is True

    # add_users_to_organization
    client._make_request.return_value = {}
    res_add_users = await client.add_users_to_organization("200", ["acc-1"])
    assert res_add_users["success"] is True

    # remove_users_from_organization
    client._make_request.return_value = {}
    res_rem_users = await client.remove_users_from_organization("200", ["acc-1"])
    assert res_rem_users["success"] is True


@pytest.mark.asyncio
async def test_jira_client_pagination_keeps_partial_results_on_late_errors(client):
    first_page = [{"accountId": f"user-{i}"} for i in range(50)]
    client._make_request.side_effect = [first_page, {"error": "page unavailable"}]

    users = await client.get_assignable_users("PROJ")

    assert len(users) == 50
    assert client._make_request.await_count == 2
    assert client._make_request.await_args_list[1].kwargs["params"]["startAt"] == 50

    client._make_request.side_effect = [
        {"values": [{"id": "org-1"}], "isLastPage": False},
        {"error": "organization page failed"},
    ]
    organizations = await client.get_service_desk_organizations("10")
    assert organizations == {
        "values": [{"id": "org-1"}],
        "error": "organization page failed",
    }

    client._make_request.side_effect = [
        {"values": [{"accountId": "member-1"}], "isLastPage": False},
        {"error": "member page failed"},
    ]
    members = await client.get_organization_users("org-1")
    assert members == {
        "values": [{"accountId": "member-1"}],
        "error": "member page failed",
    }

    client._make_request.return_value = {"unexpected": "shape"}
    assert await client.get_assignable_users("PROJ") == []


@pytest.mark.asyncio
async def test_jira_client_service_desk_add_validation_and_already_exists(client):
    assert (await client.add_customers_to_service_desk(" ", ["acc-1"]))["status_code"] == 400
    assert (await client.add_organization_to_service_desk("10", ""))["status_code"] == 400

    client._make_request.return_value = {
        "error": "Customer already exists",
        "status_code": 400,
    }
    customers = await client.add_customers_to_service_desk(
        " 10 ", [" acc-1 ", ""]
    )
    assert customers == {"success": True, "alreadyAdded": True}
    assert client._make_request.await_args.kwargs["json_data"] == {"accountIds": ["acc-1"]}

    client._make_request.return_value = {
        "error": "Organization already linked",
        "status_code": 400,
    }
    organization = await client.add_organization_to_service_desk("10", "20")
    assert organization == {"success": True, "alreadyLinked": True}
    assert client._make_request.await_args.kwargs["json_data"] == {"organizationId": 20}

    client._make_request.return_value = {"error": "", "status_code": 503}
    failed = await client.add_customers_to_service_desk("10", ["acc-1"])
    assert failed["success"] is False
    assert failed["status_code"] == 503


@pytest.mark.asyncio
async def test_customer_methods(client):
    # create_service_desk_customer
    mock_resp = MagicMock()
    mock_resp.status_code = 201
    mock_resp.json.return_value = {"accountId": "new-acc", "displayName": "New User"}
    client._execute_with_retry = AsyncMock(return_value=mock_resp)

    res_cust = await client.create_service_desk_customer("new@user.com", "New User")
    assert res_cust["success"] is True
    assert res_cust["customer"]["accountId"] == "new-acc"

    # add_customers_to_service_desk
    client._make_request.return_value = {}
    res_add_cust = await client.add_customers_to_service_desk("10", ["new-acc"])
    assert res_add_cust["success"] is True


@pytest.mark.asyncio
async def test_get_user_account_type_selects_active_users_and_handles_missing_data(client):
    client._make_request.return_value = [
        {"accountId": "inactive", "accountType": "customer", "active": False},
        {"accountId": "agent", "accountType": "atlassian", "active": True},
    ]
    client.get_user_account_info = AsyncMock(return_value={"emailAddress": "agent@mips.com"})
    agent = await client.get_user_account_type("agent@mips.com")
    assert agent["accountId"] == "agent"
    assert agent["accountType"] == "atlassian"
    assert agent["emailAddress"] == "agent@mips.com"

    client._make_request.return_value = []
    not_found = await client.get_user_account_type("missing@example.com")
    assert not_found["status_code"] == 404

    client._make_request.return_value = {"accountType": "customer"}
    missing_account_id = await client.get_user_account_type("account-key")
    assert missing_account_id["type"] == "NOT_FOUND"

    client._make_request.side_effect = RuntimeError("Jira unavailable")
    failure = await client.get_user_account_type("account-key")
    assert failure["status_code"] == 500
    assert failure["type"] == "INTERNAL_ERROR"


# ============================================================================
# Ticket Operations: Create, Read, Update, Delete
# ============================================================================

@pytest.mark.asyncio
async def test_create_service_desk_ticket(client):
    client._make_request.return_value = {"issueKey": "PROJ-101"}
    res = await client.create_service_desk_ticket({
        "serviceDeskId": "10",
        "requestTypeId": "101",
        "requestFieldValues": {"summary": "Issue"}
    })
    assert res["issueKey"] == "PROJ-101"


@pytest.mark.asyncio
async def test_create_core_issue(client):
    client._make_request.return_value = {"key": "PROJ-102"}
    res = await client.create_core_issue({"fields": {"summary": "Core Issue"}})
    assert res["success"] is True
    assert res["data"]["key"] == "PROJ-102"


@pytest.mark.asyncio
async def test_update_issue(client):
    client._make_request.return_value = {}
    res = await client.update_issue("PROJ-101", {"summary": "New Summary"})
    assert res["success"] is True


@pytest.mark.asyncio
async def test_labels_and_participants(client):
    client._make_request.return_value = {}
    # add_labels
    res_lbl = await client.add_labels("PROJ-101", ["starling", "urgent"])
    assert res_lbl["success"] is True

    # add_participants
    res_part = await client.add_participants("PROJ-101", ["acc-1"])
    assert res_part["success"] is True

    # remove_participants
    client.get_ticket_by_key = AsyncMock(return_value={
        "fields": {
            "customfield_10006": [{"accountId": "acc-1"}, {"accountId": "acc-2"}]
        }
    })
    res_rem_part = await client.remove_participants("PROJ-101", ["acc-1"])
    assert res_rem_part["success"] is True


# ============================================================================
# Comments & Issue Properties
# ============================================================================

@pytest.mark.asyncio
async def test_comments_and_properties(client):
    # add_jsm_comment
    client._make_request.return_value = {"id": "comm-1"}
    res_jsm = await client.add_jsm_comment("PROJ-101", "Customer comment", public=True)
    assert res_jsm["success"] is True
    assert res_jsm["data"]["id"] == "comm-1"

    # add_platform_comment
    client._make_request.return_value = {"id": "comm-2"}
    res_plat = await client.add_platform_comment("PROJ-101", {"type": "doc"}, public=False)
    assert res_plat["success"] is True
    assert res_plat["data"]["id"] == "comm-2"

    # get_issue_comment
    client._make_request.return_value = {"id": "comm-2", "body": "text"}
    res_get_comm = await client.get_issue_comment("PROJ-101", "comm-2")
    assert res_get_comm["success"] is True

    # update_platform_comment
    client._make_request.return_value = {"id": "comm-2"}
    res_up_comm = await client.update_platform_comment("PROJ-101", "comm-2", "Updated text", public=True)
    assert res_up_comm["success"] is True

    # delete_comment
    client._make_request.return_value = {}
    res_del_comm = await client.delete_comment("PROJ-101", "comm-2")
    assert res_del_comm["success"] is True

    # add_issue_property & get_issue_property
    client._make_request.return_value = {}
    res_add_prop = await client.add_issue_property("PROJ-101", "s3_attachments", [{"name": "f.txt"}])
    assert res_add_prop["success"] is True

    client._make_request.return_value = {"value": [{"name": "f.txt"}]}
    res_get_prop = await client.get_issue_property("PROJ-101", "s3_attachments")
    assert res_get_prop["success"] is True


# ============================================================================
# Linking, Unlinking & Transitions
# ============================================================================

@pytest.mark.asyncio
async def test_linking_and_transitions(client):
    # link_issues
    client._make_request.return_value = {}
    res_link = await client.link_issues("PROJ-101", "PROJ-102")
    assert res_link["success"] is True

    # delete_issue_link
    client._make_request.return_value = {}
    res_del_link = await client.delete_issue_link("link-1")
    assert res_del_link["success"] is True

    # unlink_issue_by_keys
    client._make_request.side_effect = [
        {"fields": {"issuelinks": [{"id": "link-1", "inwardIssue": {"key": "PROJ-102"}}]}},
        {}
    ]
    res_unlink = await client.unlink_issue_by_keys("PROJ-101", "PROJ-102")
    assert res_unlink["success"] is True

    # get_ticket_transitions
    client._make_request.side_effect = None
    client._make_request.return_value = {"transitions": [{"id": "31", "name": "Close"}]}
    res_trans = await client.get_ticket_transitions("PROJ-101")
    assert res_trans["success"] is True
    assert len(res_trans["transitions"]) == 1

    # transition_issue
    client._make_request.return_value = {}
    res_do_trans = await client.transition_issue("PROJ-101", "31")
    assert res_do_trans["success"] is True

    # delete_attachment
    client._make_request.return_value = {}
    res_del_att = await client.delete_attachment("att-100")
    assert res_del_att["success"] is True


# ============================================================================
# Pure Helper Functions Tests
# ============================================================================

from utils.jira_client import (
    _first_paragraph_text,
    parse_imported_comment_timestamp,
    extract_imported_comment_metadata,
    extract_starling_comment_author,
    extract_starling_comment_author_name,
    build_starling_comment_author_paragraph,
    ensure_starling_comment_author_header,
    resolve_starling_comment_author_display,
    resolve_starling_comment_author_email,
    is_relates_link,
    is_portal_or_un_ticket,
    compute_days_in_status,
    extract_field_value,
    extract_description_text,
    fetch_mention_user_ids,
)


def test_comment_helpers():
    # 1. _first_paragraph_text
    empty_res = _first_paragraph_text({})
    assert empty_res is None

    adf_comment = {
        "body": {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "text", "text": "John Doe "},
                        {"type": "text", "text": "(john@mips.com) commented:"}
                    ]
                }
            ]
        }
    }
    assert _first_paragraph_text(adf_comment) == "John Doe (john@mips.com) commented:"

    # 2. parse_imported_comment_timestamp
    assert parse_imported_comment_timestamp("10/25/2026 02:30:00 PM") == "2026-10-25T14:30:00"
    assert parse_imported_comment_timestamp("invalid-date") is None
    assert parse_imported_comment_timestamp("") is None

    # 3. extract_imported_comment_metadata
    imported_comment = {
        "body": {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "text", "text": "#Alice (alice@mips.com);10/25/2026 02:30:00 PM#"}
                    ]
                }
            ]
        }
    }
    meta = extract_imported_comment_metadata(imported_comment)
    assert meta is not None
    assert meta["author"] == "Alice"
    assert meta["authorEmail"] == "alice@mips.com"
    assert meta["created"] == "2026-10-25T14:30:00"

    # 4. extract_starling_comment_author
    author, email = extract_starling_comment_author(adf_comment)
    assert author == "John Doe"
    assert email == "john@mips.com"
    assert extract_starling_comment_author_name(adf_comment) == "John Doe"

    # 5. build & ensure author header
    para = build_starling_comment_author_paragraph("Bob", "bob@mips.com")
    assert para["type"] == "paragraph"
    assert para["content"][0]["text"] == "Bob (bob@mips.com) commented:"

    body_to_wrap = {"type": "doc", "content": []}
    wrapped = ensure_starling_comment_author_header(body_to_wrap, "Charlie", "charlie@mips.com")
    assert len(wrapped["content"]) == 1

    # 6. resolve author display and email
    display = resolve_starling_comment_author_display(adf_comment)
    assert display == "John Doe"
    assert resolve_starling_comment_author_email(adf_comment) == "john@mips.com"


def test_link_and_ticket_predicates():
    # relates link
    assert is_relates_link({"type": {"name": "Relates"}}) is True
    assert is_relates_link({"type": {"inward": "relates to"}}) is True
    assert is_relates_link({"type": {"name": "Blocks"}}) is False
    assert is_relates_link(None) is False

    # portal or UN ticket
    with patch("config.settings.settings.JIRA_PROJECT_KEY", "PROJ"):
        assert is_portal_or_un_ticket("PROJ-101") is True
        assert is_portal_or_un_ticket("UN-55") is True
        assert is_portal_or_un_ticket("OTHER-10") is False
        assert is_portal_or_un_ticket("") is False


def test_days_in_status_and_extract():
    # compute_days_in_status
    changelog = {
        "histories": [
            {
                "created": "2026-11-01T10:00:00+00:00",
                "items": [{"field": "status", "toString": "In Progress"}]
            }
        ]
    }
    days = compute_days_in_status(changelog, "2026-10-01T10:00:00+00:00")
    assert days is not None
    assert days >= 0

    assert compute_days_in_status(None, None) is None

    # extract_field_value
    assert extract_field_value({"displayName": "Agent Smith"}) == "Agent Smith"
    assert extract_field_value("plain string") == "plain string"

    # extract_description_text
    desc_adf = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Hello"},
                    {"type": "mention", "attrs": {"text": "@user"}},
                    {"type": "text", "text": "world"}
                ]
            }
        ]
    }
    assert extract_description_text(desc_adf) == "Hello @user world"
    assert extract_description_text("plain text") == "plain text"
    assert extract_description_text(None) == ""

    # fetch_mention_user_ids
    adf_json_comment = '{"type": "doc", "content": [{"type": "mention", "attrs": {"id": "acc-123"}}]}'
    mentions = fetch_mention_user_ids(adf_json_comment)
    assert "acc-123" in mentions


# ============================================================================
# Search Tickets & Counts
# ============================================================================

@pytest.mark.asyncio
async def test_search_tickets_customer(client):
    client._make_request.return_value = {
        "issues": [
            {
                "key": "PROJ-101",
                "fields": {
                    "summary": "Issue 1",
                    "status": {"name": "Open"},
                    "priority": {"name": "High"},
                    "reporter": {"displayName": "Customer User", "emailAddress": "cust@mips.com"},
                    "created": "2026-11-01T00:00:00.000+0000",
                    "updated": "2026-11-02T00:00:00.000+0000",
                    "labels": [],
                }
            }
        ],
        "total": 1,
        "isLast": True
    }

    res = await client.search_tickets(
        projects="PROJ",
        user_email="cust@mips.com",
        account_type="customer",
        status="Open",
        priority="High",
        filter="My Requests"
    )
    assert res["total"] == 1
    assert len(res["tickets"]) == 1
    assert res["tickets"][0]["issueKey"] == "PROJ-101"


@pytest.mark.asyncio
async def test_search_tickets_agent_and_pagination(client):
    # Agent with exclude_restricted
    client._make_request.return_value = {
        "issues": [],
        "total": 0,
        "isLast": True,
        "nextPageToken": "token-xyz"
    }

    res = await client.search_tickets(
        projects=["PROJ", "UN"],
        user_email="agent@mips.com",
        account_type="atlassian",
        exclude_restricted=True,
        next_page_token="token-abc",
        count_only=True
    )
    assert res["total"] == 0


@pytest.mark.asyncio
async def test_get_ticket_counts_methods(client):
    client._make_request.return_value = {"count": 7}

    res = await client.get_ticket_counts(
        projects="PROJ",
        user_email="cust@mips.com",
        account_type="customer",
        organizations=["MIPS Org"]
    )
    assert res["unassigned"] == 7
    assert res["urgent"] == 7
    assert res["in_progress"] == 7


@pytest.mark.asyncio
async def test_get_user_account_type_selection_fallback_and_errors(client):
    client._make_request.return_value = [
        {"accountId": "inactive", "accountType": "atlassian", "active": False},
        {"accountId": "customer", "accountType": "customer", "active": True, "emailAddress": "customer@example.com"},
    ]
    selected = await client.get_user_account_type("person@example.com")
    assert selected["accountId"] == "customer"
    assert selected["emailAddress"] == "customer@example.com"

    client._make_request.return_value = []
    assert (await client.get_user_account_type("missing@example.com"))["status_code"] == 404

    client._make_request.return_value = [{"accountType": "customer"}]
    assert (await client.get_user_account_type("no-id@example.com"))["type"] == "NOT_FOUND"

    client._make_request.return_value = {"accountId": "acc-1", "accountType": "customer"}
    client.get_user_account_info = AsyncMock(return_value={"emailAddress": "resolved@example.com"})
    resolved = await client.get_user_account_type("acc-1")
    assert resolved["email"] == "resolved@example.com"

    client._make_request.side_effect = RuntimeError("Jira offline")
    assert (await client.get_user_account_type("acc-1"))["status_code"] == 500


@pytest.mark.asyncio
async def test_get_jira_metadata_aggregates_fields_and_handles_http_errors(client, monkeypatch):
    monkeypatch.setattr(settings, "JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD", "customfield_10288")
    client._make_request.return_value = [
        {"statuses": [{"name": "Open"}, {"name": "Closed"}]}
    ]
    client.get_assignable_users = AsyncMock(return_value=[
        {"accountId": "u-1", "displayName": "Agent"},
        {"accountId": "u-2"},
    ])
    client.get_service_desk_organizations = AsyncMock(return_value={
        "values": [{"name": "Acme"}, {}]
    })
    client.get_service_desk_request_types = AsyncMock(return_value={
        "success": True,
        "data": [{"name": "Support"}, {}],
    })
    client.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {"fieldId": "priority", "validValues": [{"name": "High"}, {"label": "Low"}]},
            {"fieldId": "customfield_10288", "validValues": [
                {"label": "Core", "children": [{"name": "MIPS"}]},
                {"value": "Utilities", "children": [{"value": "Installer"}]},
            ]},
        ]
    })

    metadata = await client.get_jira_metadata()
    assert metadata == {
        "success": True,
        "statuses": ["Closed", "Open"],
        "priorities": ["1-High", "2-Low"],
        "assignees": ["Agent:u-1"],
        "organizations": ["Acme"],
        "requestTypes": ["Support"],
        "products": ["Core", "Utilities"],
        "productL2s": ["Installer", "MIPS"],
    }

    client._make_request.return_value = [None]
    client.get_assignable_users = AsyncMock(return_value=[])
    client.get_service_desk_organizations = AsyncMock(return_value={})
    client.get_service_desk_request_types = AsyncMock(return_value={})
    client.get_service_desk_request_type_fields = AsyncMock(return_value={})
    assert (await client.get_jira_metadata())["success"] is False


# ============================================================================
# Full Ticket Details & Comments
# ============================================================================

@pytest.mark.asyncio
async def test_get_ticket_full_details_method(client):
    issue_data = {
        "key": "PROJ-101",
        "fields": {
            "summary": "Full Ticket Details",
            "description": "Some description",
            "status": {"name": "Open"},
            "priority": {"name": "Medium"},
            "project": {"key": "PROJ", "name": "Project"},
            "reporter": {"accountId": "rep-1", "displayName": "Reporter", "emailAddress": "rep@mips.com"},
            "assignee": {"accountId": "ass-1", "displayName": "Assignee"},
            "labels": ["tag1"],
            "created": "2026-11-01T00:00:00.000+0000",
            "updated": "2026-11-02T00:00:00.000+0000",
            "attachment": [],
            "issuelinks": [],
            "comment": {"comments": []},
        }
    }

    client._make_request.side_effect = [
        {"issues": [issue_data]},  # search JQL
        {"values": [{"accountId": "part-1"}]},  # participants
        {"value": []},  # s3 properties
    ]

    res = await client.get_ticket_full_details("PROJ-101")
    assert res is not None
    assert res["key"] == "PROJ-101"
    assert res["summary"] == "Full Ticket Details"


@pytest.mark.asyncio
async def test_get_ticket_full_details_maps_custom_fields_links_and_forms(client, monkeypatch):
    import utils.jira_client as jira_client_module
    from config.settings import settings
    field_ids = {
        "CASE_CLOSED_DATE_CUSTOM_FIELD": "customfield_test_closed_date",
        "CASE_NUMBER_CUSTOM_FIELD": "customfield_test_case_number",
        "DURATION_CUSTOM_FIELD": "customfield_test_duration",
        "EMAIL_LIST_CUSTOM_FIELD": "customfield_test_email_list",
        "EVAL_DURATION_CUSTOM_FIELD": "customfield_test_eval_duration",
        "EVAL_PRODUCT_CUSTOM_FIELD": "customfield_test_eval_product",
        "GF_EVAL_PRODUCT_CUSTOM_FIELD": "customfield_gf_eval",
        "HOST_ID_CUSTOM_FIELD": "customfield_test_host",
        "INTERNAL_CC_CUSTOM_FIELD": "customfield_test_internal_cc",
        "INTERNAL_PRIORITY_CUSTOM_FIELD": "customfield_test_internal_priority",
        "LICENSE_TYPE_CUSTOM_FIELD": "customfield_test_license_type",
        "ORGANIZATIONS_CUSTOM_FIELD": "customfield_test_organizations",
        "PRODUCT_L1_CUSTOM_FIELD": "customfield_test_product",
        "REQUEST_TYPE_CUSTOM_FIELD": "customfield_test_request_type",
        "SITEID_CUSTOM_FIELD": "customfield_test_site_id",
        "SUPPORT_REQUEST_TYPE_CUSTOM_FIELD": "customfield_test_support_type",
        "TRACKING_NUMBER_CUSTOM_FIELD": "customfield_test_tracking_number",
    }
    for constant_name, field_id in field_ids.items():
        monkeypatch.setattr(jira_client_module, constant_name, field_id)

    fields = {
        "summary": "Rich ticket",
        "status": {"name": "In Progress", "statusCategory": {"name": "In Progress", "key": "indeterminate"}},
        "priority": {"id": "p1", "name": "High"},
        "project": {"name": "Project"},
        "reporter": {"displayName": "Reporter", "emailAddress": "reporter@example.com", "accountId": "reporter-1"},
        "assignee": {"displayName": "Agent", "accountId": "agent-1"},
        "labels": ["tag"],
        "created": "2026-01-01",
        "updated": "2026-01-02",
        "resolutiondate": "2026-01-03",
        field_ids["PRODUCT_L1_CUSTOM_FIELD"]: {"id": "l1", "value": "Product", "child": {"id": "l2", "value": "Component"}},
        field_ids["EVAL_PRODUCT_CUSTOM_FIELD"]: {"value": "Eval"},
        field_ids["INTERNAL_PRIORITY_CUSTOM_FIELD"]: [{"id": "p2", "value": "Urgent"}],
        field_ids["REQUEST_TYPE_CUSTOM_FIELD"]: {
            "requestType": {"id": str(settings.JIRA_EVAL_REQUEST_TYPE_ID), "name": "Evaluation"}
        },
        field_ids["SUPPORT_REQUEST_TYPE_CUSTOM_FIELD"]: {"value": "Support"},
        field_ids["CASE_NUMBER_CUSTOM_FIELD"]: "MIPS-42",
        field_ids["CASE_CLOSED_DATE_CUSTOM_FIELD"]: "2026-01-04",
        field_ids["SITEID_CUSTOM_FIELD"]: "SITE-1",
        field_ids["TRACKING_NUMBER_CUSTOM_FIELD"]: " TRACK-1 ",
        field_ids["HOST_ID_CUSTOM_FIELD"]: "host-1",
        field_ids["LICENSE_TYPE_CUSTOM_FIELD"]: {"value": "Enterprise"},
        field_ids["EVAL_DURATION_CUSTOM_FIELD"]: 30,
        field_ids["DURATION_CUSTOM_FIELD"]: 15,
        field_ids["ORGANIZATIONS_CUSTOM_FIELD"]: [{"id": 7, "name": "Org"}, "Other"],
        field_ids["INTERNAL_CC_CUSTOM_FIELD"]: [
            {"accountId": "cc-1", "displayName": "CC", "emailAddress": "cc@example.com"},
            {"displayName": "missing id"},
        ],
        field_ids["EMAIL_LIST_CUSTOM_FIELD"]: "ONE@example.com, two@example.com",
        "attachment": [{"id": "att-1", "filename": "file.png", "size": 20, "mimeType": "image/png"}],
        "issuelinks": [
            {
                "type": {"name": "Relates", "outward": "relates to"},
                "outwardIssue": {"key": "CORE-1", "fields": {"status": {"name": "Open"}}},
            },
            {
                "type": {"name": "Relates", "inward": "relates to"},
                "inwardIssue": {"key": "CORE-2", "fields": {"status": {"name": "Closed"}}},
            },
            {"type": {"name": "Blocks"}, "outwardIssue": {"key": "CORE-3"}},
        ],
    }
    fields = {key: value for key, value in fields.items() if isinstance(key, str)}
    fields[field_ids["GF_EVAL_PRODUCT_CUSTOM_FIELD"]] = [{"value": "GF-A"}, "GF-B"]
    client._make_request.side_effect = [
        {
            "issues": [{
                "id": "100",
                "fields": fields,
                "properties": [{"key": "trace", "value": "xyz"}, {"value": "ignored"}],
            }],
        },
        {"values": [{"displayName": "Watcher", "emailAddress": "watcher@example.com", "accountId": "watcher-1"}]},
        {"value": [{"name": "s3-file"}]},
    ]
    client.get_media_id_from_attachment = AsyncMock(return_value="media-uuid")
    client.get_issue_comments = AsyncMock(return_value=[{"id": "comment-1"}])
    client.get_jsm_forms_data = AsyncMock(return_value={"answers": {"q1": "yes"}})

    result = await client.get_ticket_full_details("PROJ-100")

    assert result["statusCategoryKey"] == "indeterminate"
    assert result["productL1"] == "Product"
    assert result["productL2Id"] == "l2"
    assert result["internalPriority"] == "Urgent"
    assert result["watchers"][0]["accountId"] == "watcher-1"
    assert result["attachments"][0]["mediaId"] == "media-uuid"
    assert result["linkedTickets"] == [
        {"key": "CORE-1", "type": "relates to", "status": "Open"},
        {"key": "CORE-2", "type": "relates to", "status": "Closed"},
    ]
    assert result["organizations"] == [{"id": "7", "name": "Org"}, {"id": "", "name": "Other"}]
    assert result["internalCc"][0]["accountId"] == "cc-1"
    assert result["trackingNumber"] == "TRACK-1"
    assert result["duration"] == 30
    assert result["gfEvalProduct"] == ["GF-A", "GF-B"]
    assert result["emailList"] == ["one@example.com", "two@example.com"]
    assert result["properties"] == {"trace": "xyz", "s3_attachments": [{"name": "s3-file"}]}
    assert result["formData"] == {"answers": {"q1": "yes"}}
    client.get_issue_comments.assert_awaited_once()
    assert client.get_issue_comments.await_args.kwargs["attachments"] == result["attachments"]


@pytest.mark.asyncio
async def test_get_ticket_full_details_handles_fallback_field_shapes(client):
    fields = {
        "status": "Pending",
        "customfield_internal_priority": {"id": "p1"},
        "customfield_internal_cc": {
            "accountId": "cc-1",
            "displayName": "CC",
            "emailAddress": "cc@example.com",
        },
        "customfield_license": "Enterprise",
        "customfield_duration": 15,
        "customfield_gf_eval": "GF solo",
        "Organizations": [{"name": "Fallback Org"}],
        "issuelinks": [
            {
                "type": {"name": "Relates", "outward": "relates to"},
                "outwardIssue": {"key": "UN-200"},
            },
            {
                "type": {"name": "Relates", "inward": "relates to"},
                "inwardIssue": {"key": "CORE-1"},
            },
        ],
    }
    client._make_request.side_effect = [
        {"issues": [{"id": "200", "fields": fields, "properties": {"source": "legacy"}}]},
        RuntimeError("participants unavailable"),
        {"value": "unexpected non-list property"},
    ]
    client.get_issue_comments = AsyncMock(return_value=[])

    with patch("utils.jira_client.INTERNAL_PRIORITY_CUSTOM_FIELD", "customfield_internal_priority"), \
         patch("utils.jira_client.INTERNAL_CC_CUSTOM_FIELD", "customfield_internal_cc"), \
         patch("utils.jira_client.ORGANIZATIONS_CUSTOM_FIELD", "customfield_organizations"), \
         patch("utils.jira_client.LICENSE_TYPE_CUSTOM_FIELD", "customfield_license"), \
         patch("utils.jira_client.EVAL_DURATION_CUSTOM_FIELD", None), \
         patch("utils.jira_client.DURATION_CUSTOM_FIELD", "customfield_duration"), \
         patch("utils.jira_client.GF_EVAL_PRODUCT_CUSTOM_FIELD", "customfield_gf_eval"):
        result = await client.get_ticket_full_details("UN-100")

    assert result["status"] == "Pending"
    assert result["internalPriority"] == "p1"
    assert result["internalPriorityId"] == "p1"
    assert result["internalCc"][0]["accountId"] == "cc-1"
    assert result["organizations"] == [{"id": "", "name": "Fallback Org"}]
    assert result["licenseType"] == "Enterprise"
    assert result["duration"] == 15
    assert result["gfEvalProduct"] == "GF solo"
    assert result["watchers"] == []
    assert result["linkedTickets"] == [
        {"key": "UN-200", "type": "relates to", "status": None},
        {"key": "CORE-1", "type": "relates to", "status": None},
    ]
    assert result["properties"] == {"source": "legacy", "s3_attachments": []}


@pytest.mark.asyncio
async def test_get_issue_comments_method(client):
    client._make_request.return_value = {
        "comments": [
            {
                "id": "c-1",
                "author": {"displayName": "User", "emailAddress": "user@mips.com"},
                "body": {
                    "type": "doc",
                    "content": [
                        {
                            "type": "paragraph",
                            "content": [{"type": "text", "text": "A comment message"}]
                        }
                    ]
                },
                "created": "2026-11-01T00:00:00.000+0000",
                "jsdPublic": True,
            }
        ]
    }

    res = await client.get_issue_comments("PROJ-101")
    assert len(res) == 1
    assert res[0]["id"] == "c-1"


@pytest.mark.asyncio
async def test_get_issue_comments_resolves_media_and_imported_metadata(client):
    imported_comment = {
        "id": "c-imported",
        "body": {
            "type": "doc",
            "content": [
                {"type": "paragraph", "content": [{"type": "text", "text": "#Alice (alice@example.com);10/25/2026 02:30:00 PM#"}]},
                {"type": "paragraph", "content": [{"type": "media", "attrs": {"id": "media-uuid-1"}}]},
            ],
        },
        "created": "2026-10-25T15:00:00.000+0000",
        "updated": "2026-10-26T15:00:00.000+0000",
        "properties": [{"key": "sd.public.comment", "value": {"internal": True}}],
    }
    ordinary_comment = {
        "id": "c-ordinary",
        "author": {"displayName": "Jira User", "emailAddress": "jira@example.com"},
        "body": {"type": "doc", "content": [{"type": "paragraph", "content": [
            {"type": "media", "attrs": {"id": "media-uuid-2"}}
        ]}]},
        "jsmPublic": False,
    }
    client._make_request.side_effect = [
        {"comments": [imported_comment], "total": 2},
        {"comments": [ordinary_comment], "total": 2},
    ]
    client.get_media_id_from_attachment = AsyncMock(return_value="media-uuid-2")

    comments = await client.get_issue_comments(
        "PROJ-101",
        attachments=[
            {"id": "att-1", "mediaId": "media-uuid-1", "filename": "one.png"},
            {"id": "att-2", "filename": "two.png"},
        ],
    )

    assert len(comments) == 2
    assert comments[0]["author"] == "Alice"
    assert comments[0]["authorEmail"] == "alice@example.com"
    assert comments[0]["created"] == "2026-10-25T14:30:00"
    assert comments[0]["importedCreated"] == "10/25/2026 02:30:00 PM"
    assert comments[0]["edited"] is True
    assert comments[0]["isInternal"] is True
    assert comments[0]["body"]["content"][0]["content"][0]["attrs"]["id"] == "att-1"
    assert comments[0]["attachments"][0]["filename"] == "one.png"
    assert comments[1]["author"] == "Jira User"
    assert comments[1]["isInternal"] is True
    assert comments[1]["attachments"][0]["filename"] == "two.png"
    client.get_media_id_from_attachment.assert_awaited_once_with("att-2")


@pytest.mark.asyncio
async def test_search_tickets_applies_combined_filters_and_transforms_ticket(client, monkeypatch):
    import utils.jira_client as jira_client_module

    field_ids = {
        "CASE_CLOSED_DATE_CUSTOM_FIELD": "customfield_test_closed_date",
        "CASE_NUMBER_CUSTOM_FIELD": "customfield_test_case_number",
        "EVAL_PRODUCT_CUSTOM_FIELD": "customfield_test_eval_product",
        "INTERNAL_PRIORITY_CUSTOM_FIELD": "customfield_test_internal_priority",
        "ORGANIZATIONS_CUSTOM_FIELD": "customfield_test_organizations",
        "PRODUCT_L1_CUSTOM_FIELD": "customfield_test_product",
        "REQUEST_TYPE_CUSTOM_FIELD": "customfield_test_request_type",
        "SITEID_CUSTOM_FIELD": "customfield_test_site_id",
        "SUPPORT_REQUEST_TYPE_CUSTOM_FIELD": "customfield_test_support_type",
    }
    for constant_name, field_id in field_ids.items():
        monkeypatch.setattr(jira_client_module, constant_name, field_id)

    async def mock_request(method, endpoint, **kwargs):
        if endpoint == "/rest/api/3/user/search":
            return [{"accountId": 'acct-"quoted"'}]
        return {
            "total": 1,
            "isLast": True,
            "nextPageToken": "next-page",
            "issues": [{
                "id": "42",
                "key": "PROJ-42",
                "fields": {
                    "project": {"name": "Project"},
                    "summary": "A result",
                    "status": {"name": "Open"},
                    "priority": {"name": "High"},
                    "issuetype": {"name": "Bug"},
                    "assignee": {"displayName": "Agent", "emailAddress": "agent@example.com", "accountId": "agent-id"},
                    "reporter": {"displayName": "Customer", "emailAddress": "customer@example.com", "accountId": "customer-id"},
                    field_ids["ORGANIZATIONS_CUSTOM_FIELD"]: [{"id": 5, "name": "Org"}, "Other Org"],
                    "created": "2026-01-01",
                    "updated": "2026-01-02",
                    field_ids["CASE_CLOSED_DATE_CUSTOM_FIELD"]: "2026-01-03",
                    field_ids["PRODUCT_L1_CUSTOM_FIELD"]: {"value": "Product", "child": {"value": "Component"}},
                    field_ids["EVAL_PRODUCT_CUSTOM_FIELD"]: {"value": "Eval"},
                    field_ids["INTERNAL_PRIORITY_CUSTOM_FIELD"]: {"value": "P1"},
                    field_ids["REQUEST_TYPE_CUSTOM_FIELD"]: {"requestType": {"name": "Incident", "id": "rt-1"}},
                    field_ids["SUPPORT_REQUEST_TYPE_CUSTOM_FIELD"]: {"value": "Support"},
                    field_ids["CASE_NUMBER_CUSTOM_FIELD"]: "MIPS-42",
                    field_ids["SITEID_CUSTOM_FIELD"]: "SITE-1",
                    "labels": ["tag"],
                },
            }],
        }

    client._make_request.side_effect = mock_request
    result = await client.search_tickets(
        projects=["PROJ", "UN"],
        user_email="customer@example.com",
        account_id="account-1",
        organizations=["Org"],
        filter="My Site Id Requests",
        search="#-123-",
        status=["Open", "In Progress"],
        priority="high",
        assignee=["Unassigned", "Agent"],
        organization="Org",
        request_type="Incident",
        product="Product",
        product_l2="Component",
        use_basic=False,
        next_page_token="previous-page",
        max_results=25,
        exclude_restricted=True,
        order_by="closeddate",
        order_direction="asc",
        site_ids=["SITE-1", "SITE-2"],
        extra_search_clauses=['labels = "extra"'],
    )

    assert result["total"] == 1
    assert result["isLast"] is False
    assert result["nextPageToken"] == "next-page"
    ticket = result["tickets"][0]
    assert ticket["issueKey"] == "PROJ-42"
    assert ticket["organizations"] == [{"id": "5", "name": "Org"}, {"id": "", "name": "Other Org"}]
    assert ticket["assignee"]["accountId"] == "agent-id"
    assert ticket["productL1"] == "Product"
    assert ticket["productL2"] == "Component"
    assert ticket["requestTypeId"] == "rt-1"
    assert ticket["siteId"] == "SITE-1"

    post_call = client._make_request.call_args_list[-1]
    query = post_call.kwargs["json_data"]["jql"]
    assert f'{field_ids["SITEID_CUSTOM_FIELD"]} ~ "SITE-1"' in query
    assert f'{field_ids["CASE_NUMBER_CUSTOM_FIELD"]} ~ "MIPS-123*"' in query
    assert "assignee is EMPTY" in query
    assert "labels IS EMPTY" in query
    assert f'ORDER BY "{field_ids["CASE_CLOSED_DATE_CUSTOM_FIELD"]}" ASC' in query
    assert post_call.kwargs["json_data"]["nextPageToken"] == "previous-page"


@pytest.mark.asyncio
async def test_search_tickets_agent_tabs_empty_site_ids_and_error_shapes(client):
    client._build_user_search_clauses = AsyncMock(return_value=[])
    client._make_request.return_value = {"issues": [], "total": 0}
    agent_result = await client.search_tickets(
        projects=["PROJ", "CORE"],
        user_email="agent@mips.com",
        account_type="atlassian",
        filter="All Unassigned Requests",
        search="###",
        status=123,
        priority=123,
        assignee="Unassigned,Agent One",
        organization="Org One",
        request_type="Incident",
        product="Core",
        product_l2="CPU",
        exclude_restricted=True,
        order_by="organization",
        order_direction="asc",
    )
    assert agent_result["tickets"] == []
    jql = client._make_request.await_args.kwargs["json_data"]["jql"]
    assert "assignee is EMPTY" in jql
    assert "statusCategory != Done AND assignee is EMPTY" in jql
    assert "ORDER BY" in jql and " ASC" in jql
    assert "labels IS EMPTY" in jql
    assert "summary ~" in jql

    client._make_request.return_value = {"count": 7}
    count_result = await client.search_tickets(
        projects="PROJ",
        user_email="customer@example.com",
        filter="My Site Id Requests",
        site_ids=None,
        count_only=True,
        search="undefined",
    )
    assert count_result == {"total": 7}
    count_request = client._make_request.await_args
    assert count_request.kwargs["endpoint"] == "/rest/api/3/search/approximate-count"
    assert "key is EMPTY" in count_request.kwargs["json_data"]["jql"]

    client._make_request.return_value = {"error": "Jira unavailable", "status_code": 503}
    failure = await client.search_tickets(
        projects="PROJ",
        user_email="customer@example.com",
        organizations=["Org One"],
        filter="Open Requests",
        order_by="casenumber",
    )
    assert failure["error"] == "Jira unavailable"
    assert failure["status_code"] == 503

    client._make_request.return_value = []
    malformed = await client.search_tickets(projects="PROJ", user_email="customer@example.com")
    assert malformed["error"]
    assert malformed["tickets"] == []


@pytest.mark.asyncio
async def test_make_request_handles_http_responses_and_errors(client):
    from fastapi import HTTPException
    import httpx

    def mock_response(status, content=b"body", text="body", json_value=None, headers=None):
        response = MagicMock()
        response.status_code = status
        response.content = content
        response.text = text
        response.headers = headers or {}
        if isinstance(json_value, Exception):
            response.json.side_effect = json_value
        else:
            response.json.return_value = json_value
        return response

    async def request_with(response, endpoint="/rest/api/3/issue/PROJ-1"):
        mock_http = MagicMock()
        mock_http.request = AsyncMock(return_value=response)
        context = MagicMock()
        context.__aenter__ = AsyncMock(return_value=mock_http)
        context.__aexit__ = AsyncMock(return_value=None)
        with patch("utils.jira_client.httpx.AsyncClient", return_value=context):
            return await JiraClient._make_request(client, "GET", endpoint)

    assert await request_with(mock_response(204, content=b"")) == {}
    assert (await request_with(mock_response(400, text="bad request")))["type"] == "API_ERROR"
    assert (await request_with(
        mock_response(401, text="unauthorized", headers={"WWW-Authenticate": "Basic"})
    ))["type"] == "AUTH"
    assert (await request_with(mock_response(403, text="forbidden")))["type"] == "PERMISSION"
    assert (await request_with(mock_response(404), endpoint="/rest/api/3/issue/PROJ-1/properties/key"))["status_code"] == 404
    assert (await request_with(
        mock_response(200, json_value=ValueError("not json"))
    ))["text_response"] == "body"

    mock_http = MagicMock()
    mock_http.request = AsyncMock(side_effect=httpx.ConnectError("offline"))
    context = MagicMock()
    context.__aenter__ = AsyncMock(return_value=mock_http)
    context.__aexit__ = AsyncMock(return_value=None)
    with patch("utils.jira_client.httpx.AsyncClient", return_value=context):
        connection_error = await JiraClient._make_request(client, "GET", "/offline")
    assert connection_error["type"] == "CONNECTION_ERROR"

    rate_limited = mock_response(429, text="slow down")
    mock_http.request = AsyncMock(return_value=rate_limited)
    with patch("utils.jira_client.httpx.AsyncClient", return_value=context), \
         patch("utils.jira_client.asyncio.sleep", new_callable=AsyncMock):
        with pytest.raises(HTTPException) as exc:
            await JiraClient._make_request(client, "POST", "/limited", json_data={"key": "value"})
    assert exc.value.status_code == 429


@pytest.mark.asyncio
async def test_assignable_users_and_participants_methods(client):
    # get_assignable_users
    client._make_request.return_value = [{"accountId": "acc-1", "displayName": "User 1"}]
    res_users = await client.get_assignable_users("PROJ")
    assert len(res_users) == 1

    # add_participants
    client._make_request.return_value = {}
    res_add_part = await client.add_participants("PROJ-101", ["acc-1"])
    assert res_add_part["success"] is True

    # remove_participants
    client._make_request.return_value = {}
    res_rem_part = await client.remove_participants("PROJ-101", ["acc-1"])
    assert res_rem_part["success"] is True

    # add_labels
    client._make_request.return_value = {}
    res_labels = await client.add_labels("PROJ-101", ["urgent", "mips"])
    assert res_labels["success"] is True


@pytest.mark.asyncio
async def test_forms_and_linkable_issues(client):
    # submit_jsm_form without cloud_id returns False cleanly
    with patch.object(client, "get_cloud_id", return_value=None):
        res_submit = await client.submit_jsm_form("PROJ-101", {"q1": "answer"}, request_type_id="10")
        assert res_submit is False

    # search_linkable_issues (empty query fallback)
    client._make_request.side_effect = [
        {"values": [{"key": "PROJ", "id": "1"}]},  # 1. get_all_projects
        {"fields": {"issuelinks": []}},  # 2. current ticket issue links
        {  # 3. search/jql
            "issues": [
                {
                    "id": "1",
                    "key": "PROJ-200",
                    "fields": {
                        "summary": "Issue 200",
                        "status": {"name": "Open"},
                        "priority": {"name": "Low"},
                        "issuetype": {"name": "Bug"},
                    }
                }
            ]
        }
    ]
    res_search = await client.search_linkable_issues(query="", current_issue_key="PROJ-101")
    assert res_search["success"] is True
    assert len(res_search["issues"]) == 1


@pytest.mark.asyncio
async def test_search_linkable_issues_filters_existing_restricted_and_sorts(client):
    client.get_all_projects = AsyncMock(return_value={
        "success": True,
        "data": [
            {"id": "1", "key": "PROJ"},
            {"id": "2", "key": "CORE"},
            {"id": "3", "key": "SERVICE"},
        ],
    })

    async def request(method, endpoint, **kwargs):
        if endpoint == "/rest/api/3/issue/PROJ-1":
            return {"fields": {"issuelinks": [
                {"outwardIssue": {"key": "CORE-100"}},
                {"inwardIssue": {"key": "PROJ-2"}},
            ]}}
        if endpoint.startswith("/rest/api/3/issue/picker?"):
            return {"sections": [{"issues": [
                {"id": 1, "key": "CORE-10", "summaryText": "Ten"},
                {"id": 2, "key": "CORE-2", "summary": "Two"},
                {"id": 3, "key": "CORE-10", "summary": "Duplicate"},
                {"id": 4, "key": "CORE-100", "summary": "Already linked"},
                {"id": 5, "key": "PROJ-1", "summary": "Current issue"},
                {"id": 6, "key": "CORE-3", "summary": "Restricted"},
            ]}]}
        if endpoint == "/rest/api/3/search/jql":
            return {"issues": [
                {"id": "10", "key": "CORE-10", "fields": {
                    "summary": "Ten full", "issuetype": {"name": "Bug"},
                    "status": {"name": "Open"}, "priority": {"name": "High"},
                }},
                {"id": "3", "key": "CORE-3", "fields": {
                    "summary": "Hidden", "labels": ["restricted_org"],
                }},
            ]}
        return {}

    client._make_request.side_effect = request
    with patch("utils.jira_client.RESTRICTED_LABEL", "restricted_org"):
        result = await client.search_linkable_issues(
            query="https://jira.example/browse/CORE-1",
            current_issue_key="PROJ-1",
            project_key="2",
            limit=10,
            exclude_restricted=True,
        )

    assert result["success"] is True
    assert [issue["key"] for issue in result["issues"]] == ["CORE-10", "CORE-2"]
    assert result["issues"][0]["summary"] == "Ten full"
    assert result["issues"][1]["summary"] == "Two"
    picker_call = next(call for call in client._make_request.call_args_list if "issue/picker?" in call.args[1])
    assert "query=CORE-1" in picker_call.args[1]
    assert "project%20%3D%20%22CORE%22" in picker_call.args[1]


@pytest.mark.asyncio
async def test_search_linkable_issues_handles_missing_projects_and_picker_errors(client):
    client.get_all_projects = AsyncMock(return_value={"success": True, "data": []})
    assert await client.search_linkable_issues("CORE") == {
        "success": True,
        "issues": [],
        "total": 0,
    }

    client.get_all_projects.return_value = {
        "success": True,
        "data": [{"id": "1", "key": "PROJ"}],
    }
    disallowed = await client.search_linkable_issues("CORE", project_key="SERVICE")
    assert disallowed == {"success": True, "issues": [], "total": 0}
    client._make_request.return_value = {"error": "picker unavailable"}
    failed = await client.search_linkable_issues("CORE")
    assert failed == {"success": False, "error": "picker unavailable", "issues": []}


# ============================================================================
# Extended Coverage: Linked Issues, Forms, Metadata, Streaming Attachments
# ============================================================================

import tempfile
import os
import httpx


@pytest.mark.asyncio
async def test_get_linked_issues_detailed(client, monkeypatch):
    from config.settings import settings
    monkeypatch.setattr(settings, "JIRA_SITEID_CUSTOM_FIELD", "customfield_10010")
    monkeypatch.setattr(settings, "JIRA_ORGANIZATIONS_CUSTOM_FIELD", "customfield_10001")

    # 1. Error fetching parent issue
    client._make_request.return_value = {"error": "Issue Does Not Exist", "status_code": 404}
    res_err = await client.get_linked_issues("PROJ-999")
    assert res_err["success"] is False
    assert res_err["status_code"] == 404

    # 2. Exclude restricted ticket (RESTRICTED_LABEL is 'restricted_org')
    client._make_request.return_value = {
        "fields": {
            "labels": ["restricted_org"],
            "issuelinks": []
        }
    }
    res_restr = await client.get_linked_issues("PROJ-101", exclude_restricted=True)
    assert res_restr["success"] is False
    assert res_restr["status_code"] == 404

    # 3. Successful resolution of inward and outward links with enrichment
    parent_response = {
        "fields": {
            "labels": ["public"],
            "customfield_10010": ["SITE-A"],
            "customfield_10001": [{"name": "Acme Corp"}],
            "issuelinks": [
                {
                    "type": {"name": "Relates"},
                    "outwardIssue": {"key": "CORE-100"}
                },
                {
                    "type": {"name": "Relates"},
                    "inwardIssue": {"key": "CORE-200"}
                },
                {
                    # Self link ignored
                    "type": {"name": "Relates"},
                    "outwardIssue": {"key": "PROJ-101"}
                }
            ]
        }
    }

    linked_1 = {
        "fields": {
            "summary": "Core issue 100",
            "issuetype": {"name": "Task"},
            "created": "2026-11-01T10:00:00.000Z",
            "status": {"name": "In Progress"},
            "priority": {"name": "Medium"},
            "labels": [],
            "customfield_10010": ["SITE-A"],
            "customfield_10001": [{"name": "Acme Corp"}]
        }
    }

    linked_2 = {
        "error": "Access Denied"  # Handles error gracefully in zip loop
    }

    async def mock_fetch(method, endpoint, **kwargs):
        if "PROJ-101" in endpoint:
            return parent_response
        elif "CORE-100" in endpoint:
            return linked_1
        elif "CORE-200" in endpoint:
            return linked_2
        return {}

    client._make_request.side_effect = mock_fetch
    res_linked = await client.get_linked_issues("PROJ-101", exclude_restricted=False)
    assert res_linked["success"] is True
    assert len(res_linked["linked_issues"]) == 1
    assert res_linked["linked_issues"][0]["jiraId"] == "CORE-100"


@pytest.mark.asyncio
async def test_get_linked_issues_skips_bad_links_and_inherits_parent_metadata(client, monkeypatch):
    import utils.jira_client as jira_client_module

    monkeypatch.setattr(jira_client_module, "SITEID_CUSTOM_FIELD", "customfield_10010")
    monkeypatch.setattr(jira_client_module, "ORGANIZATIONS_CUSTOM_FIELD", "customfield_10001")
    parent = {
        "fields": {
            "customfield_10010": ["SITE-A", "SITE-B"],
            "customfield_10001": [{"name": "Acme"}, "Other"],
            "issuelinks": [
                {"type": {"name": "Blocks"}, "outwardIssue": {"key": "PROJ-8"}},
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "PROJ-1"}},
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "CORE-9"}},
                {"type": {"name": "Relates"}, "inwardIssue": {"key": "CORE-10"}},
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "CORE-11"}},
                {"type": {"name": "Relates"}, "outwardIssue": {}},
            ],
        }
    }

    async def request(_method, endpoint, **_kwargs):
        if endpoint.endswith("/PROJ-1"):
            return parent
        if endpoint.endswith("/CORE-9"):
            return {
                "fields": {
                    "summary": "Linked issue",
                    "created": "2026-01-02T03:04:05Z",
                    "issuetype": {"name": "Task"},
                    "status": {"name": "Open"},
                    "priority": {"name": "High"},
                    "labels": [],
                }
            }
        if endpoint.endswith("/CORE-10"):
            raise RuntimeError("linked issue unavailable")
        return {"error": "linked issue forbidden"}

    client._make_request.side_effect = request
    result = await client.get_linked_issues("PROJ-1")

    assert result["success"] is True
    assert result["total"] == 1
    linked = result["linked_issues"][0]
    assert linked["siteId"] == "SITE-A, SITE-B"
    assert linked["organization"] == "Acme, Other"
    assert linked["dateCreated"] == "2026-01-02"
    assert linked["linkType"] == "Relates"


@pytest.mark.asyncio
async def test_get_all_linked_issues_detailed(client, monkeypatch):
    from config.settings import settings
    monkeypatch.setattr(settings, "JIRA_SITEID_CUSTOM_FIELD", "customfield_10010")
    monkeypatch.setattr(settings, "JIRA_ORGANIZATIONS_CUSTOM_FIELD", "customfield_10001")

    # 1. Empty clean sites filter returns early
    res_empty_sites = await client.get_all_linked_issues(site_ids=[""])
    assert res_empty_sites["success"] is True
    assert res_empty_sites["total"] == 0

    # 2. Pagination through parent tickets with links
    page_1 = {
        "nextPageToken": "token-page-2",
        "issues": [
            {
                "key": "PROJ-10",
                "fields": {
                    "labels": [],
                    "customfield_10010": ["SITE-1"],
                    "customfield_10001": [{"name": "Org 1"}],
                    "issuelinks": [
                        {
                            "type": {"name": "Relates"},
                            "outwardIssue": {"key": "CORE-1"}
                        }
                    ]
                }
            }
        ]
    }
    page_2 = {
        "issues": [
            {
                "key": "PROJ-20",
                "fields": {
                    "labels": [],
                    "customfield_10010": "SITE-2",
                    "customfield_10001": "Org 2",
                    "issuelinks": []
                }
            }
        ]
    }

    linked_issue_data = {
        "key": "CORE-1",
        "fields": {
            "summary": "Core 1 summary",
            "issuetype": {"name": "Bug"},
            "created": "2026-11-01T00:00:00.000Z",
            "status": {"name": "Open"},
            "priority": {"name": "High"},
            "labels": []
        }
    }

    call_count = 0
    async def mock_req(method, endpoint, **kwargs):
        nonlocal call_count
        jql = kwargs.get("json_data", {}).get("jql", "")
        if "key IN" in jql:
            return {"issues": [linked_issue_data]}
        if "search" in endpoint:
            call_count += 1
            if call_count == 1:
                return page_1
            return page_2
        return {}

    client._make_request.side_effect = mock_req
    res_all = await client.get_all_linked_issues(
        projects=["PROJ"],
        site_ids=["SITE-1", "SITE-2"],
        exclude_restricted=True
    )
    assert res_all["success"] is True
    assert len(res_all["linked_issues"]) == 1
    assert res_all["linked_issues"][0]["jiraId"] == "CORE-1"
    assert res_all["linked_issues"][0]["supportRequestId"] == "PROJ-10"


@pytest.mark.asyncio
async def test_get_all_linked_issues_stops_repeated_page_token(client, monkeypatch):
    from config.settings import settings
    monkeypatch.setattr(settings, "JIRA_SITEID_CUSTOM_FIELD", "customfield_site")
    monkeypatch.setattr(settings, "JIRA_ORGANIZATIONS_CUSTOM_FIELD", "customfield_orgs")
    monkeypatch.setattr("utils.jira_client.SITEID_CUSTOM_FIELD", "customfield_site")
    monkeypatch.setattr("utils.jira_client.ORGANIZATIONS_CUSTOM_FIELD", "customfield_orgs")

    parent = {
        "key": "PROJ-40",
        "fields": {
            "labels": [],
            "customfield_site": ["SITE-40", "SITE-41"],
            "customfield_orgs": "Example Org",
            "issuelinks": [{
                "type": {"name": "Relates"},
                "outwardIssue": {"key": "CORE-40"},
            }],
        },
    }

    async def request(method, endpoint, **kwargs):
        body = kwargs.get("json_data", {})
        if body.get("jql", "").startswith("project IN"):
            return {"issues": [parent], "nextPageToken": "same-token"}
        if "key IN" in body.get("jql", ""):
            return {"issues": [{"key": "CORE-40", "fields": {
                "summary": "Linked issue",
                "created": "2026-11-17T00:00:00Z",
                "labels": [],
            }}]}
        return {}

    client._make_request.side_effect = request
    result = await client.get_all_linked_issues(projects="PROJ", site_ids=["site-41"])

    assert result["success"] is True
    assert result["total"] == 1
    row = result["linked_issues"][0]
    assert row["siteId"] == "SITE-41"
    assert row["organization"] == "Example Org"
    assert row["supportRequestNumber"] == "40"
    assert row["dateCreated"] == "2026-11-17"
    parent_calls = [
        call for call in client._make_request.call_args_list
        if call.kwargs.get("json_data", {}).get("jql", "").startswith("project IN")
    ]
    assert len(parent_calls) == 2
    assert parent_calls[1].kwargs["json_data"]["nextPageToken"] == "same-token"


@pytest.mark.asyncio
async def test_get_all_linked_issues_start_at_pagination_and_empty_responses(client, monkeypatch):
    import utils.jira_client as jira_client_module

    monkeypatch.setattr(jira_client_module, "SITEID_CUSTOM_FIELD", "customfield_site")
    monkeypatch.setattr(jira_client_module, "ORGANIZATIONS_CUSTOM_FIELD", "customfield_orgs")
    parent_one = {
        "key": "PROJ-50",
        "fields": {
            "customfield_site": ["SITE-50"],
            "customfield_orgs": [{"name": "Org One"}, "Org Two"],
            "issuelinks": [{
                "type": {"name": "Relates"},
                "outwardIssue": {"key": "CORE-50"},
            }],
        },
    }
    parent_two = {
        "key": "PROJ-51",
        "fields": {
            "customfield_site": "SITE-51",
            "customfield_orgs": "Org Three",
            "issuelinks": [{
                "type": {"name": "Relates"},
                "inwardIssue": {"key": "CORE-50"},
            }],
        },
    }
    detail = {
        "issues": [{
            "key": "CORE-50",
            "fields": {
                "summary": "Shared issue",
                "labels": [],
                "created": "2026-04-05T00:00:00Z",
            },
        }],
    }
    client._make_request.side_effect = [
        {"issues": [parent_one], "isLast": False, "total": 2},
        {"issues": [parent_two], "isLast": True, "total": 2},
        detail,
    ]
    result = await client.get_all_linked_issues(projects="PROJ")

    assert result["total"] == 2
    assert client._make_request.await_args_list[1].kwargs["json_data"]["startAt"] == 1
    assert {row["siteId"] for row in result["linked_issues"]} == {"SITE-50", "SITE-51"}
    assert {row["organization"] for row in result["linked_issues"]} == {
        "Org One, Org Two",
        "Org Three",
    }

    client._make_request.side_effect = None
    client._make_request.return_value = {"error": "Jira unavailable"}
    assert await client.get_all_linked_issues(projects="PROJ") == {
        "success": False,
        "error": "Jira unavailable",
    }

    client._make_request.return_value = []
    empty = await client.get_all_linked_issues(projects="PROJ")
    assert empty == {"success": True, "linked_issues": [], "total": 0}


@pytest.mark.asyncio
async def test_get_linked_issues_skips_portal_pairs_and_restricted_targets(client, monkeypatch):
    from config.settings import settings
    monkeypatch.setattr(settings, "JIRA_SITEID_CUSTOM_FIELD", "customfield_site")
    monkeypatch.setattr(settings, "JIRA_ORGANIZATIONS_CUSTOM_FIELD", "customfield_orgs")
    monkeypatch.setattr("utils.jira_client.SITEID_CUSTOM_FIELD", "customfield_site")
    monkeypatch.setattr("utils.jira_client.ORGANIZATIONS_CUSTOM_FIELD", "customfield_orgs")
    parent = {"fields": {
        "labels": [],
        "customfield_site": ["SITE-1", "SITE-2"],
        "customfield_orgs": [{"name": "Org One"}, "Org Two"],
        "issuelinks": [
            {"type": {"name": "Relates"}, "outwardIssue": {"key": "UN-20"}},
            {"type": {"name": "Relates"}, "inwardIssue": {"key": "CORE-1"}},
            {"type": {"name": "Blocks"}, "outwardIssue": {"key": "CORE-2"}},
        ],
    }}

    async def request(method, endpoint, **kwargs):
        if endpoint.endswith("/PROJ-1"):
            return parent
        if endpoint.endswith("/CORE-1") or endpoint.endswith("/UN-20"):
            return {"fields": {
                "labels": ["restricted_org"],
                "created": "2026-01-01",
            }}
        return {}

    client._make_request.side_effect = request
    result = await client.get_linked_issues("PROJ-1", exclude_restricted=True)

    assert result == {"success": True, "linked_issues": [], "total": 0}


@pytest.mark.asyncio
async def test_get_jira_metadata_detailed(client, monkeypatch):
    client.get_assignable_users = AsyncMock(return_value=[
        {"displayName": "Alice Admin", "accountId": "acc-alice"}
    ])
    client.get_service_desk_organizations = AsyncMock(return_value={
        "values": [{"id": "1", "name": "MIPS Corp"}]
    })
    client.get_service_desk_request_types = AsyncMock(return_value={
        "success": True,
        "data": [{"id": "104", "name": "Bug Report"}]
    })
    client.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "priority",
                "validValues": [{"name": "High"}, {"name": "Low"}]
            }
        ]
    })
    client.get_custom_field_options = AsyncMock(return_value={
        "success": True,
        "options": [{"id": "opt-1", "value": "Option 1"}]
    })

    client._make_request = AsyncMock(return_value=[
        {"statuses": [{"name": "Open"}, {"name": "In Progress"}]}
    ])

    meta = await client.get_jira_metadata(project_key="PROJ")
    assert "Open" in meta["statuses"]
    assert "1-High" in meta["priorities"]
    assert "Alice Admin:acc-alice" in meta["assignees"]
    assert "MIPS Corp" in meta["organizations"]
    assert "Bug Report" in meta["requestTypes"]


@pytest.mark.asyncio
async def test_upload_attachments_streamed_detailed(client):
    # 1. Empty files returns immediately
    res_empty = await client.upload_attachments_streamed("PROJ-10", [])
    assert res_empty["success"] is True

    # 2. Upload with temp file
    with tempfile.NamedTemporaryFile(delete=False, suffix=".txt") as tf:
        tf.write(b"File upload test content")
        tf_path = tf.name

    try:
        file_meta = [{
            "filename": "upload.txt",
            "tmp_path": tf_path,
            "content_type": "text/plain",
            "size_bytes": 24
        }]

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = [{"id": "att-100", "filename": "upload.txt"}]

        with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp):
            res_up = await client.upload_attachments_streamed("PROJ-10", file_meta)
            assert res_up["success"] is True
            assert len(res_up["data"]) == 1

        # 3. 403 HTML rejection (CDN size limit)
        mock_403 = MagicMock()
        mock_403.status_code = 403
        mock_403.headers = {"content-type": "text/html"}
        mock_403.text = "<html>Forbidden size limit exceeded</html>"

        with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_403):
            res_fail = await client.upload_attachments_streamed("PROJ-10", file_meta)
            assert res_fail["success"] is False
            assert "100 mb" in res_fail["error"].lower()
    finally:
        if os.path.exists(tf_path):
            os.remove(tf_path)


@pytest.mark.asyncio
async def test_upload_attachments_streamed_retries_and_v2_fallback(client):
    with tempfile.NamedTemporaryFile(delete=False, suffix=".txt") as temp_file:
        temp_file.write(b"retry payload")
        temp_path = temp_file.name

    files = [{
        "filename": "retry.txt",
        "tmp_path": temp_path,
        "content_type": "text/plain",
        "size_bytes": 13,
    }]

    def response(status_code, data=None, text=""):
        result = MagicMock()
        result.status_code = status_code
        result.text = text
        result.json.return_value = data
        return result

    try:
        successful_upload = response(200, [{"id": "att-retried"}])
        with patch(
            "httpx.AsyncClient.post",
            new_callable=AsyncMock,
            side_effect=[response(503, text="temporary failure"), successful_upload],
        ) as post, patch("utils.jira_client.asyncio.sleep", new_callable=AsyncMock):
            retried = await client.upload_attachments_streamed("PROJ-11", files)
        assert retried == {"success": True, "data": [{"id": "att-retried"}]}
        assert post.await_count == 2

        with patch(
            "httpx.AsyncClient.post",
            new_callable=AsyncMock,
            side_effect=[
                response(403, text="forbidden"),
                response(201, [{"id": "att-v2"}]),
            ],
        ) as post:
            fallback = await client.upload_attachments_streamed("PROJ-11", files)
        assert fallback == {"success": True, "data": [{"id": "att-v2"}]}
        assert "/rest/api/2/" in post.await_args.args[0]

        with patch(
            "httpx.AsyncClient.post",
            new_callable=AsyncMock,
            return_value=response(429, text="rate limited"),
        ), patch("utils.jira_client.asyncio.sleep", new_callable=AsyncMock):
            rate_limited = await client.upload_attachments_streamed("PROJ-11", files)
        assert rate_limited["success"] is False
        assert rate_limited["status_code"] == 429

        missing_file = [{**files[0], "tmp_path": temp_path + ".missing"}]
        failed = await client.upload_attachments_streamed("PROJ-11", missing_file)
        assert failed["success"] is False
        assert "No such file" in failed["error"]
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


@pytest.mark.asyncio
@pytest.mark.parametrize("status_code", [429, 503])
async def test_upload_attachments_streamed_can_disable_retries_for_inbound_idempotency(client, status_code):
    with tempfile.NamedTemporaryFile(delete=False, suffix=".txt") as temp_file:
        temp_file.write(b"single attempt")
        temp_path = temp_file.name

    files = [{
        "filename": "single.txt",
        "tmp_path": temp_path,
        "content_type": "text/plain",
        "size_bytes": 14,
    }]
    response = MagicMock()
    response.status_code = status_code
    response.text = "temporarily unavailable"

    try:
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=response) as post:
            result = await client.upload_attachments_streamed(
                "PROJ-12",
                files,
                retry_transient=False,
            )
        assert result["success"] is False
        assert result["status_code"] == status_code
        post.assert_awaited_once()
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


@pytest.mark.asyncio
async def test_platform_comment_preserves_rate_limit_status(client):
    with patch.object(client, "_make_request", new_callable=AsyncMock) as request:
        request.side_effect = HTTPException(status_code=429, detail="Rate limited")
        result = await client.add_platform_comment("PROJ-12", {"type": "doc", "content": []})
    assert result["success"] is False
    assert result["status_code"] == 429


@pytest.mark.asyncio
async def test_platform_comment_error_does_not_log_email_content(client, caplog):
    caplog.set_level("DEBUG")
    client._make_request = JiraClient._make_request.__get__(client)
    private_content = "PRIVATE_COMMENT_RESPONSE"
    response = httpx.Response(
        400, text=private_content,
        request=httpx.Request("POST", "https://test.atlassian.net"),
    )
    with patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=response):
        result = await client.add_platform_comment("PROJ-12", {"type": "doc", "content": []})
    assert result["success"] is False
    assert private_content not in caplog.text


@pytest.mark.asyncio
async def test_attach_jsm_temporary_file_streamed_detailed(client):
    with tempfile.NamedTemporaryFile(delete=False, suffix=".png") as tf:
        tf.write(b"\x89PNG\r\n\x1a\n")
        tf_path = tf.name

    try:
        mock_resp = MagicMock()
        mock_resp.status_code = 201
        mock_resp.json.return_value = {"temporaryAttachments": [{"temporaryAttachmentId": "temp-123"}]}

        files = [{
            "filename": "image.png",
            "tmp_path": tf_path,
            "content_type": "image/png",
            "size_bytes": 8
        }]

        with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_resp):
            res = await client.attach_jsm_temporary_file_streamed(
                project_key="PROJ",
                files=files
            )
            assert res["success"] is True
            assert len(res["data"]["temporaryAttachments"]) == 1
    finally:
        if os.path.exists(tf_path):
            os.remove(tf_path)


@pytest.mark.asyncio
async def test_attach_jsm_temporary_file_streamed_retries_and_errors(client):
    with tempfile.NamedTemporaryFile(delete=False, suffix=".png") as temp_file:
        temp_file.write(b"image-bytes")
        temp_path = temp_file.name

    files = [{
        "filename": "image.png",
        "tmp_path": temp_path,
        "content_type": "image/png",
        "size_bytes": 11,
    }]

    def response(status_code, data=None, text=""):
        result = MagicMock()
        result.status_code = status_code
        result.text = text
        result.json.return_value = data
        return result

    try:
        with patch(
            "httpx.AsyncClient.post",
            new_callable=AsyncMock,
            side_effect=[
                response(503, text="retry"),
                response(201, {"temporaryAttachments": [{"temporaryAttachmentId": "temp-2"}]}),
            ],
        ) as post, patch("utils.jira_client.asyncio.sleep", new_callable=AsyncMock):
            retried = await client.attach_jsm_temporary_file_streamed("PROJ", files)
        assert retried["success"] is True
        assert retried["data"]["temporaryAttachments"][0]["temporaryAttachmentId"] == "temp-2"
        assert post.await_count == 2

        with patch(
            "httpx.AsyncClient.post",
            new_callable=AsyncMock,
            return_value=response(413, text="<html>too large</html>"),
        ):
            oversized = await client.attach_jsm_temporary_file_streamed("PROJ", files)
        assert oversized["success"] is False
        assert oversized["status_code"] == 413
        assert "100 MB or less" in oversized["error"]

        with patch(
            "httpx.AsyncClient.post",
            new_callable=AsyncMock,
            return_value=response(429, text="rate limited"),
        ), patch("utils.jira_client.asyncio.sleep", new_callable=AsyncMock):
            busy = await client.attach_jsm_temporary_file_streamed("PROJ", files)
        assert busy["success"] is False
        assert busy["status_code"] == 429
        assert "temporarily busy" in busy["error"]

        failed = await client.attach_jsm_temporary_file_streamed(
            "PROJ", [{**files[0], "tmp_path": temp_path + ".missing"}]
        )
        assert failed["success"] is False
        assert "No such file" in failed["error"]
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


@pytest.mark.asyncio
async def test_jsm_forms_data_and_designs_detailed(client):
    with patch.object(client, "get_cloud_id", return_value="cloud-xyz"):
        # 1. get_jsm_forms_data
        resp_list = MagicMock(status_code=200)
        resp_list.json.return_value = [{"id": "form-1", "name": "Intake Form"}]

        resp_detail = MagicMock(status_code=200)
        resp_detail.json.return_value = {
            "id": "form-1",
            "name": "Intake Form",
            "design": {"questions": {"1": {"label": "Question 1"}}},
            "state": {"answers": {"1": {"text": "Answer 1"}}}
        }

        async def mock_execute(*args, **kwargs):
            url = kwargs.get("url") or args[0] if args else ""
            if "form/form-1" in str(url) or "form/form-1" in str(kwargs):
                return resp_detail
            return resp_list

        with patch.object(client, "_execute_with_retry", side_effect=mock_execute):
            data = await client.get_jsm_forms_data("PROJ-10")
            assert data is not None
            assert "Question 1" in data
            assert data["Question 1"] == "Answer 1"

        # 2. get_jsm_request_type_form_design
        resp_design = MagicMock(status_code=200)
        resp_design.json.return_value = {"design": {"questions": {"q1": "Details"}}}

        with patch.object(client, "_execute_with_retry", return_value=resp_design):
            design = await client.get_jsm_request_type_form_design(request_type_id="101", form_id="form-1")
            assert design is not None
            assert "questions" in design

        # 3. submit_jsm_form
        resp_list_attached = MagicMock(status_code=200)
        resp_list_attached.json.return_value = [{"id": "form-1"}]
        resp_submit = MagicMock(status_code=200)
        resp_submit.text = "OK"

        with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=resp_list_attached), \
             patch("httpx.AsyncClient.put", new_callable=AsyncMock, return_value=resp_submit):
            sub_res = await client.submit_jsm_form("PROJ-10", {"answers": {}}, request_type_id="101")
            assert sub_res is True


@pytest.mark.asyncio
async def test_get_jsm_forms_data_skips_unavailable_forms_and_flattens_answer_types(client):
    forms = MagicMock(status_code=200)
    forms.json.return_value = [{"name": "No ID"}, {"id": "unavailable"}, {"id": "form-2"}]
    unavailable = MagicMock(status_code=503)
    detail = MagicMock(status_code=200)
    detail.json.return_value = {
        "design": {
            "questions": {
                "name": {"label": "Name", "description": "Full name"},
                "date": {"description": "Start date"},
                "count": {"label": "Count"},
                "choice-list": {"label": "Platforms", "choices": [{"id": "a", "label": "Alpha"}]},
                "choice-one": {"label": "Region", "choices": [{"id": "west", "label": "West"}]},
                "rich": {"label": "Rich text"},
                "unlabeled": {},
            },
        },
        "state": {
            "answers": {
                "name": {"text": "Ada"},
                "date": {"date": "2026-11-17"},
                "count": {"number": 3},
                "choice-list": {"choices": ["a", "b"]},
                "choice-one": {"choices": "west"},
                "rich": {"adf": {"type": "doc", "content": [
                    {"type": "paragraph", "content": [{"type": "text", "text": "Long answer"}]}
                ]}},
                "unlabeled": {"text": "ignored"},
            },
        },
    }

    with patch.object(client, "get_cloud_id", return_value="cloud-xyz"), \
         patch.object(client, "_execute_with_retry", new_callable=AsyncMock, side_effect=[forms, unavailable, detail]):
        data = await client.get_jsm_forms_data("PROJ-50")

    assert data == {
        "[Name] Full name": "Ada",
        "Start date": "2026-11-17",
        "Count": 3,
        "Platforms": "Alpha, b",
        "Region": "West",
        "Rich text": "Long answer",
    }


@pytest.mark.asyncio
async def test_get_jsm_request_type_form_id_uses_project_fallback(client):
    def response(status_code, data):
        result = MagicMock(status_code=status_code)
        result.json.return_value = data
        return result

    with patch.object(client, "get_cloud_id", return_value="cloud-xyz"), \
         patch.object(
             client,
             "_execute_with_retry",
             new_callable=AsyncMock,
             side_effect=[response(404, {}), response(200, [{"name": "Support", "formId": "form-legacy"}])],
         ):
        discovered = await client.get_jsm_request_type_form_id("101")
    assert discovered == "form-legacy"

    with patch.object(client, "get_cloud_id", return_value=None):
        assert await client.get_jsm_request_type_form_id("101") is None

    with patch.object(client, "get_cloud_id", return_value="cloud-xyz"), \
         patch.object(
             client,
             "_execute_with_retry",
             new_callable=AsyncMock,
             side_effect=[response(500, {}), response(200, [])],
         ):
        assert await client.get_jsm_request_type_form_id("101") is None


@pytest.mark.asyncio
async def test_unlink_issue_by_keys_detailed(client):
    # Links with inward and outward issues
    client._make_request = AsyncMock(side_effect=[
        {
            "fields": {
                "issuelinks": [
                    {
                        "id": "link-999",
                        "type": {"name": "Relates"},
                        "outwardIssue": {"key": "PROJ-20"}
                    }
                ]
            }
        },
        {} # DELETE link response
    ])

    client.delete_issue_link = AsyncMock(return_value={"success": True})
    res = await client.unlink_issue_by_keys("10", "20")
    assert res["success"] is True


@pytest.mark.asyncio
async def test_unlink_issue_by_keys_auth_fallback_reverse_lookup_and_errors(client):
    client.delete_issue_link = AsyncMock(return_value={"success": True})

    client._make_request = AsyncMock(side_effect=[
        {"error": "OAuth lookup failed"},
        {"fields": {"issuelinks": [{
            "id": "link-inward",
            "inwardIssue": {"key": "PROJ-20"},
        }]}},
    ])
    first_side = await client.unlink_issue_by_keys("10", "ticket_20")
    assert first_side["success"] is True
    client.delete_issue_link.assert_awaited_once_with("link-inward")
    assert client._make_request.await_args_list[1].kwargs["force_basic"] is True

    client._make_request = AsyncMock(side_effect=[
        {"fields": {"issuelinks": []}},
        {"error": "OAuth lookup failed"},
        {"fields": {"issuelinks": [{
            "id": "link-reverse",
            "outwardIssue": {"key": "PROJ-10"},
        }]}},
    ])
    reverse_side = await client.unlink_issue_by_keys("10", "20")
    assert reverse_side["success"] is True
    client.delete_issue_link.assert_awaited_with("link-reverse")

    client._make_request = AsyncMock(return_value={"fields": {"issuelinks": []}})
    not_found = await client.unlink_issue_by_keys("PROJ-10", "PROJ-20")
    assert not_found["success"] is False
    assert "No active link" in not_found["error"]

    client._make_request = AsyncMock(side_effect=RuntimeError("Jira offline"))
    failed_request = await client.unlink_issue_by_keys("PROJ-10", "PROJ-20")
    assert failed_request == {"success": False, "error": "Jira offline"}


@pytest.mark.asyncio
async def test_media_and_attachments_helpers(client):
    client._media_id_cache.clear()

    # get_media_id_from_attachment
    mock_redir = MagicMock(
        status_code=303,
        headers={"Location": "https://api.media.atlassian.com/file/12345678-1234-1234-1234-123456789abc/binary"}
    )
    with patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=mock_redir):
        media_id = await client.get_media_id_from_attachment("att-100")
        assert media_id == "12345678-1234-1234-1234-123456789abc"

    # get_attachment_content
    mock_resp = MagicMock(status_code=200, content=b"Binary file payload", headers={"Content-Type": "text/plain"})
    with patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=mock_resp):
        content, ctype = await client.get_attachment_content("100")
        assert content == b"Binary file payload"
        assert ctype == "text/plain"


# ============================================================================
# Extended Additional Tests for utils/jira_client.py
# ============================================================================

import json
from config.constants import (
    INTERNAL_CC_CUSTOM_FIELD,
    PRODUCT_L1_CUSTOM_FIELD,
    INTERNAL_PRIORITY_CUSTOM_FIELD,
    EMAIL_LIST_CUSTOM_FIELD,
    TRACKING_NUMBER_CUSTOM_FIELD,
    ORGANIZATIONS_CUSTOM_FIELD,
    RESTRICTED_LABEL,
    CASE_NUMBER_CUSTOM_FIELD,
    CASE_CLOSED_DATE_CUSTOM_FIELD,
    SITEID_CUSTOM_FIELD,
    SUPPORT_REQUEST_TYPE_CUSTOM_FIELD,
    REQUEST_TYPE_CUSTOM_FIELD,
    EVAL_PRODUCT_CUSTOM_FIELD,
)
from utils.jira_client import (
    normalize_field, _parse_emails, get_field_changes, get_jira_priorty_options,
    MentionUserIdParser, fetch_mention_user_ids, UpdateTicketRequest, ParticipantManagement,
    _first_paragraph_text, parse_imported_comment_timestamp, extract_imported_comment_metadata,
    extract_starling_comment_author, extract_starling_comment_author_name,
    build_starling_comment_author_paragraph, ensure_starling_comment_author_header,
    is_relates_link, is_portal_or_un_ticket
)
from fastapi import HTTPException
import httpx
import asyncio


def test_client_init_and_retry_exhaustion(monkeypatch):
    monkeypatch.setattr(settings, "JSM_BASE_URL", None)
    monkeypatch.setattr(settings, "JIRA_BASE_URL", None)
    with pytest.raises(ValueError, match="JIRA configuration incomplete"):
        JiraClient()

    monkeypatch.setattr(settings, "JIRA_BASE_URL", "https://test.atlassian.net")
    monkeypatch.setattr(settings, "JIRA_API_TOKEN", "token")
    monkeypatch.setattr(settings, "JIRA_EMAIL", "u@mips.com")
    monkeypatch.setattr(settings, "JIRA_ORGANIZATIONS_CUSTOM_FIELD", None)
    with pytest.raises(ValueError, match="Custom fields configuration incomplete"):
        JiraClient()


@pytest.mark.asyncio
async def test_execute_with_retry_429_exhaustion(client):
    mock_resp_429 = MagicMock(status_code=429)
    mock_http_client = MagicMock()
    mock_http_client.request = AsyncMock(return_value=mock_resp_429)

    with patch("asyncio.sleep", new_callable=AsyncMock) as mock_sleep:
        res = await client._execute_with_retry(mock_http_client, "GET", "https://test.com")
        assert res.status_code == 429
        assert mock_sleep.call_count == 3


def test_comment_helpers_and_is_relates():
    assert _first_paragraph_text({"body": "not-a-dict"}) is None
    assert _first_paragraph_text({"body": {"content": []}}) is None
    assert _first_paragraph_text({"body": {"content": [{"type": "heading"}]}}) is None
    assert _first_paragraph_text({"body": {"content": [{"type": "paragraph", "content": []}]}}) is None
    assert _first_paragraph_text({"body": {"content": [{"type": "paragraph", "content": [{"type": "image"}]}]}}) is None
    assert _first_paragraph_text({"body": {"content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hello world"}]}]}}) == "Hello world"

    assert parse_imported_comment_timestamp(None) is None
    assert parse_imported_comment_timestamp("") is None
    assert parse_imported_comment_timestamp("not-a-date") is None
    assert parse_imported_comment_timestamp("9/16/2026, 3:12:57 AM") == "2026-09-16T03:12:57"

    assert extract_imported_comment_metadata({}) is None
    assert extract_imported_comment_metadata({"body": {"content": [{"type": "paragraph", "content": [{"type": "text", "text": "#Author; #"}]}]}}) is None
    imported_with_email = extract_imported_comment_metadata({"body": {"content": [{"type": "paragraph", "content": [{"type": "text", "text": "#Jane Doe (jane@test.com);9/16/2026, 3:12:57 AM#"}]}]}})
    assert imported_with_email["author"] == "Jane Doe"
    assert imported_with_email["authorEmail"] == "jane@test.com"

    imported_no_email = extract_imported_comment_metadata({"body": {"content": [{"type": "paragraph", "content": [{"type": "text", "text": "#Jane Doe;9/16/2026, 3:12:57 AM#"}]}]}})
    assert imported_no_email["author"] == "Jane Doe"
    assert imported_no_email["authorEmail"] is None

    assert extract_starling_comment_author({"body": {}}) == (None, None)
    assert extract_starling_comment_author({"body": {"content": [{"type": "paragraph", "content": [{"type": "text", "text": "Normal text"}]}]}}) == (None, None)
    auth, em = extract_starling_comment_author({"body": {"content": [{"type": "paragraph", "content": [{"type": "text", "text": "John Doe (john@test.com) commented:"}]}]}})
    assert auth == "John Doe"
    assert em == "john@test.com"
    auth_simple, _ = extract_starling_comment_author({"body": {"content": [{"type": "paragraph", "content": [{"type": "text", "text": "John Doe commented:"}]}]}})
    assert auth_simple == "John Doe"
    assert extract_starling_comment_author_name({"body": {"content": [{"type": "paragraph", "content": [{"type": "text", "text": "John Doe commented:"}]}]}}) == "John Doe"

    p1 = build_starling_comment_author_paragraph("Alice", "alice@test.com")
    assert "Alice (alice@test.com)" in p1["content"][0]["text"]
    p2 = build_starling_comment_author_paragraph("Alice", None)
    assert p2["content"][0]["text"] == "Alice commented:"

    assert ensure_starling_comment_author_header("not-dict", "Bob") == "not-dict"
    adf_with_old = {"content": [{"type": "paragraph", "content": [{"type": "text", "text": "Old commented:"}]}]}
    ensured = ensure_starling_comment_author_header(adf_with_old, "New", "new@test.com")
    assert "New (new@test.com)" in ensured["content"][0]["content"][0]["text"]

    assert is_relates_link("not-dict") is False
    assert is_relates_link({"type": "not-dict"}) is False
    assert is_relates_link({"type": {"name": "Relates"}}) is True
    assert is_relates_link({"type": {"inward": "relates to"}}) is True
    assert is_relates_link({"type": {"outward": "related to"}}) is True
    assert is_relates_link({"type": {"name": "Cloners"}}) is False

    assert is_portal_or_un_ticket(None) is False
    assert is_portal_or_un_ticket("12345") is True
    assert is_portal_or_un_ticket("UN-99") is True
    assert is_portal_or_un_ticket("OTHER-10") is False


def test_normalize_field_and_parse_emails(monkeypatch):
    monkeypatch.setattr("utils.jira_client.INTERNAL_CC_CUSTOM_FIELD", "customfield_10181")
    monkeypatch.setattr("utils.jira_client.INTERNAL_PRIORITY_CUSTOM_FIELD", "customfield_10387")
    monkeypatch.setattr("utils.jira_client.PRODUCT_L1_CUSTOM_FIELD", "customfield_10288")
    p_opt = {"1": "High"}
    p_lbl = {"High": "1"}
    ip_opt = {"10": "P1"}
    ip_lbl = {"P1": "10"}
    prod_opt = {"100": {"label": "Prod A", "children": [{"200": "Sub A"}]}}
    prod_lbl = {"Prod A": {"value": "100", "children": [{"Sub A": "200"}]}}

    # None
    assert normalize_field("any", None, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) is None

    # INTERNAL_CC_CUSTOM_FIELD list
    cc_field = "customfield_10181"
    cc_list = [{"displayName": "User A", "accountId": "acc-1"}, "User B"]
    assert normalize_field(cc_field, cc_list, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == ["User A", "User B"]
    assert normalize_field(cc_field, cc_list, False, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == ["User B", "acc-1"]

    # Assignee dict
    ass_dict = {"accountId": "acc-9", "displayName": "Bob"}
    assert normalize_field("assignee", ass_dict, False, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "acc-9"
    assert normalize_field("assignee", ass_dict, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "Bob"

    # Priority dict
    pri_dict = {"id": "1"}
    assert normalize_field("priority", pri_dict, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "High"
    assert normalize_field("priority", pri_dict, False, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "1"

    # internalPriority
    ip_field = "customfield_10387"
    assert normalize_field(ip_field, {"id": "10"}, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "P1"
    assert normalize_field(ip_field, {"id": "10"}, False, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "10"

    # PRODUCT_L1_CUSTOM_FIELD dict
    p1_field = "customfield_10288"
    assert normalize_field(p1_field, {"id": "100"}, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == {"label": "Prod A", "children": [{"200": "Sub A"}]}
    assert normalize_field(p1_field, {"id": "100"}, False, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "100"

    # status
    assert normalize_field("status", {"name": "Closed"}, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "Closed"

    # reporter
    rep_dict = {"emailAddress": "rep@mips.com", "accountId": "rep-acc"}
    assert normalize_field("reporter", rep_dict, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "rep@mips.com"
    assert normalize_field("reporter", rep_dict, False, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "rep-acc"

    # description ADF
    adf_desc = {
        "type": "doc",
        "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": "Details here"}]},
            {"type": "media", "attrs": {"id": "media-1"}}
        ]
    }
    assert normalize_field("description", adf_desc, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "Details here"
    assert "media:media-1" in normalize_field("description", adf_desc, False, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl)

    # file dict
    assert normalize_field("file", {"filename": "pic.jpg"}, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "pic.jpg"

    # fallback dict
    assert normalize_field("custom", {"value": "opt-val"}, True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "opt-val"

    # list
    assert normalize_field("labels", ["zebra", "apple"], True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == ["apple", "zebra"]

    # scalar
    assert normalize_field("summary", "Test summary", True, p_opt, ip_opt, ip_lbl, prod_opt, prod_lbl) == "Test summary"

    # _parse_emails
    assert _parse_emails(None) == []
    assert _parse_emails(12345) == []
    assert _parse_emails([" a@test.com ", "", "B@TEST.COM "]) == ["a@test.com", "b@test.com"]
    assert _parse_emails(" a@test.com, b@test.com ") == ["a@test.com", "b@test.com"]


@pytest.mark.asyncio
async def test_get_field_changes_and_options(monkeypatch):
    monkeypatch.setattr("utils.jira_client.EMAIL_LIST_CUSTOM_FIELD", "customfield_10291")
    monkeypatch.setattr("utils.jira_client.TRACKING_NUMBER_CUSTOM_FIELD", "customfield_10292")
    monkeypatch.setattr("utils.jira_client.PRODUCT_L1_CUSTOM_FIELD", "customfield_10288")
    monkeypatch.setattr("utils.jira_client.INTERNAL_PRIORITY_CUSTOM_FIELD", "customfield_10289")
    monkeypatch.setattr("utils.jira_client.INTERNAL_CC_CUSTOM_FIELD", "customfield_10290")

    p_opt = {"1": "High"}
    p_lbl = {"High": "1"}
    ip_opt = {"10": "P1"}
    ip_lbl = {"P1": "10"}
    prod_opt = {"100": {"label": "Prod A", "children": [{"200": "Sub A"}]}}
    prod_lbl = {"Prod A": {"value": "100", "children": [{"Sub A": "200"}]}}

    mock_client = MagicMock()
    mock_client.get_user_account_type = AsyncMock(return_value={"displayName": "Watcher User"})

    old_fields = {
        "watchers": [{"accountId": "acc-old"}],
        "productL1": "Prod A",
        "productL2": "Sub A",
        "internalPriority": "P1",
        "priority": "High",
        "assigneeAccountId": "old-assignee",
        "assignee": "Old Assignee",
        "emailList": ["old@test.com"],
        "trackingNumber": "TRK-100",
        "file": {"filename": "old.png"},
        "summary": "Old Summary"
    }

    p1_key = "customfield_10288"
    ip_key = "customfield_10289"
    cc_key = "customfield_10290"
    em_key = "customfield_10291"
    trk_key = "customfield_10292"

    req = UpdateTicketRequest(
        watchers=ParticipantManagement(add=["acc-new"], remove=["acc-old"]),
        fields={
            p1_key: {"id": "100", "child": {"id": "200"}},
            ip_key: {"id": "10"},
            "priority": {"id": "1"},
            "assignee": {"accountId": "new-assignee", "displayName": "New Assignee"},
            cc_key: ["ignored"],
            em_key: "new@test.com, old@test.com",
            trk_key: "TRK-200",
            "file": {"filename": "new.png"},
            "summary": "New Summary"
        }
    )

    with patch("utils.jira_client.get_jira_client", return_value=mock_client):
        changes = await get_field_changes(old_fields, req, p_opt, p_lbl, ip_opt, ip_lbl, prod_opt, prod_lbl)
        fields_changed = {c["field"] for c in changes}
        assert "Watchers" in fields_changed
        assert "assignee" in fields_changed
        assert "Email List" in fields_changed
        assert "summary" in fields_changed


@pytest.mark.asyncio
async def test_get_jira_priority_options(client, monkeypatch):
    monkeypatch.setattr("utils.jira_client.INTERNAL_PRIORITY_CUSTOM_FIELD", "customfield_10387")
    monkeypatch.setattr("utils.jira_client.PRODUCT_L1_CUSTOM_FIELD", "customfield_10288")
    client.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {"fieldId": "priority", "validValues": [{"value": "1", "label": "High"}]},
            {"fieldId": "customfield_10387", "validValues": [{"value": "10", "label": "P1"}]},
            {
                "fieldId": "customfield_10288",
                "validValues": [
                    {"value": "100", "label": "Prod A", "children": [{"value": "200", "label": "Sub A"}]}
                ]
            }
        ]
    })
    res = await get_jira_priorty_options(client)
    p_opt, ip_opt, p_lbl, ip_lbl, prod_opt, prod_lbl = res
    assert p_opt["1"] == "High"
    assert ip_opt["10"] == "P1"
    assert prod_opt["100"]["label"] == "Prod A"

    # Test empty fields response
    client.get_service_desk_request_type_fields = AsyncMock(return_value=None)
    res_empty = await get_jira_priorty_options(client)
    assert res_empty[0] == {}


def test_mention_parsers():
    assert fetch_mention_user_ids(None) == []
    assert fetch_mention_user_ids("") == []

    adf_text = json.dumps({
        "type": "doc",
        "content": [
            {"type": "mention", "attrs": {"id": "usr-1"}},
            {"type": "paragraph", "content": [{"type": "mention", "attrs": {"id": "usr-2"}}]}
        ]
    })
    assert fetch_mention_user_ids(adf_text) == ["usr-1", "usr-2"]

    html_text = '<p>Hello <span class="mention-pill" data-user-id="usr-html">User</span> and <span>Other</span></p>'
    assert fetch_mention_user_ids(html_text) == ["usr-html"]


@pytest.mark.asyncio
async def test_get_ticket_by_key_comprehensive(client, monkeypatch):
    monkeypatch.setattr("utils.jira_client.INTERNAL_CC_CUSTOM_FIELD", "customfield_10181")
    monkeypatch.setattr("utils.jira_client.PRODUCT_L1_CUSTOM_FIELD", "customfield_10288")
    monkeypatch.setattr("utils.jira_client.INTERNAL_PRIORITY_CUSTOM_FIELD", "customfield_10387")
    monkeypatch.setattr("utils.jira_client.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10002")
    monkeypatch.setattr("utils.jira_client.EVAL_PRODUCT_CUSTOM_FIELD", "customfield_10354")
    monkeypatch.setattr("utils.jira_client.SUPPORT_REQUEST_TYPE_CUSTOM_FIELD", "customfield_10321")
    monkeypatch.setattr("utils.jira_client.REQUEST_TYPE_CUSTOM_FIELD", "customfield_10010")
    monkeypatch.setattr("utils.jira_client.CASE_NUMBER_CUSTOM_FIELD", "customfield_10651")
    monkeypatch.setattr("utils.jira_client.SITEID_CUSTOM_FIELD", "customfield_10552")

    # Error response
    client._make_request = AsyncMock(return_value={"error": "Issue not found"})
    assert await client.get_ticket_by_key("PROJ-999") is None

    # Full success with lists & dicts
    client._make_request = AsyncMock(return_value={
        "id": "10001",
        "key": "PROJ-10",
        "fields": {
            "summary": "Detailed Issue",
            "description": "Details ADF",
            "status": {"name": "In Progress"},
            "priority": {"name": "High"},
            "issuetype": {"name": "Bug"},
            "created": "2026-11-05T00:00:00.000Z",
            "updated": "2026-11-05T01:00:00.000Z",
            "assignee": {"displayName": "Dev User", "emailAddress": "dev@mips.com"},
            "reporter": {"displayName": "Customer User", "emailAddress": "cust@mips.com", "accountId": "acc-cust"},
            "comment": {"comments": [{"id": "c-1"}]},
            "customfield_10002": [{"id": "org-1", "name": "Global Corp"}],
            "customfield_10181": [{"displayName": "CC User", "emailAddress": "cc@mips.com", "accountId": "acc-cc"}],
            "customfield_10288": {"value": "L1", "child": {"value": "L2"}},
            "customfield_10387": {"value": "P2"},
            "customfield_10354": {"value": "Eval Prod"},
            "customfield_10321": {"value": "General"},
            "customfield_10010": {"requestType": {"name": "Support", "id": "rt-10"}},
            "customfield_10651": "CASE-1234",
            "customfield_10552": "SITE-50"
        }
    })
    res = await client.get_ticket_by_key("PROJ-10")
    assert res is not None
    assert res["issueKey"] == "PROJ-10"
    assert res["assignee"]["displayName"] == "Dev User"
    assert res["reporter"]["accountId"] == "acc-cust"
    assert len(res["internalCc"]) == 1
    assert res["productL1"] == "L1"
    assert res["caseNumber"] == "CASE-1234"

    # Exception raised
    client._make_request = AsyncMock(side_effect=Exception("Network crash"))
    assert await client.get_ticket_by_key("PROJ-10") is None


@pytest.mark.asyncio
async def test_get_request_type_fields_pagination(client):
    # Page 1 then Page 2
    client._make_request = AsyncMock(side_effect=[
        {"requestTypeFields": [{"fieldId": "f1"}], "isLastPage": False},
        {"requestTypeFields": [{"fieldId": "f2"}], "isLastPage": True}
    ])
    res = await client.get_service_desk_request_type_fields("10", "101")
    assert len(res["requestTypeFields"]) == 2

    # Error response
    client._make_request = AsyncMock(return_value={"error": "Not permitted"})
    res_err = await client.get_service_desk_request_type_fields("10", "101")
    assert "error" in res_err

    # Exception
    client._make_request = AsyncMock(side_effect=Exception("Timeout"))
    res_exc = await client.get_service_desk_request_type_fields("10", "101")
    assert "error" in res_exc


@pytest.mark.asyncio
async def test_create_gf_eval_ticket_extended(client):
    # Direct success
    client._make_request = AsyncMock(return_value={"issueKey": "PROJ-10"})
    res1 = await client.create_gf_eval_ticket({"requestFieldValues": {"summary": "GF Eval"}}, {"customfield_10": "val"})
    assert res1["issueKey"] == "PROJ-10"

    # Portal rejected, fallback retry
    client._make_request = AsyncMock(side_effect=[
        {"error": "Field not valid for portal"},
        {"issueKey": "PROJ-11"},
        {}  # secondary PUT
    ])
    res2 = await client.create_gf_eval_ticket(
        {"requestFieldValues": {"summary": "GF Eval", "other": "val"}},
        {"customfield_10": "val"}
    )
    assert res2["issueKey"] == "PROJ-11"

    # Exception
    client._make_request = AsyncMock(side_effect=Exception("Server error"))
    res3 = await client.create_gf_eval_ticket({}, {})
    assert "error" in res3


@pytest.mark.asyncio
async def test_upload_attachments_extended(client):
    # Empty files
    assert (await client.upload_attachments("PROJ-10", []))["success"] is True

    # 400 error
    mock_bad = MagicMock(status_code=400, text="Bad Request")
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_bad):
        res_bad = await client.upload_attachments("PROJ-10", [b"content"], force_basic=True)
        assert res_bad["success"] is False

    # TimeoutException
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, side_effect=httpx.TimeoutException("Timeout")):
        res_to = await client.upload_attachments("PROJ-10", [b"content"], force_basic=False)
        assert res_to["success"] is False
        assert "timed out" in res_to["error"]

    # Exception
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, side_effect=Exception("Socket closed")):
        res_exc = await client.upload_attachments("PROJ-10", [b"content"])
        assert res_exc["success"] is False


@pytest.mark.asyncio
async def test_get_requests_extended(client):
    # Error response
    client._make_request = AsyncMock(return_value={"error": "Service desk not found", "status_code": 404})
    res_err = await client.get_requests("10")
    assert "error" in res_err

    # Success with requestFieldValues
    client._make_request = AsyncMock(return_value={
        "values": [
            {
                "issueId": "100",
                "issueKey": "PROJ-100",
                "requestFieldValues": [
                    {"fieldId": "summary", "value": "Summary from field"},
                    {"fieldId": "priority", "label": "High"}
                ],
                "assignee": {"displayName": "Lead Dev"},
                "currentStatus": {"status": "Waiting for customer"},
                "createdDate": {"iso8601": "2026-11-05T00:00:00Z"},
                "serviceDeskId": "10"
            }
        ],
        "isLastPage": True
    })
    res_succ = await client.get_requests("10")
    assert len(res_succ["tickets"]) == 1
    assert res_succ["tickets"][0]["summary"] == "Summary from field"
    assert res_succ["tickets"][0]["priority"] == "High"

    # Exception
    client._make_request = AsyncMock(side_effect=Exception("Database down"))
    res_exc = await client.get_requests("10")
    assert "error" in res_exc


@pytest.mark.asyncio
async def test_search_tickets_extended(client):
    # _build_user_search_clauses
    client._make_request = AsyncMock(return_value=[{"accountId": "acc-1"}])
    clauses = await client._build_user_search_clauses("term")
    assert len(clauses) == 1
    assert "acc-1" in clauses[0]

    client._make_request = AsyncMock(return_value=[])
    clauses_empty = await client._build_user_search_clauses("term")
    assert len(clauses_empty) == 0

    # search_tickets options: assignee unassigned + named, orgs, request_type, products, ordering
    client._make_request = AsyncMock(return_value={"issues": [], "total": 0})

    res = await client.search_tickets(
        projects="PROJ",
        user_email="agent@mips.com",
        account_type="internal",
        assignee=["unassigned", "agent@mips.com"],
        organization="MIPS Corp",
        request_type="Technical Support",
        product="Product A",
        product_l2="Sub Product",
        exclude_restricted=True,
        order_by="closeddate",
        order_direction="ASC"
    )
    assert res["total"] == 0


@pytest.mark.asyncio
async def test_create_service_desk_customer_extended(client):
    # 200 invalid json
    mock_val_err = MagicMock(status_code=200)
    mock_val_err.json.side_effect = ValueError("Invalid json")
    client._execute_with_retry = AsyncMock(return_value=mock_val_err)
    res_val = await client.create_service_desk_customer("user@mips.com")
    assert res_val["success"] is True

    # 400 customer already exists
    mock_400 = MagicMock(status_code=400)
    mock_400.json.return_value = {"errorMessage": "Customer already exists with email"}
    client._execute_with_retry = AsyncMock(return_value=mock_400)
    res_400 = await client.create_service_desk_customer("user@mips.com")
    assert res_400["success"] is True
    assert res_400["customer"]["alreadyExists"] is True

    # 403 permission error
    mock_403 = MagicMock(status_code=403, text="Forbidden")
    client._execute_with_retry = AsyncMock(return_value=mock_403)
    res_403 = await client.create_service_desk_customer("user@mips.com")
    assert res_403["type"] == "PERMISSION"

    # Exception
    client._execute_with_retry = AsyncMock(side_effect=Exception("Failed"))
    res_exc = await client.create_service_desk_customer("user@mips.com")
    assert res_exc["type"] == "INTERNAL_ERROR"


@pytest.mark.asyncio
async def test_get_issue_created_and_attach_temp(client):
    # get_issue_created
    client._make_request = AsyncMock(return_value={"fields": {"created": "2026-11-05T12:00:00Z"}})
    assert await client.get_issue_created("PROJ-10") == "2026-11-05T12:00:00Z"

    client._make_request = AsyncMock(return_value={"error": "Not found"})
    assert await client.get_issue_created("PROJ-10") is None

    # attach_jsm_temporary_file
    mock_200 = MagicMock(status_code=200)
    mock_200.json.return_value = {"temporaryAttachments": [{"id": "t1"}]}
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_200):
        res = await client.attach_jsm_temporary_file("PROJ", [b"content"])
        assert res["success"] is True

    mock_500 = MagicMock(status_code=500, text="Internal server error")
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_500):
        res_fail = await client.attach_jsm_temporary_file("PROJ", [b"content"])
        assert res_fail["success"] is False


@pytest.mark.asyncio
async def test_add_jsm_comment_extended(client):
    client._make_request = AsyncMock(return_value={"id": "c-1"})
    # with temporary attachments
    res1 = await client.add_jsm_comment("PROJ-10", "Comment text", temporary_attachment_ids=["t-1"])
    assert res1["success"] is True
    assert res1["data"]["id"] == "c-1"

    # without temporary attachments
    res2 = await client.add_jsm_comment("PROJ-10", "Plain text")
    assert res2["success"] is True
    assert res2["data"]["id"] == "c-1"


@pytest.mark.asyncio
async def test_get_user_account_type_and_info(client):
    # get_user_account_type by email
    client._make_request = AsyncMock(return_value=[
        {"accountId": "acc-cust", "accountType": "customer", "active": True, "displayName": "Customer A", "emailAddress": "cust@mips.com"}
    ])
    res_email = await client.get_user_account_type("cust@mips.com")
    assert res_email["accountId"] == "acc-cust"

    # get_user_account_type not found
    client._make_request = AsyncMock(return_value=[])
    res_nf = await client.get_user_account_type("missing@mips.com")
    assert res_nf["status_code"] == 404

    # get_user_account_type by accountId
    client._make_request = AsyncMock(return_value={
        "accountId": "acc-dir", "accountType": "atlassian", "displayName": "Agent", "emailAddress": "agent@mips.com"
    })
    res_acc = await client.get_user_account_type("acc-dir")
    assert res_acc["accountId"] == "acc-dir"

    # get_user_account_info
    client._make_request = AsyncMock(return_value={
        "accountId": "acc-info", "displayName": "Info User", "emailAddress": "info@mips.com"
    })
    res_info = await client.get_user_account_info("acc-info")
    assert res_info["accountId"] == "acc-info"

    client._make_request = AsyncMock(return_value={"error": "User not found", "status_code": 404})
    res_info_err = await client.get_user_account_info("acc-missing")
    assert res_info_err["status_code"] == 404


@pytest.mark.asyncio
async def test_get_jsm_request_type_form_id_and_search_linkable(client):
    with patch.object(client, "get_cloud_id", return_value="cloud-123"):
        # get_jsm_request_type_form_id step 1
        mock_resp_forms = MagicMock(status_code=200)
        mock_resp_forms.json.return_value = [{"id": "form-uuid-1"}]
        client._execute_with_retry = AsyncMock(return_value=mock_resp_forms)

        form_id = await client.get_jsm_request_type_form_id("101")
        assert form_id == "form-uuid-1"

    # search_linkable_issues with projects returned
    client.get_all_projects = AsyncMock(return_value={"success": True, "data": [{"key": "PROJ"}]})

    client._make_request = AsyncMock(side_effect=[
        # picker response
        {
            "sections": [
                {
                    "issues": [
                        {"key": "PROJ-10", "id": "1", "summaryText": "Exact Match"},
                        {"key": "PROJ-100", "id": "2", "summaryText": "Prefix Match"},
                        {"key": "OTHER-99", "id": "3", "summaryText": "Other"}
                    ]
                }
            ]
        },
        # search/jql detail response
        {
            "issues": [
                {"key": "PROJ-10", "fields": {"summary": "Exact Match", "status": {"name": "Open"}}},
                {"key": "PROJ-100", "fields": {"summary": "Prefix Match", "status": {"name": "In Progress"}}},
                {"key": "OTHER-99", "fields": {"summary": "Other", "status": {"name": "Closed"}}}
            ]
        }
    ])

    search_res = await client.search_linkable_issues(query="PROJ-10")
    assert search_res["success"] is True
    assert len(search_res["issues"]) == 3
    assert search_res["issues"][0]["key"] == "PROJ-10"


# ============================================================================
# Additional Comprehensive Unit Tests for utils/jira_client.py
# ============================================================================

import httpx
from fastapi import HTTPException
from utils.jira_client import JiraClient


@pytest.mark.asyncio
async def test_make_request_force_basic_and_fallback_url():
    client = JiraClient()
    client.fallback_url = "https://fallback.atlassian.net"

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"success": True}
    mock_resp.content = b'{"success": true}'

    with patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=mock_resp):
        res = await client._make_request("GET", "/rest/api/3/myself", force_basic=True)
        assert res == {"success": True}


@pytest.mark.asyncio
async def test_make_request_status_codes_and_errors():
    client = JiraClient()

    # 401 Unauthorized
    resp_401 = MagicMock(status_code=401, text="Unauthorized", headers={})
    with patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=resp_401):
        res = await client._make_request("GET", "/rest/api/3/test")
        assert res["type"] == "AUTH"
        assert res["status_code"] == 401

    # 403 Forbidden
    resp_403 = MagicMock(status_code=403, text="Forbidden", headers={})
    with patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=resp_403):
        res = await client._make_request("GET", "/rest/api/3/test")
        assert res["type"] == "PERMISSION"

    # 429 Rate limited raises HTTPException
    resp_429 = MagicMock(status_code=429, text="Rate limited", headers={})
    with patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=resp_429):
        with pytest.raises(HTTPException) as exc:
            await client._make_request("GET", "/rest/api/3/test")
        assert exc.value.status_code == 429

    # 204 No Content
    resp_204 = MagicMock(status_code=204, content=b"")
    with patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=resp_204):
        assert await client._make_request("DELETE", "/rest/api/3/test") == {}

    # Non-JSON content
    resp_text = MagicMock(status_code=200, content=b"plain text", text="plain text")
    resp_text.json.side_effect = ValueError("Not JSON")
    with patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=resp_text):
        res = await client._make_request("GET", "/rest/api/3/test")
        assert res == {"text_response": "plain text"}

    # HTTPError
    with patch.object(client, "_execute_with_retry", side_effect=httpx.ConnectError("Connection failed")):
        res = await client._make_request("GET", "/rest/api/3/test")
        assert res["type"] == "CONNECTION_ERROR"


@pytest.mark.asyncio
async def test_get_custom_field_options_context_fallback():
    client = JiraClient()
    # First call returns empty, then context call returns context, then options call returns opts
    async def mock_req(method, endpoint, **kwargs):
        if "/field/customfield_100/context/ctx-1/option" in endpoint:
            return {"values": [{"value": "ContextOption"}]}
        elif "/field/customfield_100/context" in endpoint:
            return {"values": [{"id": "ctx-1"}]}
        elif "/field/customfield_100/option" in endpoint:
            return {"values": []}
        return {}

    with patch.object(client, "_make_request", side_effect=mock_req):
        res = await client.get_custom_field_options("customfield_100")
        assert res["success"] is True
        assert len(res["options"]) == 1
        assert res["options"][0]["value"] == "ContextOption"


@pytest.mark.asyncio
async def test_build_search_jql_numeric_and_extra_clauses():
    client = JiraClient()
    captured_body = {}

    async def mock_req(method, endpoint, params=None, json_data=None, **kwargs):
        nonlocal captured_body
        captured_body = json_data or {}
        return {"issues": [], "total": 0}

    with patch("utils.jira_client.CASE_NUMBER_CUSTOM_FIELD", "customfield_case"), \
         patch.object(client, "_build_user_search_clauses", new_callable=AsyncMock, return_value=[]), \
         patch.object(client, "_make_request", side_effect=mock_req):
        await client.search_tickets(
            projects="PROJ",
            user_email="user@test.com",
            search="12345",
            extra_search_clauses=['customfield_eccn IN ("Alpha")']
        )
        jql = captured_body.get("jql", "")
        assert "MIPS-12345*" in jql
        assert 'customfield_eccn IN ("Alpha")' in jql


@pytest.mark.asyncio
async def test_get_issue_activities_branches():
    client = JiraClient()

    # Success
    with patch.object(client, "_make_request", new_callable=AsyncMock, return_value={"changelog": {"histories": []}}):
        res = await client.get_issue_activities("PROJ-1")
        assert res["success"] is True

    # Error response
    with patch.object(client, "_make_request", new_callable=AsyncMock, return_value={"error": "Not found", "status_code": 404}):
        res = await client.get_issue_activities("PROJ-1")
        assert res["success"] is False
        assert res["status_code"] == 404

    # Exception
    with patch.object(client, "_make_request", side_effect=Exception("Crash")):
        res = await client.get_issue_activities("PROJ-1")
        assert res["success"] is False


@pytest.mark.asyncio
async def test_get_ticket_resolution_context_branches():
    client = JiraClient()

    # Full success
    async def mock_req(method, endpoint, **kwargs):
        if "/participant" in endpoint:
            return {"values": [{"displayName": "Participant 1"}]}
        return {
            "fields": {
                "reporter": {"displayName": "Reporter 1"},
                "assignee": {"displayName": "Assignee 1"},
                "customfield_internal_cc": [{"displayName": "CC 1"}],
                "Organizations": [{"id": "org-100"}]
            }
        }

    with patch("utils.jira_client.INTERNAL_CC_CUSTOM_FIELD", "customfield_internal_cc"), \
         patch("utils.jira_client.ORGANIZATIONS_CUSTOM_FIELD", "Organizations"), \
         patch.object(client, "_make_request", side_effect=mock_req):

        ctx = await client.get_ticket_resolution_context("PROJ-1")
        assert "org-100" in ctx["organizationIds"]
        assert len(ctx["records"]) == 4

    # Exception branch
    with patch.object(client, "_make_request", side_effect=Exception("Failed")):
        ctx_err = await client.get_ticket_resolution_context("PROJ-1")
        assert ctx_err["organizationIds"] == []
        assert ctx_err["records"] == []


@pytest.mark.asyncio
async def test_get_form_design_fallback_project_and_rate_limit():
    client = JiraClient()

    # 429 in form discovery
    mock_resp_429 = MagicMock(status_code=429)
    with patch.object(client, "get_cloud_id", return_value="cloud-123"), \
         patch.object(client, "_execute_with_retry", new_callable=AsyncMock, return_value=mock_resp_429):
        with pytest.raises(HTTPException) as exc:
            await client.get_jsm_request_type_form_design("rt-1", form_id="form-1")
        assert exc.value.status_code == 429


@pytest.mark.asyncio
async def test_create_ticket_handles_success_error_and_missing_key(client):
    client.get_ticket_by_key = AsyncMock(return_value={"key": "PROJ-1"})
    client._make_request.side_effect = [
        {"key": "PROJ-1"},
        {"error": "jira error"},
        {"id": "100"},
        RuntimeError("offline"),
    ]

    assert await client.create_ticket("PROJ", "Summary", "Description") == {"key": "PROJ-1"}
    assert await client.create_ticket("PROJ", "Summary", "Description") is None
    assert await client.create_ticket(
        "PROJ", "Summary", "Description", priority="High", assignee="alice"
    ) == {"id": "100"}
    assert await client.create_ticket("PROJ", "Summary", "Description") is None

    payload = client._make_request.call_args_list[2].kwargs["json_data"]["fields"]
    assert payload["priority"] == {"name": "High"}
    assert payload["assignee"] == {"name": "alice"}


def test_get_cloud_id_valid_and_invalid():
    client = JiraClient()
    client.base_url = "https://api.atlassian.com/ex/jira/123e4567-e89b-12d3-a456-426614174000"
    assert client.get_cloud_id() == "123e4567-e89b-12d3-a456-426614174000"
    client.base_url = "https://example.atlassian.net"
    assert client.get_cloud_id() is None


@pytest.mark.asyncio
async def test_get_jsm_form_design_direct_fallback_and_project_discovery(client):
    def response(status, data):
        result = MagicMock(status_code=status)
        result.json.return_value = data
        return result

    with patch.object(client, "get_cloud_id", return_value="cloud"), patch.object(
        client,
        "_execute_with_retry",
        new_callable=AsyncMock,
        side_effect=[
            response(404, {}),
            response(200, {"design": {"questions": ["direct"]}}),
        ],
    ) as execute:
        design = await client.get_jsm_request_type_form_design("rt-1", form_id="form-1")
    assert design == {"questions": ["direct"]}
    assert execute.await_count == 2

    with patch.object(client, "get_cloud_id", return_value="cloud"), patch.object(
        client,
        "_execute_with_retry",
        new_callable=AsyncMock,
        side_effect=[
            response(200, []),
            response(200, [{"id": "form-2", "name": "Eval Form"}]),
            response(200, {"id": "form-2", "design": {"questions": []}}),
        ],
    ):
        design = await client.get_jsm_request_type_form_design("rt-2")
    assert design == {"questions": [], "_resolvedFormId": "form-2"}

    with patch.object(client, "get_cloud_id", return_value=None):
        assert await client.get_jsm_request_type_form_design("rt-1") is None


@pytest.mark.asyncio
async def test_get_jsm_forms_data_extracts_text_adf_choices_and_skips_bad_forms(client):
    def response(status, data):
        result = MagicMock(status_code=status)
        result.json.return_value = data
        return result

    with patch.object(client, "get_cloud_id", return_value="cloud"), patch.object(
        client,
        "_execute_with_retry",
        new_callable=AsyncMock,
        side_effect=[
            response(200, [{"id": None}, {"id": "form-1"}, {"id": "form-2"}]),
            response(
                200,
                {
                    "design": {
                        "questions": {
                            "q1": {"label": "Q1", "description": "First"},
                            "q2": {"description": "Rich text"},
                            "q3": {"label": "Choice", "choices": [{"id": "yes", "label": "Yes"}]},
                            "q4": {"label": "No answer"},
                            "q5": {},
                        }
                    },
                    "state": {
                        "answers": {
                            "q1": {"text": "plain"},
                            "q2": {"adf": {"type": "doc", "content": [{"type": "text", "text": "rich"}]}},
                            "q3": {"choices": ["yes", "other"]},
                            "q4": {"number": 0},
                        }
                    },
                },
            ),
            response(500, {}),
        ],
    ):
        data = await client.get_jsm_forms_data("PROJ-1")

    assert data == {
        "[Q1] First": "plain",
        "Rich text": "rich",
        "Choice": "Yes, other",
        "No answer": 0,
    }


@pytest.mark.asyncio
async def test_submit_jsm_form_attaches_template_and_handles_failures(client):
    client.get_cloud_id = MagicMock(return_value="cloud")
    http_client = MagicMock()
    http_client.__aenter__ = AsyncMock(return_value=http_client)
    http_client.__aexit__ = AsyncMock(return_value=False)
    get_response = MagicMock(status_code=200)
    get_response.json.return_value = []
    attach_response = MagicMock(status_code=201, text="created")
    attach_response.json.return_value = {"id": "attached-form"}
    submit_response = MagicMock(status_code=204, text="")
    http_client.get = AsyncMock(return_value=get_response)
    http_client.post = AsyncMock(return_value=attach_response)
    http_client.put = AsyncMock(return_value=submit_response)

    with patch("utils.jira_client.httpx.AsyncClient", return_value=http_client):
        assert await client.submit_jsm_form("PROJ-1", {"q1": "yes"}, form_template_id="template")
    http_client.post.assert_awaited_once()
    http_client.put.assert_awaited_once()

    http_client.put.return_value = MagicMock(status_code=400, text="bad answers")
    with patch("utils.jira_client.httpx.AsyncClient", return_value=http_client):
        assert not await client.submit_jsm_form("PROJ-1", {"q1": "yes"}, form_template_id="template")

    client.get_cloud_id.return_value = None
    assert not await client.submit_jsm_form("PROJ-1", {})
