import pytest
import asyncio
from unittest.mock import AsyncMock, patch
from utils.jira_client import JiraClient
from config.constants import RESTRICTED_LABEL

@pytest.fixture
def jira_client():
    return JiraClient()

@pytest.mark.asyncio
def test_get_linked_issues_restricted_parent_blocked(jira_client):
    async def run() -> None:
        mock_parent_resp = {
            "key": "PROJ-100",
            "fields": {
                "labels": [RESTRICTED_LABEL],
                "issuelinks": [
                    {
                        "type": {"name": "Relates"},
                        "outwardIssue": {"key": "LINKED-1"}
                    }
                ]
            }
        }

        with patch.object(jira_client, "_make_request", new_callable=AsyncMock) as mock_req:
            mock_req.return_value = mock_parent_resp

            # With exclude_restricted=True -> must return 404
            result = await jira_client.get_linked_issues("PROJ-100", exclude_restricted=True)
            assert result["success"] is False
            assert result.get("status_code") == 404
            assert result.get("error") == "Ticket not found"

            # With exclude_restricted=False -> must succeed
            mock_linked_resp = {
                "key": "LINKED-1",
                "fields": {
                    "summary": "Linked Issue",
                    "status": {"name": "Open"},
                    "priority": {"name": "Low"},
                    "issuetype": {"name": "Task"},
                    "created": "2026-01-01T00:00:00.000+0000",
                    "labels": []
                }
            }
            mock_req.side_effect = [mock_parent_resp, mock_linked_resp]
            result = await jira_client.get_linked_issues("PROJ-100", exclude_restricted=False)
            assert result["success"] is True
            assert len(result["linked_issues"]) == 1
            assert result["linked_issues"][0]["jiraId"] == "LINKED-1"

    asyncio.run(run())

@pytest.mark.asyncio
def test_get_linked_issues_extracts_occurred_at(jira_client):
    async def run() -> None:
        from config.constants import OCCURRED_AT_CUSTOM_FIELD
        mock_parent_resp = {
            "key": "PROJ-200",
            "fields": {
                "labels": [],
                "issuelinks": [
                    {
                        "type": {"name": "Relates"},
                        "outwardIssue": {"key": "LINKED-2"}
                    }
                ]
            }
        }
        mock_linked_resp = {
            "key": "LINKED-2",
            "fields": {
                "summary": "Linked Issue With Occurred At",
                "status": {"name": "In Progress"},
                "priority": {"name": "High"},
                "issuetype": {"name": "Bug"},
                "created": "2026-02-01T00:00:00.000+0000",
                "labels": [],
                OCCURRED_AT_CUSTOM_FIELD: {"value": "Regression Testing"}
            }
        }
        with patch.object(jira_client, "_make_request", new_callable=AsyncMock) as mock_req:
            mock_req.side_effect = [mock_parent_resp, mock_linked_resp]
            result = await jira_client.get_linked_issues("PROJ-200", exclude_restricted=False)
            assert result["success"] is True
            assert len(result["linked_issues"]) == 1
            assert result["linked_issues"][0]["jiraId"] == "LINKED-2"
            assert result["linked_issues"][0]["occurredAt"] == "Regression Testing"

    asyncio.run(run())

@pytest.mark.asyncio
def test_get_linked_issues_restricted_linked_issue_filtered(jira_client):
    async def run() -> None:
        mock_parent_resp = {
            "key": "PROJ-101",
            "fields": {
                "labels": ["public"],
                "issuelinks": [
                    {
                        "type": {"name": "Relates"},
                        "outwardIssue": {"key": "LINKED-PUBLIC"}
                    },
                    {
                        "type": {"name": "Relates"},
                        "outwardIssue": {"key": "LINKED-RESTRICTED"}
                    }
                ]
            }
        }
        mock_public_linked = {
            "key": "LINKED-PUBLIC",
            "fields": {
                "summary": "Public Issue",
                "status": {"name": "Open"},
                "priority": {"name": "Low"},
                "issuetype": {"name": "Task"},
                "created": "2026-01-01T00:00:00.000+0000",
                "labels": []
            }
        }
        mock_restricted_linked = {
            "key": "LINKED-RESTRICTED",
            "fields": {
                "summary": "Restricted Issue",
                "status": {"name": "Open"},
                "priority": {"name": "High"},
                "issuetype": {"name": "Bug"},
                "created": "2026-01-01T00:00:00.000+0000",
                "labels": [RESTRICTED_LABEL]
            }
        }

        with patch.object(jira_client, "_make_request", new_callable=AsyncMock) as mock_req:
            # exclude_restricted=True -> only LINKED-PUBLIC returned
            mock_req.side_effect = [mock_parent_resp, mock_public_linked, mock_restricted_linked]
            result = await jira_client.get_linked_issues("PROJ-101", exclude_restricted=True)
            assert result["success"] is True
            assert len(result["linked_issues"]) == 1
            assert result["linked_issues"][0]["jiraId"] == "LINKED-PUBLIC"

            # exclude_restricted=False -> both returned
            mock_req.side_effect = [mock_parent_resp, mock_public_linked, mock_restricted_linked]
            result = await jira_client.get_linked_issues("PROJ-101", exclude_restricted=False)
            assert result["success"] is True
            assert len(result["linked_issues"]) == 2
            returned_keys = {item["jiraId"] for item in result["linked_issues"]}
            assert returned_keys == {"LINKED-PUBLIC", "LINKED-RESTRICTED"}

    asyncio.run(run())

@pytest.mark.asyncio
def test_get_all_linked_issues_exclude_restricted(jira_client):
    async def run() -> None:
        mock_parent_search = {
            "issues": [
                {
                    "key": "PROJ-1",
                    "fields": {
                        "labels": [],
                        "issuelinks": [{"type": {"name": "Relates"}, "outwardIssue": {"key": "TASK-1"}}]
                    }
                },
                {
                    "key": "PROJ-2",
                    "fields": {
                        "labels": [RESTRICTED_LABEL],
                        "issuelinks": [{"type": {"name": "Relates"}, "outwardIssue": {"key": "TASK-2"}}]
                    }
                }
            ]
        }
        mock_detail_search = {
            "issues": [
                {
                    "key": "TASK-1",
                    "fields": {
                        "summary": "Task 1",
                        "status": {"name": "Open"},
                        "priority": {"name": "Medium"},
                        "issuetype": {"name": "Task"},
                        "labels": []
                    }
                }
            ]
        }

        with patch.object(jira_client, "_make_request", new_callable=AsyncMock) as mock_req:
            mock_req.side_effect = [mock_parent_search, mock_detail_search]

            result = await jira_client.get_all_linked_issues(
                projects="PROJ",
                exclude_restricted=True
            )

            # Check that JQL included restricted clause
            first_call_json = mock_req.call_args_list[0][1]["json_data"]
            assert f'labels != "{RESTRICTED_LABEL}"' in first_call_json["jql"]

            # Check that PROJ-2 (restricted parent) was filtered out
            assert result["success"] is True
            assert len(result["linked_issues"]) == 1
            assert result["linked_issues"][0]["supportRequestId"] == "PROJ-1"
            assert result["linked_issues"][0]["jiraId"] == "TASK-1"

    asyncio.run(run())


from config.settings import Settings
from features.jira.helpers.helper import _populate_linked_issue_custom_fields
from features.jira.schemas import LinkExistingIssuesRequest
from features.jira.routes import link_existing_issues

def test_environment_aware_field_ids(monkeypatch):
    """Test environment-aware field resolution for Staging vs Production"""
    # Staging
    monkeypatch.setenv("ENVIRONMENT", "staging")
    monkeypatch.delenv("JIRA_CUSTOMER_LOGO_FIELD_ID", raising=False)
    monkeypatch.delenv("JIRA_SUPPORT_CASE_FIELD_ID", raising=False)
    stg_settings = Settings()
    assert stg_settings.get_env() == "staging"

    # Prod
    monkeypatch.setenv("ENVIRONMENT", "production")
    prod_settings = Settings()
    assert prod_settings.get_env() == "prod"

    # Explicit env override
    monkeypatch.setenv("JIRA_CUSTOMER_LOGO_FIELD_ID", "customfield_99991")
    monkeypatch.setenv("JIRA_SUPPORT_CASE_FIELD_ID", "customfield_99992")
    monkeypatch.setenv("JIRA_OCCURRED_AT_FIELD_ID", "customfield_99993")
    override_settings = Settings()
    assert override_settings.JIRA_CUSTOMER_LOGO_FIELD_ID == "customfield_99991"
    assert override_settings.JIRA_SUPPORT_CASE_FIELD_ID == "customfield_99992"
    assert override_settings.JIRA_OCCURRED_AT_FIELD_ID == "customfield_99993"

@pytest.mark.asyncio
def test_populate_linked_issue_custom_fields_with_org():
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        res = await _populate_linked_issue_custom_fields(
            jira_client=mock_jira,
            parent_ticket_key="UN-1234",
            linked_issue_key="NEWSCRUM-17",
            org_name="Acme Corporation"
        )
        assert res["success"] is True
        mock_jira.update_issue.assert_called_once()
        call_args = mock_jira.update_issue.call_args[0]
        assert call_args[0] == "NEWSCRUM-17"
        fields = call_args[1]
        # Should contain org name and ticket number
        assert "Acme Corporation" in fields.values()
        assert "UN-1234" in fields.values()

    asyncio.run(run())

@pytest.mark.asyncio
def test_populate_linked_issue_custom_fields_fetches_org_when_empty():
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.get_ticket_by_key = AsyncMock(return_value={
            "key": "ATLPORTAL-999",
            "organizations": [{"id": "1", "name": "Global Tech"}]
        })
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        res = await _populate_linked_issue_custom_fields(
            jira_client=mock_jira,
            parent_ticket_key="ATLPORTAL-999",
            linked_issue_key="NEWSCRUM-20",
            org_name=""
        )
        assert res["success"] is True
        mock_jira.get_ticket_by_key.assert_called_once_with("ATLPORTAL-999")
        call_args = mock_jira.update_issue.call_args[0]
        assert call_args[0] == "NEWSCRUM-20"
        fields = call_args[1]
        assert "Global Tech" in fields.values()
        assert "ATLPORTAL-999" in fields.values()

    asyncio.run(run())

@pytest.mark.asyncio
def test_link_existing_issues_success_and_error_handling():
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.get_all_projects = AsyncMock(return_value={
            "success": True,
            "data": [{"key": "NEWSCRUM"}, {"key": "UN"}]
        })
        mock_jira.link_issues = AsyncMock(return_value={"success": True})
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        with patch("features.jira.routes.get_jira_client", return_value=mock_jira),              patch("features.jira.routes.validate_user_session", return_value={"accountType": "atlassian"}):

            # 1. Successful linking with custom field update
            req = LinkExistingIssuesRequest(
                issueKeys=["NEWSCRUM-17"],
                linkType="Relates",
                organization="Acme Corporation"
            )
            resp = await link_existing_issues(ticket_key="UN-1234", request_data=req)
            assert resp["success"] is True
            assert resp["linked"] == ["NEWSCRUM-17"]
            assert resp["total_linked"] == 1
            assert len(resp["errors"]) == 0
            mock_jira.update_issue.assert_called_once()

            # 2. When link succeeds in Jira but custom field update fails:
            # Does not report false failure (which would block retries with "already linked").
            # The issue is acknowledged as linked in resp["linked"], with the custom field warning recorded in errors.
            mock_jira.update_issue = AsyncMock(return_value={
                "success": False,
                "error": "Field customfield_10722 cannot be set"
            })
            resp_err = await link_existing_issues(ticket_key="UN-1234", request_data=req)
            assert resp_err["success"] is True
            assert resp_err["linked"] == ["NEWSCRUM-17"]
            assert len(resp_err["errors"]) == 1
            assert "warning" in resp_err["errors"][0]
            assert "custom fields update failed" in resp_err["errors"][0]["warning"]

            # 3. Retrying an already-linked issue treats "already linked" as success
            mock_jira.link_issues = AsyncMock(return_value={"success": True, "alreadyLinked": True})
            mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})
            resp_retry = await link_existing_issues(ticket_key="UN-1234", request_data=req)
            assert resp_retry["success"] is True
            assert resp_retry["linked"] == ["NEWSCRUM-17"]

    asyncio.run(run())

from config.constants import CUSTOMER_LOGO_CUSTOM_FIELD, SUPPORT_CASE_CUSTOM_FIELD
from features.jira.helpers.helper import _sync_linked_issue_custom_fields_on_unlink
from features.jira.routes import unlink_request


@pytest.mark.asyncio
def test_populate_linked_issue_appends_multiple_support_cases_and_logos():
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "UniTestJSM3-org",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-4158"
        })
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        res = await _populate_linked_issue_custom_fields(
            jira_client=mock_jira,
            parent_ticket_key="UN-4317",
            linked_issue_key="NEWSCRUM-74",
            org_name="UniTestJSM2-org"
        )
        assert res["success"] is True
        mock_jira.update_issue.assert_called_once()
        call_args = mock_jira.update_issue.call_args[0]
        assert call_args[0] == "NEWSCRUM-74"
        fields = call_args[1]
        assert fields[SUPPORT_CASE_CUSTOM_FIELD] == "UN-4158, UN-4317"
        assert fields[CUSTOMER_LOGO_CUSTOM_FIELD] == "UniTestJSM3-org, UniTestJSM2-org"

    asyncio.run(run())


@pytest.mark.asyncio
def test_populate_linked_issue_does_not_duplicate_existing():
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "UniTestJSM3-org",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-4158"
        })
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        res = await _populate_linked_issue_custom_fields(
            jira_client=mock_jira,
            parent_ticket_key="UN-4158",
            linked_issue_key="NEWSCRUM-74",
            org_name="UniTestJSM3-org"
        )
        assert res["success"] is True
        mock_jira.update_issue.assert_called_once()
        fields = mock_jira.update_issue.call_args[0][1]
        assert fields[SUPPORT_CASE_CUSTOM_FIELD] == "UN-4158"
        assert fields[CUSTOMER_LOGO_CUSTOM_FIELD] == "UniTestJSM3-org"

    asyncio.run(run())


@pytest.mark.asyncio
def test_sync_linked_issue_on_unlink_partial():
    async def run() -> None:
        mock_jira = AsyncMock()
        # NEWSCRUM-74 still has a link to UN-4317
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "UniTestJSM3-org, UniTestJSM2-org",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-4158, UN-4317",
            "issuelinks": [
                {
                    "type": {"name": "Relates"},
                    "outwardIssue": {"key": "UN-4317"}
                }
            ]
        })
        mock_jira.get_ticket_by_key = AsyncMock(return_value={
            "key": "UN-4158",
            "organizations": [{"name": "UniTestJSM3-org"}]
        })
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        res = await _sync_linked_issue_custom_fields_on_unlink(
            jira_client=mock_jira,
            support_ticket_key="UN-4158",
            linked_issue_key="NEWSCRUM-74"
        )
        assert res["success"] is True
        mock_jira.update_issue.assert_called_once()
        fields = mock_jira.update_issue.call_args[0][1]
        assert fields[SUPPORT_CASE_CUSTOM_FIELD] == "UN-4317"
        assert fields[CUSTOMER_LOGO_CUSTOM_FIELD] == "UniTestJSM2-org"

    asyncio.run(run())


@pytest.mark.asyncio
def test_sync_linked_issue_on_unlink_all_clears_fields():
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "UniTestJSM2-org",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-4317",
            "issuelinks": []
        })
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        res = await _sync_linked_issue_custom_fields_on_unlink(
            jira_client=mock_jira,
            support_ticket_key="UN-4317",
            linked_issue_key="NEWSCRUM-74"
        )
        assert res["success"] is True
        mock_jira.update_issue.assert_called_once()
        fields = mock_jira.update_issue.call_args[0][1]
        assert fields[SUPPORT_CASE_CUSTOM_FIELD] is None
        assert fields[CUSTOMER_LOGO_CUSTOM_FIELD] is None

    asyncio.run(run())


@pytest.mark.asyncio
def test_unlink_request_endpoint_success():
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.unlink_issue_by_keys = AsyncMock(return_value={"success": True})
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "UniTestJSM2-org",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-4317",
            "issuelinks": []
        })
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.validate_user_session", return_value={"accountType": "atlassian"}):

            resp = await unlink_request(ticket_key="UN-4317", target_key="NEWSCRUM-74")
            assert resp["success"] is True
            mock_jira.unlink_issue_by_keys.assert_called_once_with("UN-4317", "NEWSCRUM-74")
            mock_jira.update_issue.assert_called_once()
            fields = mock_jira.update_issue.call_args[0][1]
            assert fields[SUPPORT_CASE_CUSTOM_FIELD] is None
            assert fields[CUSTOMER_LOGO_CUSTOM_FIELD] is None

    asyncio.run(run())

import json
from features.jira.helpers.helper import reconcile_linked_issue_custom_fields
from features.jira.routes import jira_webhook, reconcile_issue_fields
from fastapi import Request, HTTPException


@pytest.mark.asyncio
def test_reconcile_linked_issue_repairs_unlinked_ticket():
    """
    Scenario: NEWSCRUM-75 was unlinked from UN-3413 directly in Jira.
    Active links in Jira now only contain UN-4158 and UN-4317.
    Support Case in Jira is currently out of sync: 'UN-4158, UN-3413, UN-4317'.
    reconcile_linked_issue_custom_fields should detect this and update Support Case to 'UN-4158, UN-4317'.
    """
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "UniTestJSM3-org, UniTestJSM9-org, UniTestJSM2-org",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-4158, UN-3413, UN-4317",
            "issuelinks": [
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "UN-4158"}},
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "UN-4317"}}
            ]
        })
        def fake_get_ticket(key):
            if "4158" in key:
                return {"key": "UN-4158", "organizations": [{"name": "UniTestJSM3-org"}]}
            if "4317" in key:
                return {"key": "UN-4317", "organizations": [{"name": "UniTestJSM2-org"}]}
            if "3413" in key:
                return {"key": "UN-3413", "organizations": [{"name": "UniTestJSM9-org"}]}
            return None

        mock_jira.get_ticket_by_key = AsyncMock(side_effect=fake_get_ticket)
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        res = await reconcile_linked_issue_custom_fields(
            jira_client=mock_jira,
            linked_issue_key="NEWSCRUM-75"
        )
        assert res["success"] is True
        mock_jira.update_issue.assert_called_once()
        fields = mock_jira.update_issue.call_args[0][1]
        assert fields[SUPPORT_CASE_CUSTOM_FIELD] == "UN-4158, UN-4317"
        assert fields[CUSTOMER_LOGO_CUSTOM_FIELD] == "UniTestJSM3-org, UniTestJSM2-org"

    asyncio.run(run())


@pytest.mark.asyncio
def test_jira_webhook_handles_issuelink_deleted():
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "UniTestJSM3-org, UniTestJSM9-org, UniTestJSM2-org",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-4158, UN-3413, UN-4317",
            "issuelinks": [
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "UN-4158"}},
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "UN-4317"}}
            ]
        })
        def fake_get_ticket(key):
            if "4158" in key:
                return {"key": "UN-4158", "organizations": [{"name": "UniTestJSM3-org"}]}
            if "4317" in key:
                return {"key": "UN-4317", "organizations": [{"name": "UniTestJSM2-org"}]}
            if "3413" in key:
                return {"key": "UN-3413", "organizations": [{"name": "UniTestJSM9-org"}]}
            return None

        mock_jira.get_ticket_by_key = AsyncMock(side_effect=fake_get_ticket)
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        # Mock Request with JSON body
        mock_req = AsyncMock(spec=Request)
        webhook_payload = json.dumps({
            "webhookEvent": "issuelink_deleted",
            "issueKey": "NEWSCRUM-75",
            "linkedIssueKey": "UN-3413"
        }).encode("utf-8")
        mock_req.body = AsyncMock(return_value=webhook_payload)

        _secret = "test-webhook-secret"
        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.settings") as mock_settings:
            mock_settings.INTERNAL_API_SECRET = _secret
            mock_settings.JIRA_ENABLED = True
            mock_settings.JIRA_PROJECT_KEY = "UN"
            resp = await jira_webhook(request=mock_req, x_internal_secret=_secret)
            assert resp["success"] is True
            assert "NEWSCRUM-75" in resp["reconciled"]
            mock_jira.update_issue.assert_called_once()
            fields = mock_jira.update_issue.call_args[0][1]
            assert fields[SUPPORT_CASE_CUSTOM_FIELD] == "UN-4158, UN-4317"

    asyncio.run(run())


@pytest.mark.asyncio
def test_jira_webhook_rejects_missing_secret():
    """Webhook must return 403 if X-Internal-Secret is absent or wrong."""
    async def run() -> None:
        mock_req = AsyncMock(spec=Request)
        mock_req.body = AsyncMock(return_value=b"{}")
        with patch("features.jira.routes.settings") as mock_settings:
            mock_settings.INTERNAL_API_SECRET = "real-secret"
            # No secret provided
            try:
                await jira_webhook(request=mock_req, x_internal_secret=None)
                assert False, "Expected HTTPException(403)"
            except HTTPException as exc:
                assert exc.status_code == 403
            # Wrong secret
            try:
                await jira_webhook(request=mock_req, x_internal_secret="wrong-secret")
                assert False, "Expected HTTPException(403)"
            except HTTPException as exc:
                assert exc.status_code == 403
    asyncio.run(run())



# -------------------------------------------------------------
# Targeted regression tests for the 4 confirmed issues
# -------------------------------------------------------------

@pytest.mark.asyncio
def test_unlinking_one_ticket_preserves_institution_logo_when_other_still_linked():
    """
    Point 1: UN-100 and UN-200 both belong to 'Harvard University'.
    Unlinking UN-100 must NOT delete 'Harvard University' from CUSTOMER_LOGO_CUSTOM_FIELD
    because UN-200 is still linked to the R&D issue.
    """
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "Harvard University",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-100, UN-200",
            "issuelinks": [
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "UN-200"}}
            ]
        })

        def fake_get_ticket(key):
            if "100" in key:
                return {"key": "UN-100", "organizations": [{"name": "Harvard University"}]}
            if "200" in key:
                return {"key": "UN-200", "organizations": [{"name": "Harvard University"}]}
            return None

        mock_jira.get_ticket_by_key = AsyncMock(side_effect=fake_get_ticket)
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        res = await reconcile_linked_issue_custom_fields(
            jira_client=mock_jira,
            linked_issue_key="NEWSCRUM-88",
            unlinked_support_ticket_key="UN-100"
        )
        assert res["success"] is True
        mock_jira.update_issue.assert_called_once()
        fields = mock_jira.update_issue.call_args[0][1]
        # Support case updated to only UN-200
        assert fields[SUPPORT_CASE_CUSTOM_FIELD] == "UN-200"
        # Harvard University must NOT be deleted! Because UN-200 also belongs to Harvard University,
        # the logo field was already 'Harvard University' and should remain intact (not cleared to None).
        assert CUSTOMER_LOGO_CUSTOM_FIELD not in fields or fields[CUSTOMER_LOGO_CUSTOM_FIELD] == "Harvard University"

    asyncio.run(run())


@pytest.mark.asyncio
def test_reconcile_skips_write_when_fields_already_in_sync():
    """
    Point 2: Viewing a ticket (or reconciling) when custom fields already match
    must NOT send redundant write updates to Jira.
    """
    async def run() -> None:
        mock_jira = AsyncMock()
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "MIT",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-500",
            "issuelinks": [
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "UN-500"}}
            ]
        })
        mock_jira.get_ticket_by_key = AsyncMock(return_value={
            "key": "UN-500",
            "organizations": [{"name": "MIT"}]
        })
        mock_jira.update_issue = AsyncMock()

        res = await reconcile_linked_issue_custom_fields(
            jira_client=mock_jira,
            linked_issue_key="NEWSCRUM-88"
        )
        assert res["success"] is True
        # Must NOT call update_issue when fields are already in sync!
        mock_jira.update_issue.assert_not_called()

    asyncio.run(run())


@pytest.mark.asyncio
def test_reconcile_jira_ui_unlink_cleans_up_unlinked_logo():
    """
    Point 3: When an unlinking occurs directly in Jira UI, the webhook fires without
    unlinked_support_ticket_key. The reconciliation must detect the removed ticket and clean
    up its customer logo if no remaining ticket belongs to that organization.
    """
    async def run() -> None:
        mock_jira = AsyncMock()
        # UN-300 was unlinked directly in Jira UI; only UN-400 remains active in issuelinks
        mock_jira.get_issue_fields = AsyncMock(return_value={
            CUSTOMER_LOGO_CUSTOM_FIELD: "Old Org, Active Org",
            SUPPORT_CASE_CUSTOM_FIELD: "UN-300, UN-400",
            "issuelinks": [
                {"type": {"name": "Relates"}, "outwardIssue": {"key": "UN-400"}}
            ]
        })

        def fake_get_ticket(key):
            if "300" in key:
                return {"key": "UN-300", "organizations": [{"name": "Old Org"}]}
            if "400" in key:
                return {"key": "UN-400", "organizations": [{"name": "Active Org"}]}
            return None

        mock_jira.get_ticket_by_key = AsyncMock(side_effect=fake_get_ticket)
        mock_jira.update_issue = AsyncMock(return_value={"success": True, "data": {}})

        # Unlink triggered without unlinked_support_ticket_key (as Jira UI / webhook does)
        res = await reconcile_linked_issue_custom_fields(
            jira_client=mock_jira,
            linked_issue_key="NEWSCRUM-99",
            unlinked_support_ticket_key=None
        )
        assert res["success"] is True
        mock_jira.update_issue.assert_called_once()
        fields = mock_jira.update_issue.call_args[0][1]
        assert fields[SUPPORT_CASE_CUSTOM_FIELD] == "UN-400"
        # Old Org must be removed, leaving only Active Org!
        assert fields[CUSTOMER_LOGO_CUSTOM_FIELD] == "Active Org"

    asyncio.run(run())


@pytest.mark.asyncio
def test_jira_client_link_issues_handles_already_linked_idempotently():
    """
    Point 4: link_issues should treat 'already linked' error responses from Jira as success
    so that retries succeed idempotently.
    """
    async def run() -> None:
        from utils.jira_client import JiraClient
        client = JiraClient()

        # Mock _make_request returning Jira's duplicate link error
        client._make_request = AsyncMock(return_value={
            "error": "This issue is already linked to issue 'NEWSCRUM-17'."
        })

        res = await client.link_issues("UN-1234", "NEWSCRUM-17")
        assert res["success"] is True
        assert res["alreadyLinked"] is True

    asyncio.run(run())


@pytest.mark.asyncio
def test_link_portal_to_portal_ticket_success():
    """
    STARLINGEX-697: Test linking an ATLPORTAL ticket to another ATLPORTAL ticket (or UN to UN).
    Ensures portal tickets are in allowed projects and R&D custom field updates are safely skipped.
    """
    async def run() -> None:
        from features.jira.routes import link_existing_issues
        from features.jira.schemas import LinkExistingIssuesRequest

        mock_jira = AsyncMock()
        mock_jira.get_all_projects = AsyncMock(return_value={
            "success": True,
            "data": [{"key": "NEWSCRUM", "name": "New Scrum"}, {"key": "SCRUM", "name": "Scrum"}]
        })
        mock_jira.link_issues = AsyncMock(return_value={"success": True})
        mock_jira.get_ticket_by_key = AsyncMock(return_value={
            "key": "ATLPORTAL-200",
            "organizations": [{"name": "Customer Org"}]
        })
        mock_jira.update_issue = AsyncMock()

        req = LinkExistingIssuesRequest(
            issueKeys=["ATLPORTAL-200"],
            linkType="Relates",
            organization="Customer Org"
        )

        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.is_jira_enabled", return_value=True), \
             patch("features.jira.routes.validate_user_session", return_value={"accountType": "agent", "email": "agent@mips.com", "groups": []}):

            resp = await link_existing_issues(ticket_key="ATLPORTAL-100", request_data=req)
            assert resp["success"] is True
            assert resp["linked"] == ["ATLPORTAL-200"]
            assert resp["total_linked"] == 1
            mock_jira.link_issues.assert_called_once_with(
                inward_issue_key="ATLPORTAL-100",
                outward_issue_key="ATLPORTAL-200",
                link_type_name="Relates"
            )
            # Portal ticket should NOT attempt to write R&D custom fields
            mock_jira.update_issue.assert_not_called()

    asyncio.run(run())


@pytest.mark.asyncio
def test_get_linked_issues_returns_linked_portal_tickets(jira_client):
    """
    STARLINGEX-697: get_linked_issues must return linked portal tickets (e.g. UN-100 linked to UN-200).
    """
    async def run() -> None:
        mock_parent_resp = {
            "key": "UN-100",
            "fields": {
                "labels": [],
                "issuelinks": [
                    {
                        "type": {"name": "Relates"},
                        "outwardIssue": {"key": "UN-200"}
                    }
                ]
            }
        }
        mock_linked_resp = {
            "key": "UN-200",
            "fields": {
                "summary": "Linked Support Request",
                "status": {"name": "In Progress"},
                "priority": {"name": "High"},
                "issuetype": {"name": "Support Request"},
                "created": "2026-02-01T00:00:00.000+0000",
                "labels": []
            }
        }

        with patch.object(jira_client, "_make_request", new_callable=AsyncMock) as mock_req:
            mock_req.side_effect = [mock_parent_resp, mock_linked_resp]
            result = await jira_client.get_linked_issues("UN-100", exclude_restricted=False)

            assert result["success"] is True
            assert len(result["linked_issues"]) == 1
            assert result["linked_issues"][0]["jiraId"] == "UN-200"
            assert result["linked_issues"][0]["title"] == "Linked Support Request"

    asyncio.run(run())


@pytest.mark.asyncio
def test_search_linkable_issues_filters_different_organization_portal_tickets(jira_client):
    """
    STARLINGEX-697: Test that searching linkable issues filters out Support Requests from other organizations.
    Example: On UN-4063 (UniTestJSM2-org), searching UN-295 (CompanyY) or UN-4766 (UniTestJSM3-org) must return 0 issues.
    """
    async def run() -> None:
        jira_client.get_all_projects = AsyncMock(return_value={
            "success": True,
            "data": [{"key": "NEWSCRUM", "name": "New Scrum"}, {"key": "UN", "name": "Unified Portal"}]
        })

        mock_picker_resp = {
            "sections": [
                {
                    "issues": [
                        {"key": "UN-295", "summaryText": "Incident from CompanyY"},
                        {"key": "UN-4766", "summaryText": "Incident from UniTestJSM3"}
                    ]
                }
            ]
        }

        mock_enrich_resp = {
            "issues": [
                {
                    "key": "UN-295",
                    "fields": {
                        "summary": "Incident from CompanyY",
                        "issuetype": {"name": "Support Request"},
                        "status": {"name": "Open"},
                        "priority": {"name": "Medium"},
                        "labels": [],
                        "Organizations": [{"name": "CompanyY"}]
                    }
                },
                {
                    "key": "UN-4766",
                    "fields": {
                        "summary": "Incident from UniTestJSM3",
                        "issuetype": {"name": "Support Request"},
                        "status": {"name": "Open"},
                        "priority": {"name": "High"},
                        "labels": [],
                        "Organizations": [{"name": "UniTestJSM3-org"}]
                    }
                }
            ]
        }

        mock_parent_resp = {
            "key": "UN-4063",
            "fields": {
                "issuelinks": [],
                "Organizations": [{"name": "UniTestJSM2-org"}]
            }
        }

        with patch.object(jira_client, "_make_request", new_callable=AsyncMock) as mock_req:
            mock_req.side_effect = [mock_parent_resp, mock_picker_resp, mock_enrich_resp]

            result = await jira_client.search_linkable_issues(
                query="UN-295",
                current_issue_key="UN-4063",
                organization="UniTestJSM2-org"
            )

            assert result["success"] is True
            # Both tickets belong to different organizations, so both must be filtered out
            assert len(result["issues"]) == 0
            assert result["total"] == 0

    asyncio.run(run())


@pytest.mark.asyncio
def test_search_linkable_issues_allows_same_organization_portal_tickets_and_rd_tickets(jira_client):
    """
    STARLINGEX-697: Test that Support Requests from the same organization AND R&D tickets are allowed.
    """
    async def run() -> None:
        jira_client.get_all_projects = AsyncMock(return_value={
            "success": True,
            "data": [{"key": "NEWSCRUM", "name": "New Scrum"}, {"key": "UN", "name": "Unified Portal"}]
        })

        mock_picker_resp = {
            "sections": [
                {
                    "issues": [
                        {"key": "UN-5000", "summaryText": "Incident from UniTestJSM2"},
                        {"key": "NEWSCRUM-8", "summaryText": "R&D Jira Task"}
                    ]
                }
            ]
        }

        mock_enrich_resp = {
            "issues": [
                {
                    "key": "UN-5000",
                    "fields": {
                        "summary": "Incident from UniTestJSM2",
                        "issuetype": {"name": "Support Request"},
                        "status": {"name": "Open"},
                        "priority": {"name": "Medium"},
                        "labels": [],
                        "Organizations": [{"name": "UniTestJSM2-org"}]
                    }
                },
                {
                    "key": "NEWSCRUM-8",
                    "fields": {
                        "summary": "R&D Jira Task",
                        "issuetype": {"name": "Task"},
                        "status": {"name": "In Progress"},
                        "priority": {"name": "Medium"},
                        "labels": []
                    }
                }
            ]
        }

        mock_parent_resp = {
            "key": "UN-4063",
            "fields": {
                "issuelinks": [],
                "Organizations": [{"name": "UniTestJSM2-org"}]
            }
        }

        with patch.object(jira_client, "_make_request", new_callable=AsyncMock) as mock_req:
            mock_req.side_effect = [mock_parent_resp, mock_picker_resp, mock_enrich_resp]

            result = await jira_client.search_linkable_issues(
                query="UN",
                current_issue_key="UN-4063",
                organization="UniTestJSM2-org"
            )

            assert result["success"] is True
            assert len(result["issues"]) == 2
            keys = [i["key"] for i in result["issues"]]
            assert "UN-5000" in keys
            assert "NEWSCRUM-8" in keys

    asyncio.run(run())


@pytest.mark.asyncio
def test_link_portal_to_portal_ticket_blocks_different_organization():
    """
    STARLINGEX-697: Test that link_existing_issues rejects linking portal tickets from another organization.
    """
    async def run() -> None:
        from features.jira.routes import link_existing_issues
        from features.jira.schemas import LinkExistingIssuesRequest

        mock_jira = AsyncMock()
        mock_jira.get_all_projects = AsyncMock(return_value={
            "success": True,
            "data": [{"key": "UN", "name": "Unified Portal"}]
        })
        mock_jira.link_issues = AsyncMock()
        # UN-295 belongs to CompanyY
        mock_jira.get_ticket_by_key = AsyncMock(return_value={
            "key": "UN-295",
            "organizations": [{"name": "CompanyY"}]
        })

        req = LinkExistingIssuesRequest(
            issueKeys=["UN-295"],
            linkType="Relates",
            organization="UniTestJSM2-org"
        )

        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.is_jira_enabled", return_value=True), \
             patch("features.jira.routes.validate_user_session", return_value={"accountType": "agent", "email": "agent@mips.com", "groups": []}):

            resp = await link_existing_issues(ticket_key="UN-4063", request_data=req)
            assert resp["success"] is False
            assert len(resp["linked"]) == 0
            assert len(resp["errors"]) == 1
            assert "only Support Requests from the same organization" in resp["errors"][0]["error"]
            mock_jira.link_issues.assert_not_called()

    asyncio.run(run())


@pytest.mark.asyncio
def test_search_linkable_issues_excludes_eval_access_gf_eval_tickets(jira_client):
    """
    STARLINGEX-697: Test that only Support Request portal tickets can be linked.
    Eval, Access, and GF Eval tickets must NOT be shown even if they belong to the same organization.
    """
    async def run() -> None:
        jira_client.get_all_projects = AsyncMock(return_value={
            "success": True,
            "data": [{"key": "NEWSCRUM", "name": "New Scrum"}, {"key": "UN", "name": "Unified Portal"}]
        })

        mock_parent_resp = {
            "key": "UN-4063",
            "fields": {
                "issuelinks": [],
                "Organizations": [{"name": "UniTestJSM2-org"}]
            }
        }

        mock_picker_resp = {
            "sections": [
                {
                    "issues": [
                        {"key": "UN-5001", "summaryText": "Eval Request"},
                        {"key": "UN-5002", "summaryText": "Access Request"},
                        {"key": "UN-5003", "summaryText": "GF Eval Request"},
                        {"key": "UN-5000", "summaryText": "Incident / Support Case"},
                    ]
                }
            ]
        }

        mock_enrich_resp = {
            "issues": [
                {
                    "key": "UN-5001",
                    "fields": {
                        "summary": "Eval Request",
                        "issuetype": {"name": "Eval License Request"},
                        "status": {"name": "Open"},
                        "priority": {"name": "Medium"},
                        "labels": [],
                        "Organizations": [{"name": "UniTestJSM2-org"}]
                    }
                },
                {
                    "key": "UN-5002",
                    "fields": {
                        "summary": "Access Request",
                        "issuetype": {"name": "Access Request"},
                        "status": {"name": "Open"},
                        "priority": {"name": "Medium"},
                        "labels": [],
                        "Organizations": [{"name": "UniTestJSM2-org"}]
                    }
                },
                {
                    "key": "UN-5003",
                    "fields": {
                        "summary": "GF Eval Request",
                        "issuetype": {"name": "GF Eval Request"},
                        "status": {"name": "Open"},
                        "priority": {"name": "High"},
                        "labels": [],
                        "Organizations": [{"name": "UniTestJSM2-org"}]
                    }
                },
                {
                    "key": "UN-5000",
                    "fields": {
                        "summary": "Incident / Support Case",
                        "issuetype": {"name": "Support Request"},
                        "status": {"name": "Open"},
                        "priority": {"name": "Medium"},
                        "labels": [],
                        "Organizations": [{"name": "UniTestJSM2-org"}]
                    }
                }
            ]
        }

        with patch.object(jira_client, "_make_request", new_callable=AsyncMock) as mock_req:
            mock_req.side_effect = [mock_parent_resp, mock_picker_resp, mock_enrich_resp]

            result = await jira_client.search_linkable_issues(
                query="UN",
                current_issue_key="UN-4063",
                organization="UniTestJSM2-org"
            )

            assert result["success"] is True
            # Only UN-5000 should be returned; UN-5001 (Eval), UN-5002 (Access), UN-5003 (GF Eval) must be excluded
            assert len(result["issues"]) == 1
            assert result["issues"][0]["key"] == "UN-5000"
            assert result["issues"][0]["issueType"] == "Support Request"

    asyncio.run(run())


@pytest.mark.asyncio
def test_link_portal_ticket_blocks_non_support_request_types():
    """
    STARLINGEX-697: Test that link_existing_issues rejects linking an Eval or Access portal ticket.
    """
    async def run() -> None:
        from features.jira.routes import link_existing_issues
        from features.jira.schemas import LinkExistingIssuesRequest

        mock_jira = AsyncMock()
        mock_jira.get_all_projects = AsyncMock(return_value={
            "success": True,
            "data": [{"key": "UN", "name": "Unified Portal"}]
        })
        mock_jira.link_issues = AsyncMock()
        # UN-5001 is from same org but is an Eval ticket
        mock_jira.get_ticket_by_key = AsyncMock(return_value={
            "key": "UN-5001",
            "organizations": [{"name": "UniTestJSM2-org"}],
            "fields": {
                "issuetype": {"name": "Eval License Request"}
            }
        })

        req = LinkExistingIssuesRequest(
            issueKeys=["UN-5001"],
            linkType="Relates",
            organization="UniTestJSM2-org"
        )

        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.is_jira_enabled", return_value=True), \
             patch("features.jira.routes.validate_user_session", return_value={"accountType": "agent", "email": "agent@mips.com", "groups": []}):

            resp = await link_existing_issues(ticket_key="UN-4063", request_data=req)
            assert resp["success"] is False
            assert len(resp["linked"]) == 0
            assert len(resp["errors"]) == 1
            assert "only tickets of type Support Request can be linked" in resp["errors"][0]["error"]
            mock_jira.link_issues.assert_not_called()

    asyncio.run(run())


def test_is_portal_support_request_edge_cases():
    """
    Test that is_portal_support_request rejects None, empty dict, and non-dicts,
    and accepts genuine Support Request tickets.
    """
    from utils.jira_client import is_portal_support_request

    assert is_portal_support_request(None) is False
    assert is_portal_support_request({}) is False
    assert is_portal_support_request("not-a-dict") is False
    assert is_portal_support_request({"issuetype": {"name": "Support Request"}}) is True
    assert is_portal_support_request({"issuetype": {"name": "Submit a request or incident"}}) is True
    assert is_portal_support_request({"issuetype": {"name": "Eval License Request"}}) is False
    assert is_portal_support_request({"issuetype": {"name": "Access Request"}}) is False


@pytest.mark.asyncio
def test_link_portal_ticket_target_fetch_failure_handled_gracefully():
    """
    Test that link_existing_issues handles target ticket retrieval failure without UnboundLocalError.
    """
    async def run() -> None:
        from features.jira.routes import link_existing_issues
        from features.jira.schemas import LinkExistingIssuesRequest

        mock_jira = AsyncMock()
        mock_jira.get_all_projects = AsyncMock(return_value={
            "success": True,
            "data": [{"key": "UN", "name": "Unified Portal"}]
        })
        mock_jira.link_issues = AsyncMock()
        # get_ticket_by_key raises Exception or returns None
        mock_jira.get_ticket_by_key = AsyncMock(side_effect=Exception("Jira API timeout"))

        req = LinkExistingIssuesRequest(
            issueKeys=["UN-9999"],
            linkType="Relates",
            organization="UniTestJSM2-org"
        )

        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.is_jira_enabled", return_value=True), \
             patch("features.jira.routes.validate_user_session", return_value={"accountType": "agent", "email": "agent@mips.com", "groups": []}):

            resp = await link_existing_issues(ticket_key="UN-4063", request_data=req)
            assert resp["success"] is False
            assert len(resp["linked"]) == 0
            assert len(resp["errors"]) == 1
            assert "Could not retrieve ticket details" in resp["errors"][0]["error"]
            mock_jira.link_issues.assert_not_called()

    asyncio.run(run())


# -------------------------------------------------------------
# Tests for _filter_linked_issues_for_customer in routes/jira.py 
# -------------------------------------------------------------

@pytest.mark.asyncio
def test_filter_linked_issues_for_customer_empty_or_none_inputs():
    """
    Test that _filter_linked_issues_for_customer returns original inputs
    when account_id is None/empty, or linked_issues is None/empty,
    without making any calls to jira_client.
    """
    async def run() -> None:
        from routes.jira import _filter_linked_issues_for_customer

        mock_jira = AsyncMock()
        mock_jira.get_user_organizations = AsyncMock()

        sample_issues = [{"jiraId": "UN-100", "organization": "OrgA"}]

        # None account_id
        res1 = await _filter_linked_issues_for_customer(sample_issues, None, mock_jira)
        assert res1 == sample_issues

        # Empty string account_id
        res2 = await _filter_linked_issues_for_customer(sample_issues, "", mock_jira)
        assert res2 == sample_issues

        # None linked_issues
        res3 = await _filter_linked_issues_for_customer(None, "acc-123", mock_jira)
        assert res3 is None

        # Empty linked_issues list
        res4 = await _filter_linked_issues_for_customer([], "acc-123", mock_jira)
        assert res4 == []

        mock_jira.get_user_organizations.assert_not_called()

    asyncio.run(run())


@pytest.mark.asyncio
def test_filter_linked_issues_for_customer_no_customer_orgs():
    """
    Test that if customer has no organizations (or query fails/returns empty),
    linked_issues are returned unfiltered.
    """
    async def run() -> None:
        from routes.jira import _filter_linked_issues_for_customer

        mock_jira = AsyncMock()
        sample_issues = [
            {"jiraId": "UN-100", "organization": "OrgA"},
            {"jiraId": "CORE-200", "organization": "OrgB"}
        ]

        # Case 1: success is False
        mock_jira.get_user_organizations = AsyncMock(return_value={"success": False, "organizations": []})
        res1 = await _filter_linked_issues_for_customer(sample_issues, "acc-1", mock_jira)
        assert res1 == sample_issues

        # Case 2: organizations is empty
        mock_jira.get_user_organizations = AsyncMock(return_value={"success": True, "organizations": []})
        res2 = await _filter_linked_issues_for_customer(sample_issues, "acc-1", mock_jira)
        assert res2 == sample_issues

        # Case 3: organizations contain only empty/whitespace/None names
        mock_jira.get_user_organizations = AsyncMock(return_value={
            "success": True,
            "organizations": [{"name": ""}, {"name": "   "}, None, ""]
        })
        res3 = await _filter_linked_issues_for_customer(sample_issues, "acc-1", mock_jira)
        assert res3 == sample_issues

    asyncio.run(run())


@pytest.mark.asyncio
def test_filter_linked_issues_for_customer_preserves_rd_and_filters_cross_org_portal_tickets():
    """
    Test that:
    1. Non-portal (R&D / Core) tickets are ALWAYS preserved regardless of organization.
    2. Portal tickets (UN-*, ATLPORTAL-*) matching customer's organization are preserved.
    3. Portal tickets with empty/missing organization are preserved.
    4. Portal tickets from a DIFFERENT organization are filtered out.
    """
    async def run() -> None:
        from routes.jira import _filter_linked_issues_for_customer

        mock_jira = AsyncMock()
        mock_jira.get_user_organizations = AsyncMock(return_value={
            "success": True,
            "organizations": [
                {"name": "Alpha Corp"},
                "Beta Technologies"  # string format
            ]
        })

        linked_issues = [
            # 1. R&D ticket (non-portal) with different org -> PRESERVED
            {"jiraId": "CORE-100", "organization": "Unrelated Org", "summary": "R&D 1"},
            # 2. R&D ticket using 'id' field instead of 'jiraId' -> PRESERVED
            {"id": "ENG-200", "organization": "Another Org", "summary": "R&D 2"},
            # 3. Portal ticket with matching customer org -> PRESERVED
            {"jiraId": "ATLPORTAL-10", "organization": "Alpha Corp", "summary": "Portal Same Org"},
            # 4. Portal ticket with matching customer org (substring / case-insensitive) -> PRESERVED
            {"jiraId": "UN-20", "organization": "Beta Technologies Inc", "summary": "UN Matching Org"},
            # 5. Portal ticket with empty organization -> PRESERVED
            {"jiraId": "ATLPORTAL-30", "organization": "", "summary": "Portal No Org"},
            # 6. Portal ticket with None organization -> PRESERVED
            {"jiraId": "UN-40", "organization": None, "summary": "UN None Org"},
            # 7. Portal ticket with DIFFERENT organization -> FILTERED OUT
            {"jiraId": "ATLPORTAL-50", "organization": "Gamma Competitor", "summary": "Cross-org Portal"},
            # 8. UN ticket with DIFFERENT organization -> FILTERED OUT
            {"jiraId": "UN-60", "organization": "Gamma Competitor", "summary": "Cross-org UN"}
        ]

        filtered = await _filter_linked_issues_for_customer(linked_issues, "acc-customer", mock_jira)

        filtered_keys = [it.get("jiraId") or it.get("id") for it in filtered]
        assert "CORE-100" in filtered_keys
        assert "ENG-200" in filtered_keys
        assert "ATLPORTAL-10" in filtered_keys
        assert "UN-20" in filtered_keys
        assert "ATLPORTAL-30" in filtered_keys
        assert "UN-40" in filtered_keys
        assert "ATLPORTAL-50" not in filtered_keys
        assert "UN-60" not in filtered_keys
        assert len(filtered) == 6

    asyncio.run(run())


@pytest.mark.asyncio
def test_filter_linked_issues_for_customer_exception_handling():
    """
    Test that if an unexpected exception occurs (e.g. Jira client error),
    it logs a warning and returns the original linked_issues list without crashing.
    """
    async def run() -> None:
        from routes.jira import _filter_linked_issues_for_customer

        mock_jira = AsyncMock()
        mock_jira.get_user_organizations = AsyncMock(side_effect=Exception("Jira service unavailable"))

        sample_issues = [
            {"jiraId": "ATLPORTAL-10", "organization": "OrgX"},
            {"jiraId": "CORE-99", "organization": "OrgY"}
        ]

        result = await _filter_linked_issues_for_customer(sample_issues, "acc-123", mock_jira)
        # Should gracefully return the original list
        assert result == sample_issues

    asyncio.run(run())


@pytest.mark.asyncio
def test_get_linked_requests_endpoints_filter_for_customer():
    """
    Test that the get_linked_requests route properly applies customer organization filtering:
    - Customer account only sees same-org portal tickets and R&D tickets.
    - Agent account sees all linked tickets including cross-org portal tickets.
    """
    async def run() -> None:
        from features.jira.routes import get_linked_requests, get_all_linked_requests

        mock_jira = AsyncMock()
        mock_jira.get_linked_issues = AsyncMock(return_value={
            "success": True,
            "linked_issues": [
                {"jiraId": "CORE-1", "organization": "OrgA", "summary": "R&D"},
                {"jiraId": "ATLPORTAL-1", "organization": "MyOrg", "summary": "My Portal Ticket"},
                {"jiraId": "ATLPORTAL-2", "organization": "OtherOrg", "summary": "Other Portal Ticket"},
            ],
            "total": 3
        })
        mock_jira.get_user_organizations = AsyncMock(return_value={
            "success": True,
            "organizations": [{"name": "MyOrg"}]
        })

        customer_session = {
            "accountType": "customer",
            "email": "customer@myorg.com",
            "jiraAccountId": "acc-cust-123",
            "groups": []
        }

        # 1. Customer calling get_linked_requests
        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.is_jira_enabled", return_value=True), \
             patch("features.jira.routes.validate_user_session", return_value=customer_session):

            res = await get_linked_requests("ATLPORTAL-1", user_session="dummy")
            assert res["success"] is True
            # Cross-org ATLPORTAL-2 should be filtered out
            keys = [it["jiraId"] for it in res["linked_issues"]]
            assert "CORE-1" in keys
            assert "ATLPORTAL-1" in keys
            assert "ATLPORTAL-2" not in keys

        # 2. Agent calling get_linked_requests (no filtering applied)
        agent_session = {
            "accountType": "agent",
            "email": "agent@mips.com",
            "jiraAccountId": "acc-agent-456",
            "groups": []
        }
        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.is_jira_enabled", return_value=True), \
             patch("features.jira.routes.validate_user_session", return_value=agent_session):

            res_agent = await get_linked_requests("ATLPORTAL-1", user_session="dummy")
            assert res_agent["success"] is True
            keys_agent = [it["jiraId"] for it in res_agent["linked_issues"]]
            assert "ATLPORTAL-2" in keys_agent
            assert len(keys_agent) == 3

        # 3. Customer calling get_all_linked_requests with ticket_key
        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.is_jira_enabled", return_value=True), \
             patch("features.jira.routes.validate_user_session", return_value=customer_session):

            res_all = await get_all_linked_requests(ticket_key="ATLPORTAL-1", user_session="dummy")
            assert res_all["success"] is True
            keys_all = [it["jiraId"] for it in res_all["linked_issues"]]
            assert "ATLPORTAL-2" not in keys_all
            assert len(keys_all) == 2

    asyncio.run(run())


@pytest.mark.asyncio
def test_readonly_agent_cannot_create_or_link_or_unlink():
    """
    Read-only agents (account_type == 'readonlyagent') must receive 403 Forbidden
    when trying to create linked requests, link existing issues, or unlink requests.
    """
    async def run() -> None:
        from features.jira.routes import (
            create_linked_request,
            link_existing_issues,
            unlink_request,
        )
        from features.jira.schemas import CreateLinkedRequest, LinkExistingIssuesRequest

        mock_jira = AsyncMock()
        readonly_session = {
            "email": "readonly@mips.com",
            "accountType": "readonlyagent",
            "jiraAccountId": "acc-ro-123",
            "groups": [],
        }

        with patch("features.jira.routes.get_jira_client", return_value=mock_jira), \
             patch("features.jira.routes.is_jira_enabled", return_value=True), \
             patch("features.jira.routes.validate_user_session", return_value=readonly_session):

            # 1. Create linked request -> 403
            req_data = CreateLinkedRequest(
                projectId="10000",
                issueTypeId="10001",
                priorityId="3",
                summary="Test summary",
                description="Test description",
            )
            res_create = await create_linked_request("UN-100", req_data, user_session="dummy")
            assert res_create.status_code == 403
            body_create = json.loads(res_create.body.decode())
            assert body_create["success"] is False
            assert "Read-only agents" in body_create["error"]

            # 2. Link existing issues -> 403
            link_data = LinkExistingIssuesRequest(issueKeys=["BUG-101"])
            res_link = await link_existing_issues("UN-100", link_data, user_session="dummy")
            assert res_link.status_code == 403
            body_link = json.loads(res_link.body.decode())
            assert body_link["success"] is False
            assert "Read-only agents" in body_link["error"]

            # 3. Unlink request -> 403
            res_unlink = await unlink_request("UN-100", "BUG-101", user_session="dummy")
            assert res_unlink.status_code == 403
            body_unlink = json.loads(res_unlink.body.decode())
            assert body_unlink["success"] is False
            assert "Read-only agents" in body_unlink["error"]

    asyncio.run(run())





