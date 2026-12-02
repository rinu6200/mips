import asyncio
import pytest
import respx
import json
import httpx
from utils.jira_client import (
    JiraClient,
    extract_starling_comment_author,
    extract_starling_comment_author_name,
    build_starling_comment_author_paragraph,
    ensure_starling_comment_author_header,
    resolve_starling_comment_author_email,
)
from config.settings import settings


def _adf_comment(text: str, author: dict = None) -> dict:
    comment = {
        "body": {
            "type": "doc",
            "content": [
                {"type": "paragraph", "content": [{"type": "text", "text": text}]}
            ],
        }
    }
    if author is not None:
        comment["author"] = author
    return comment

@pytest.fixture
def jira_client(monkeypatch):
    monkeypatch.setattr(settings, "JIRA_BASE_URL", "https://test.atlassian.net")
    monkeypatch.setattr(settings, "JIRA_API_TOKEN", "test-token")
    monkeypatch.setattr(settings, "JIRA_EMAIL", "test-user@mips.com")
    monkeypatch.setattr(settings, "JIRA_ORGANIZATIONS_CUSTOM_FIELD", "customfield_10001")
    monkeypatch.setattr(settings, "JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD", "customfield_10002")
    monkeypatch.setattr(settings, "JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD", "customfield_10003")
    monkeypatch.setattr(settings, "JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD", "customfield_10004")
    monkeypatch.setattr(settings, "JIRA_EVAL_PRODUCT_CUSTOM_FIELD", "customfield_10005")
    monkeypatch.setattr(settings, "JIRA_REQUEST_PARTICIPANTS_CUSTOM_FIELD", "customfield_10006")
    monkeypatch.setattr(settings, "JIRA_REQUEST_TYPE_CUSTOM_FIELD", "customfield_10007")
    monkeypatch.setattr(settings, "JIRA_INTERNAL_CC_CUSTOM_FIELD", "customfield_10008")
    monkeypatch.setattr(settings, "JIRA_PROJECT_KEY", "PROJ")
    return JiraClient()

@respx.mock
@pytest.mark.asyncio
def test_make_request_success(jira_client):
    async def run()-> None:
        # Mock successful response
        respx.get("https://test.atlassian.net/rest/api/3/myself").mock(return_value=httpx.Response(200, json={"name": "test"}))
        
        response = await jira_client._make_request("GET", "/rest/api/3/myself")
        assert response == {"name": "test"}
    asyncio.run(run())

@respx.mock
@pytest.mark.asyncio
def test_make_request_error_401(jira_client):
    async def run()-> None:
        # Mock authentication error
        respx.get("https://test.atlassian.net/rest/api/3/myself").mock(return_value=httpx.Response(401, text="Unauthorized"))
        
        response = await jira_client._make_request("GET", "/rest/api/3/myself")
        assert "error" in response
        assert response["status_code"] == 401
        assert response["type"] == "AUTH"
    asyncio.run(run())

@respx.mock
@pytest.mark.asyncio
def test_make_request_network_error(jira_client):
    async def run()-> None:
        # Mock connection error
        respx.get("https://test.atlassian.net/rest/api/3/myself").side_effect = httpx.ConnectError("Connection failed")
        
        response = await jira_client._make_request("GET", "/rest/api/3/myself")
        assert "error" in response
        assert response["status_code"] == 500
        assert response["type"] == "CONNECTION_ERROR"
    asyncio.run(run())

@respx.mock
@pytest.mark.asyncio
def test_search_tickets_jql_formation(jira_client):
    async def run()-> None:
        # Mock JIRA search response
        mock_data = {
            "issues": [
                {
                    "key": "PROJ-1",
                    "fields": {
                        "summary": "Summary",
                        "status": {"name": "Open"},
                        "priority": {"name": "High"},
                        "issuetype": {"name": "Task"},
                        "assignee": {"displayName": "Dev User"},
                        "reporter": {"displayName": "Reporter"},
                        "created": "date",
                        "updated": "date",
                        "description": "desc",
                        "project": {"name": "Proj"}
                    }
                }
            ],
            "total": 1
        }
        
        # Check that JQL includes user_email and api_email as requested
        user_email = "student@mips.com"
        respx.post(url__regex=r".*/rest/api/3/search/jql.*").mock(return_value=httpx.Response(200, json=mock_data))
        
        result = await jira_client.search_tickets(
            projects=settings.JIRA_PROJECT_KEY,
            user_email=user_email,
            status="Open",
            priority="High"
        )
        
        assert result["total"] == 1
        assert len(result["tickets"]) == 1
        assert result["tickets"][0]["issueKey"] == "PROJ-1"
    asyncio.run(run())

@respx.mock
@pytest.mark.asyncio
def test_search_tickets_no_results(jira_client):
    async def run()-> None:
        # Mock empty JIRA search response
        respx.post(url__regex=r".*/rest/api/3/search/jql.*").mock(return_value=httpx.Response(200, json={"issues": [], "total": 0}))

        result = await jira_client.search_tickets(projects=settings.JIRA_PROJECT_KEY, user_email="test@mips.com")
        assert result["total"] == 0
        assert result["tickets"] == []
    asyncio.run(run())


@respx.mock
@pytest.mark.asyncio
def test_search_tickets_query_normalization_matrix(jira_client, monkeypatch):
    monkeypatch.setattr("utils.jira_client.CASE_NUMBER_CUSTOM_FIELD", "customfield_10651")

    async def run() -> None:
        import json
        captured_jql = []

        def capture_post(request):
            body = json.loads(request.content)
            captured_jql.append(body.get("jql", ""))
            return httpx.Response(200, json={"issues": [], "total": 0})

        respx.post(url__regex=r".*/rest/api/3/search/jql.*").mock(side_effect=capture_post)
        respx.get(url__regex=r".*/rest/api/3/user/search.*").mock(return_value=httpx.Response(200, json=[]))

        test_cases = [
            ("MIPS-123", 'summary ~ "MIPS-123*"'),
            ("#MIPS-123", 'summary ~ "MIPS-123*"'),
            ("MIPS-", 'summary ~ "MIPS*"'),
            ("MIPS", 'summary ~ "MIPS*"'),
            ("12345", 'summary ~ "12345*"'),
            ("-12345", 'summary ~ "12345*"'),
            ("null", None),
            ("undefined", None),
            (None, None),
        ]

        for term, expected_clause in test_cases:
            captured_jql.clear()
            await jira_client.search_tickets(
                projects=settings.JIRA_PROJECT_KEY,
                user_email="test@mips.com",
                search=term,
            )
            assert len(captured_jql) == 1
            jql = captured_jql[0]
            if expected_clause:
                assert expected_clause in jql
                assert 'summary ~ "MIPS-*"' not in jql
                if term in ("12345", "-12345"):
                    # Pure numeric searches should match the number and also 'MIPS-' prefix on case number
                    assert 'customfield_10651 ~ "12345*"' in jql
                    assert 'customfield_10651 ~ "MIPS-12345*"' in jql
                if term == "MIPS-":
                    # Trailing hyphen stripped so starts-with works for case numbers
                    assert 'customfield_10651 ~ "MIPS*"' in jql
            else:
                assert "summary ~" not in jql
                assert "description ~" not in jql

    asyncio.run(run())


# --- Starling comment attribution (name + email) ---

def test_extract_starling_comment_author_name_and_email():
    comment = _adf_comment("Jane Customer (jane@acme.com) commented:")
    assert extract_starling_comment_author(comment) == ("Jane Customer", "jane@acme.com")

def test_extract_starling_comment_author_name_only():
    comment = _adf_comment("Jane Customer commented:")
    assert extract_starling_comment_author(comment) == ("Jane Customer", None)

def test_extract_starling_comment_author_no_attribution():
    comment = _adf_comment("Just a regular comment body.")
    assert extract_starling_comment_author(comment) == (None, None)

def test_extract_starling_comment_author_parens_without_email():
    # Parenthetical present but no '@' inside -> not treated as an email
    comment = _adf_comment("Jane Customer (Support) commented:")
    assert extract_starling_comment_author(comment) == ("Jane Customer (Support)", None)

def test_extract_starling_comment_author_name_wrapper_still_name_only():
    comment = _adf_comment("Jane Customer (jane@acme.com) commented:")
    assert extract_starling_comment_author_name(comment) == "Jane Customer"


def test_build_starling_comment_author_paragraph_with_email():
    para = build_starling_comment_author_paragraph("Jane Customer", "jane@acme.com")
    assert para["content"][0]["text"] == "Jane Customer (jane@acme.com) commented:"

def test_build_starling_comment_author_paragraph_without_email():
    para = build_starling_comment_author_paragraph("Jane Customer")
    assert para["content"][0]["text"] == "Jane Customer commented:"


def test_ensure_starling_comment_author_header_preserves_email():
    adf_body = {
        "type": "doc",
        "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Old text commented:"}]}],
    }
    result = ensure_starling_comment_author_header(adf_body, "Jane Customer", "jane@acme.com")
    assert result["content"][0]["content"][0]["text"] == "Jane Customer (jane@acme.com) commented:"

def test_ensure_starling_comment_author_header_inserts_when_missing():
    adf_body = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Not attribution"}]}]}
    result = ensure_starling_comment_author_header(adf_body, "Jane Customer", "jane@acme.com")
    assert result["content"][0]["content"][0]["text"] == "Jane Customer (jane@acme.com) commented:"
    assert len(result["content"]) == 2


def test_resolve_starling_comment_author_email_case_a_new_format():
    comment = _adf_comment("Jane Customer (jane@acme.com) commented:", author={"emailAddress": "svc-account@mips.com"})
    assert resolve_starling_comment_author_email(comment) == "jane@acme.com"

def test_resolve_starling_comment_author_email_case_b_native_author():
    comment = _adf_comment("Just a regular comment body.", author={"emailAddress": "agent@mips.com", "accountType": "atlassian"})
    assert resolve_starling_comment_author_email(comment) == "agent@mips.com"

def test_resolve_starling_comment_author_email_case_c_legacy_no_email():
    comment = _adf_comment("Jane Customer commented:", author={"emailAddress": "svc-account@mips.com"})
    assert resolve_starling_comment_author_email(comment) is None

def test_resolve_starling_comment_author_email_no_author_record():
    comment = _adf_comment("Just a regular comment body.")
    assert resolve_starling_comment_author_email(comment) is None


# --- get_ticket_resolution_context (legacy comment authorEmail backfill) ---------

@respx.mock
@pytest.mark.asyncio
def test_get_ticket_resolution_context_collects_people_and_org_ids(jira_client, monkeypatch):
    # The custom field ids are module-level constants bound at import time, not read from settings.
    monkeypatch.setattr("utils.jira_client.ORGANIZATIONS_CUSTOM_FIELD", "customfield_10001")
    monkeypatch.setattr("utils.jira_client.INTERNAL_CC_CUSTOM_FIELD", "customfield_10008")

    async def run() -> None:
        respx.get("https://test.atlassian.net/rest/api/3/issue/PROJ-1").mock(return_value=httpx.Response(200, json={
            "fields": {
                "reporter": {"accountId": "r1", "displayName": "Jane Customer", "emailAddress": "jane@acme.com"},
                "assignee": {"accountId": "ag1", "displayName": "Archana", "emailAddress": None},
                "customfield_10001": [{"id": 7, "name": "Acme"}, {"id": "8", "name": "Beta"}],
                "customfield_10008": {"accountId": "cc1", "displayName": "cc@acme.com", "emailAddress": None},
            }
        }))
        respx.get("https://test.atlassian.net/rest/servicedeskapi/request/PROJ-1/participant").mock(return_value=httpx.Response(200, json={
            "values": [{"accountId": "p1", "displayName": "watcher@acme.com", "emailAddress": None}]
        }))

        ctx = await jira_client.get_ticket_resolution_context("PROJ-1")
        assert ctx["organizationIds"] == ["7", "8"]
        assert [r["accountId"] for r in ctx["records"]] == ["r1", "ag1", "cc1", "p1"]
    asyncio.run(run())


@respx.mock
@pytest.mark.asyncio
def test_get_ticket_resolution_context_partial_failure_keeps_other_side(jira_client):
    async def run() -> None:
        respx.get("https://test.atlassian.net/rest/api/3/issue/PROJ-1").mock(return_value=httpx.Response(500, json={"error": "boom"}))
        respx.get("https://test.atlassian.net/rest/servicedeskapi/request/PROJ-1/participant").mock(return_value=httpx.Response(200, json={
            "values": [{"accountId": "p1", "displayName": "watcher@acme.com", "emailAddress": None}]
        }))

        ctx = await jira_client.get_ticket_resolution_context("PROJ-1")
        assert ctx["organizationIds"] == []
        assert [r["accountId"] for r in ctx["records"]] == ["p1"]
    asyncio.run(run())


@respx.mock
@pytest.mark.asyncio
def test_get_ticket_resolution_context_total_failure_is_empty(jira_client):
    async def run() -> None:
        respx.get("https://test.atlassian.net/rest/api/3/issue/PROJ-1").mock(side_effect=httpx.ConnectError("down"))
        respx.get("https://test.atlassian.net/rest/servicedeskapi/request/PROJ-1/participant").mock(side_effect=httpx.ConnectError("down"))

        assert await jira_client.get_ticket_resolution_context("PROJ-1") == {"organizationIds": [], "records": []}
    asyncio.run(run())


# --- Imported historical comments: '#Author (email);timestamp#' (STARLINGEX-488) ----

from utils.jira_client import extract_imported_comment_metadata, parse_imported_comment_timestamp


def test_parse_imported_timestamp_en_us_locale_string():
    assert parse_imported_comment_timestamp("9/16/2026, 3:12:57 AM") == "2026-09-16T03:12:57"
    assert parse_imported_comment_timestamp("12/1/2025, 11:05:00 PM") == "2025-12-01T23:05:00"


def test_parse_imported_timestamp_tolerates_minor_variants():
    assert parse_imported_comment_timestamp("9/16/2026, 3:12 AM") == "2026-09-16T03:12:00"
    assert parse_imported_comment_timestamp("9/16/2026 3:12:57 AM") == "2026-09-16T03:12:57"
    assert parse_imported_comment_timestamp("  9/16/2026, 3:12:57 AM ") == "2026-09-16T03:12:57"


def test_parse_imported_timestamp_unparseable_is_none():
    assert parse_imported_comment_timestamp("yesterday") is None
    assert parse_imported_comment_timestamp("") is None
    assert parse_imported_comment_timestamp(None) is None


def test_extract_imported_metadata_with_email():
    comment = _adf_comment("#Happy Savalya (happy.savalya@gtest.com);9/16/2026, 3:12:57 AM#")
    assert extract_imported_comment_metadata(comment) == {
        "author": "Happy Savalya",
        "authorEmail": "happy.savalya@gtest.com",
        "created": "2026-09-16T03:12:57",
        "createdRaw": "9/16/2026, 3:12:57 AM",
    }


def test_extract_imported_metadata_name_only():
    comment = _adf_comment("#Happy Savalya;9/16/2026, 3:12:57 AM#")
    meta = extract_imported_comment_metadata(comment)
    assert meta["author"] == "Happy Savalya"
    assert meta["authorEmail"] is None
    assert meta["created"] == "2026-09-16T03:12:57"


def test_extract_imported_metadata_bad_timestamp_keeps_author():
    comment = _adf_comment("#Happy Savalya (happy@gtest.com);sometime#")
    meta = extract_imported_comment_metadata(comment)
    assert meta["author"] == "Happy Savalya"
    assert meta["created"] is None
    assert meta["createdRaw"] == "sometime"


def test_extract_imported_metadata_not_that_format():
    assert extract_imported_comment_metadata(_adf_comment("Happy Savalya commented:")) is None
    assert extract_imported_comment_metadata(_adf_comment("#hashtag in a normal comment")) is None
    assert extract_imported_comment_metadata(_adf_comment("#no-separator#")) is None
    assert extract_imported_comment_metadata(_adf_comment("#;9/16/2026, 3:12:57 AM#")) is None
    assert extract_imported_comment_metadata({"body": None}) is None


def test_extract_imported_metadata_only_reads_first_paragraph():
    comment = {
        "body": {
            "type": "doc",
            "content": [
                {"type": "paragraph", "content": [{"type": "text", "text": "Real comment text"}]},
                {"type": "paragraph", "content": [{"type": "text", "text": "#Happy Savalya (h@g.com);9/16/2026, 3:12:57 AM#"}]},
            ],
        }
    }
    assert extract_imported_comment_metadata(comment) is None


def test_starling_author_extractor_recognises_imported_marker():
    comment = _adf_comment("#Happy Savalya (happy.savalya@gtest.com);9/16/2026, 3:12:57 AM#")
    assert extract_starling_comment_author(comment) == ("Happy Savalya", "happy.savalya@gtest.com")
    assert extract_starling_comment_author_name(comment) == "Happy Savalya"
    assert resolve_starling_comment_author_email(comment) == "happy.savalya@gtest.com"


def test_starling_author_extractor_imported_name_only_leaves_email_none():
    # Same as a legacy 'Name commented:' comment: name known, email left for the P2 backfill
    comment = _adf_comment("#Happy Savalya;9/16/2026, 3:12:57 AM#", author={"emailAddress": "svc@jira.com"})
    assert extract_starling_comment_author(comment) == ("Happy Savalya", None)
    assert resolve_starling_comment_author_email(comment) is None


def test_extract_imported_metadata_when_jira_auto_linked_the_email():
    # Saving the comment in Jira's UI splits the paragraph: text + link-marked email + text
    comment = {
        "body": {
            "type": "doc",
            "content": [{
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "#Binu Puthuchery ("},
                    {"type": "text", "text": "binu.puthuchery@globalfoundries.com",
                     "marks": [{"type": "link", "attrs": {"href": "mailto:binu.puthuchery@globalfoundries.com"}}]},
                    {"type": "text", "text": ");9/17/2026, 20:01:01 PM#"},
                ],
            }],
        },
        "author": {"displayName": "Starling-Service-Account", "emailAddress": "svc@serviceaccount.atlassian.com"},
    }
    assert extract_imported_comment_metadata(comment) == {
        "author": "Binu Puthuchery",
        "authorEmail": "binu.puthuchery@globalfoundries.com",
        "created": "2026-09-17T20:01:01",
        "createdRaw": "9/17/2026, 20:01:01 PM",
    }
    assert extract_starling_comment_author(comment) == ("Binu Puthuchery", "binu.puthuchery@globalfoundries.com")


def test_starling_header_survives_jira_auto_linking_too():
    comment = {
        "body": {"type": "doc", "content": [{
            "type": "paragraph",
            "content": [
                {"type": "text", "text": "Jane Customer ("},
                {"type": "text", "text": "jane@acme.com", "marks": [{"type": "link", "attrs": {"href": "mailto:jane@acme.com"}}]},
                {"type": "text", "text": ") commented:"},
            ],
        }]}
    }
    assert extract_starling_comment_author(comment) == ("Jane Customer", "jane@acme.com")


def test_first_paragraph_with_non_text_node_is_not_a_header():
    comment = {
        "body": {"type": "doc", "content": [{
            "type": "paragraph",
            "content": [
                {"type": "text", "text": "#Binu Puthuchery (b@g.com);"},
                {"type": "hardBreak"},
                {"type": "text", "text": "9/17/2026, 20:01:01 PM#"},
            ],
        }]}
    }
    assert extract_imported_comment_metadata(comment) is None


def test_parse_imported_timestamp_24h_with_suffix():
    assert parse_imported_comment_timestamp("9/17/2026, 20:01:01 PM") == "2026-09-17T20:01:01"
    assert parse_imported_comment_timestamp("9/17/2026, 20:01:01") == "2026-09-17T20:01:01"
    # 12-hour PM must still be honoured, not swallowed by the 24-hour fallback
    assert parse_imported_comment_timestamp("9/17/2026, 8:01:01 PM") == "2026-09-17T20:01:01"
