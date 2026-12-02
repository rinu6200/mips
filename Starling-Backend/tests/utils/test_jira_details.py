import pytest
import asyncio
from unittest.mock import AsyncMock, patch
from utils.jira_client import JiraClient

@pytest.fixture
def jira_client():
    return JiraClient()

@pytest.mark.asyncio
def test_get_ticket_full_details_success(jira_client):
    async def run()-> None:
        """
        Test successful retrieval of complete ticket details
        """
        issue_key = "UN-14"
        
        # Mock Core JQL response
        mock_core_resp = {
            "issues": [{
                "fields": {
                    "summary": "Full Detail Test",
                    "description": "Comprehensive report details",
                    "status": {"name": "In Progress"},
                    "priority": {"name": "High"},
                    "project": {"name": "UniTeamJSM"},
                    "reporter": {"displayName": "User A"},
                    "assignee": None, # Unassigned case
                    "labels": ["test"],
                    "created": "2026-03-25T10:00:00.000+0000",
                    "attachment": [{"filename": "doc.pdf"}],
                    "issuelinks": [],
                    "comment": {"comments": []}
                }
            }]
        }
        
        # Mock Participants response
        mock_participants_resp = {
            "values": [
                {"displayName": "Watcher One", "emailAddress": "w1@example.com"}
            ]
        }
        
        # Mock KB response
        mock_kb_resp = {
            "values": [
                {"title": "How to debug", "source": {"url": "https://kb.example.com/debug"}}
            ]
        }
        
        async def side_effect(method, endpoint, params=None, **kwargs):
            if "/search/jql" in endpoint:
                return mock_core_resp
            if "/participant" in endpoint:
                return mock_participants_resp
            if "/knowledgebase/article" in endpoint:
                return mock_kb_resp
            return {}

        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            mocked_request.side_effect = side_effect
            
            result = await jira_client.get_ticket_full_details(issue_key)
        
        assert result is not None
        assert result["key"] == issue_key
        assert result["summary"] == "Full Detail Test"
        assert result["assignee"] == "Unassigned"
        assert result["watchers"] == [
            {"displayName": "Watcher One", "emailAddress": "w1@example.com", "accountId": None}
        ]
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_ticket_full_details_not_found(jira_client):
    async def run()-> None:
        """
        Test behavior when ticket does not exist
        """
        issue_key = "MISSING-404"
        mock_core_resp = {"issues": []}
        
        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            mocked_request.return_value = mock_core_resp
            
            result = await jira_client.get_ticket_full_details(issue_key)
            assert result is None
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_ticket_full_details_api_error(jira_client):
    async def run()-> None:
        """
        Test behavior when Jira API returns an error
        """
        issue_key = "ERROR-500"
        mock_error_resp = {"error": "Internal Server Error", "status_code": 500}
        
        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            mocked_request.return_value = mock_error_resp
            
            result = await jira_client.get_ticket_full_details(issue_key)
            assert result is None
    asyncio.run(run())

@pytest.mark.asyncio
def test_get_ticket_full_details_mixed_nulls(jira_client):
    async def run()-> None:
        """
        Test safely handling partially missing fields
        """
        issue_key = "NULL-FIELD-TEST"
        mock_core_resp = {
            "issues": [{
                "fields": {
                    "summary": "Null Field Test",
                    "status": None,
                    "priority": None,
                    "project": None,
                    "reporter": None,
                    "assignee": None
                }
            }]
        }
        
        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            # Others return empty values
            mocked_request.side_effect = lambda m, e, p=None, **k: mock_core_resp if "/search/jql" in e else {}

            result = await jira_client.get_ticket_full_details(issue_key)

            assert result is not None
            assert result["status"] == "Unknown"
            assert result["priority"] == "Medium"
            assert result["reporter"] == "Unknown"
            assert result["assignee"] == "Unassigned"
    asyncio.run(run())


def _raw_comment(comment_id: str, text: str, author: dict) -> dict:
    return {
        "id": comment_id,
        "body": {
            "type": "doc",
            "content": [{"type": "paragraph", "content": [{"type": "text", "text": text}]}],
        },
        "created": "2026-01-01T00:00:00.000+0000",
        "updated": "2026-01-01T00:00:00.000+0000",
        "author": author,
        "jsmPublic": True,
    }


@pytest.mark.asyncio
def test_get_issue_comments_authorEmail_new_format(jira_client):
    """Comment posted with the new '{name} (email) commented:' header -> authorEmail parsed from body."""
    async def run() -> None:
        raw_comment = _raw_comment(
            "1",
            "Jane Customer (jane@acme.com) commented:",
            {"displayName": "Service Account", "emailAddress": "svc@mips.com", "accountType": "app"},
        )

        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            mocked_request.return_value = {"comments": [raw_comment], "total": 1}
            comments = await jira_client.get_issue_comments("PROJ-1", attachments=[])

        assert comments[0]["author"] == "Jane Customer"
        assert comments[0]["authorEmail"] == "jane@acme.com"
    asyncio.run(run())


@pytest.mark.asyncio
def test_get_issue_comments_authorEmail_native_author(jira_client):
    """Comment never posted through Starling -> authorEmail resolved from Jira's own author record."""
    async def run() -> None:
        raw_comment = _raw_comment(
            "2",
            "This is a direct Jira comment.",
            {"displayName": "Agent Smith", "emailAddress": "agent@mips.com", "accountType": "atlassian"},
        )

        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            mocked_request.return_value = {"comments": [raw_comment], "total": 1}
            comments = await jira_client.get_issue_comments("PROJ-1", attachments=[])

        assert comments[0]["author"] == "Agent Smith"
        assert comments[0]["authorEmail"] == "agent@mips.com"
    asyncio.run(run())


@pytest.mark.asyncio
def test_get_issue_comments_authorEmail_legacy_no_email(jira_client):
    """Legacy Starling comment (name only, no embedded email) -> authorEmail stays null (P2 will backfill)."""
    async def run() -> None:
        raw_comment = _raw_comment(
            "3",
            "Jane Legacy commented:",
            {"displayName": "Service Account", "emailAddress": "svc@mips.com", "accountType": "app"},
        )

        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            mocked_request.return_value = {"comments": [raw_comment], "total": 1}
            comments = await jira_client.get_issue_comments("PROJ-1", attachments=[])

        assert comments[0]["author"] == "Jane Legacy"
        assert comments[0]["authorEmail"] is None
    asyncio.run(run())


@pytest.mark.asyncio
def test_get_issue_comments_imported_marker_sets_author_email_created_and_strips_body(jira_client):
    """Imported '#Author (email);timestamp#' comment -> original author/email/time, marker paragraph removed."""
    async def run() -> None:
        raw_comment = _raw_comment(
            "7",
            "#Happy Savalya (happy.savalya@gtest.com);9/16/2026, 3:12:57 AM#",
            {"displayName": "Import Service", "emailAddress": None, "accountType": "app"},
        )
        raw_comment["body"]["content"].append(
            {"type": "paragraph", "content": [{"type": "text", "text": "Original comment text"}]}
        )
        raw_comment["created"] = "2026-09-17T10:00:00.000+0000"
        raw_comment["updated"] = "2026-09-17T10:00:00.000+0000"

        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            mocked_request.return_value = {"comments": [raw_comment], "total": 1}
            comments = await jira_client.get_issue_comments("PROJ-1", attachments=[])

        c = comments[0]
        assert c["author"] == "Happy Savalya"
        assert c["authorEmail"] == "happy.savalya@gtest.com"
        assert c["created"] == "2026-09-16T03:12:57"          # original time, naive ISO
        assert c["importedCreated"] == "9/16/2026, 3:12:57 AM"
        assert c["updated"] == "2026-09-17T10:00:00.000+0000"  # Jira's own, untouched
        assert c["edited"] is False                            # computed from Jira's created/updated, not ours
        assert [n["content"][0]["text"] for n in c["body"]["content"]] == ["Original comment text"]
    asyncio.run(run())


@pytest.mark.asyncio
def test_get_issue_comments_imported_marker_unparseable_time_keeps_jira_created(jira_client):
    async def run() -> None:
        raw_comment = _raw_comment(
            "8",
            "#Happy Savalya (happy@gtest.com);sometime last year#",
            {"displayName": "Import Service", "emailAddress": None},
        )
        raw_comment["created"] = "2026-09-17T10:00:00.000+0000"

        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            mocked_request.return_value = {"comments": [raw_comment], "total": 1}
            comments = await jira_client.get_issue_comments("PROJ-1", attachments=[])

        c = comments[0]
        assert c["author"] == "Happy Savalya"
        assert c["created"] == "2026-09-17T10:00:00.000+0000"
        assert c["importedCreated"] == "sometime last year"
        assert c["body"]["content"] == []  # marker still stripped
    asyncio.run(run())


@pytest.mark.asyncio
def test_get_issue_comments_non_imported_comment_has_no_imported_field(jira_client):
    async def run() -> None:
        raw_comment = _raw_comment("9", "Jane Customer (jane@acme.com) commented:", {"displayName": "Svc"})
        with patch.object(JiraClient, '_make_request', new_callable=AsyncMock) as mocked_request:
            mocked_request.return_value = {"comments": [raw_comment], "total": 1}
            comments = await jira_client.get_issue_comments("PROJ-1", attachments=[])
        assert "importedCreated" not in comments[0]
        assert len(comments[0]["body"]["content"]) == 1  # 'commented:' header is left for the frontend, as before
    asyncio.run(run())
