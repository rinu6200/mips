import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.responses import JSONResponse

from features.jira.helpers import submission
from features.jira.helpers.submission import format_agreement_timestamp, post_agreement_acceptance_comment, run_idempotent

SESSION = {"email": "User@Example.com", "displayName": "User One"}
KEY = "6a1f9c2e-4b3d-4e5f-9a8b-7c6d5e4f3a2b"


def _store(claim):
    store = MagicMock()
    store.claim_submission.return_value = claim
    return store


@pytest.mark.asyncio
async def test_first_call_runs_handler_and_stores_its_response():
    store = _store(None)
    handler = AsyncMock(return_value=JSONResponse(status_code=201, content={"success": True, "issueKey": "UN-1"}))

    with patch.object(submission, "_draft_store", return_value=store):
        result = await run_idempotent("training-request", KEY, SESSION, handler)

    assert result.status_code == 201
    store.claim_submission.assert_called_once_with("user@example.com", f"training-request#{KEY}")
    store.complete_submission.assert_called_once_with(
        "user@example.com", f"training-request#{KEY}", "UN-1", response={"success": True, "issueKey": "UN-1"}
    )


@pytest.mark.asyncio
async def test_repeat_returns_stored_response_without_running_handler():
    stored = json.dumps({"success": True, "ticket": {"key": "UN-1"}})
    store = _store({"status": "created", "issueKey": "UN-1", "response": stored})
    handler = AsyncMock()

    with patch.object(submission, "_draft_store", return_value=store):
        result = await run_idempotent("support-request", KEY, SESSION, handler)

    handler.assert_not_called()
    assert result == {"success": True, "ticket": {"key": "UN-1"}, "duplicateSubmission": True}


@pytest.mark.asyncio
async def test_repeat_while_first_call_runs_returns_409():
    handler = AsyncMock()
    with patch.object(submission, "_draft_store", return_value=_store({"status": "pending"})):
        result = await run_idempotent("support-request", KEY, SESSION, handler)

    handler.assert_not_called()
    assert result.status_code == 409
    assert json.loads(result.body)["code"] == "submission_in_progress"


@pytest.mark.asyncio
@pytest.mark.parametrize("outcome", [
    JSONResponse(status_code=400, content={"success": False, "error": "bad"}),
    {"success": False, "error": "bad"},
])
async def test_failed_call_releases_the_key(outcome):
    store = _store(None)
    with patch.object(submission, "_draft_store", return_value=store):
        await run_idempotent("gf-eval-request", KEY, SESSION, AsyncMock(return_value=outcome))

    store.release_submission.assert_called_once_with("user@example.com", f"gf-eval-request#{KEY}")
    store.complete_submission.assert_not_called()


@pytest.mark.asyncio
async def test_without_key_the_handler_just_runs():
    store = _store(None)
    with patch.object(submission, "_draft_store", return_value=store):
        assert await run_idempotent("support-request", None, SESSION, AsyncMock(return_value={"success": True})) == {"success": True}
    store.claim_submission.assert_not_called()


@pytest.mark.asyncio
async def test_invalid_key_is_rejected():
    handler = AsyncMock()
    result = await run_idempotent("support-request", "bad key!", SESSION, handler)
    assert result.status_code == 400
    handler.assert_not_called()


def test_agreement_timestamp_uses_jira_created_time_in_requester_zone():
    assert format_agreement_timestamp("2026-12-21T09:45:14.000+0000", "Asia/Kolkata") == "Dec 21, 2026, 03:15:14 PM IST"
    assert format_agreement_timestamp("2026-12-21T09:45:14.000+0000", "Not/AZone") == "Dec 21, 2026, 09:45:14 AM UTC"


@pytest.mark.asyncio
async def test_agreement_comment_text_matches_what_the_portal_parses():
    jira = MagicMock()
    jira.add_platform_comment = AsyncMock(return_value={"success": True})
    with patch("services.activity_logger.log_comment_activity", new_callable=AsyncMock):
        posted = await post_agreement_acceptance_comment(
            jira, "UN-1", {"email": "a@b.com", "displayName": "A"}, "Software Evaluation Agreement",
            "May 29, 2026", "2026-12-21T09:45:14.000+0000", "UTC",
        )

    assert posted is True
    body = json.dumps(jira.add_platform_comment.call_args.kwargs["body_adf"])
    assert "a@b.com accepted the Software Evaluation Agreement on Dec 21, 2026, 09:45:14 AM UTC (Agreement Version: May 29, 2026)" in body
    assert jira.add_platform_comment.call_args.kwargs["public"] is True


@pytest.mark.asyncio
async def test_support_ticket_route_returns_the_first_ticket_for_a_repeated_key():
    from features.jira import routes

    store = _store({"status": "created", "issueKey": "UN-9", "response": json.dumps({"success": True, "ticket": {"key": "UN-9"}})})
    create = AsyncMock()
    with patch.object(routes, "get_user_session_data", return_value=SESSION), \
         patch.object(routes, "create_support_request", create), \
         patch.object(submission, "_draft_store", return_value=store):
        result = await routes.create_ticket(request=MagicMock(), user_session="cookie", idempotency_key=KEY)

    create.assert_not_called()
    assert result["ticket"]["key"] == "UN-9" and result["duplicateSubmission"] is True


@pytest.mark.asyncio
async def test_unhandled_error_keeps_the_key_pending():
    store = _store(None)
    with patch.object(submission, "_draft_store", return_value=store):
        with pytest.raises(RuntimeError):
            await run_idempotent("support-request", KEY, SESSION, AsyncMock(side_effect=RuntimeError("after create")))

    store.release_submission.assert_not_called()
    store.complete_submission.assert_not_called()
