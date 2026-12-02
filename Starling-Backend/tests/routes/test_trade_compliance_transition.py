"""Trade-compliance gates on evaluation status changes."""

from config.settings import settings
from features.jira.services.eval_service import trade_compliance_transition_block_reason

GTC_EMAIL = "gtc.reviewer@example.com"
REQUESTOR_EMAIL = "requestor@example.com"
OTHER_EMAIL = "agent@example.com"

ISSUE = {
    "reporter": {"emailAddress": REQUESTOR_EMAIL, "accountId": "requestor-account"},
}


def _allow(monkeypatch, email, from_status, to_status, issue=None):
    monkeypatch.setattr(settings, "TRADE_COMPLIANCE_USERS", GTC_EMAIL)
    return trade_compliance_transition_block_reason(
        {"email": email, "accountId": "session-account"},
        issue or ISSUE,
        from_status,
        to_status,
    )


def test_non_gtc_cannot_send_request_back_for_rework(monkeypatch):
    reason = _allow(
        monkeypatch,
        OTHER_EMAIL,
        "Pending Trade Compliance Approval",
        "Sent back to requestor for rework",
    )
    assert reason == "Only trade compliance users can move a request into this status"


def test_non_gtc_cannot_leave_trade_compliance_status(monkeypatch):
    reason = _allow(
        monkeypatch,
        OTHER_EMAIL,
        "GTC Awaiting Information",
        "In Progress",
    )
    assert reason == "Only trade compliance users can change the status of this request"


def test_gtc_user_can_send_request_back(monkeypatch):
    assert _allow(
        monkeypatch,
        "  GTC.Reviewer@example.com ",
        "Pending Trade Compliance Approval",
        "Sent back to requestor for rework",
    ) is None


def test_requestor_can_resubmit(monkeypatch):
    assert _allow(
        monkeypatch,
        REQUESTOR_EMAIL,
        "Sent back to requestor for rework",
        "Resubmitted for review",
    ) is None


def test_requestor_matched_by_account_id_when_email_missing(monkeypatch):
    issue = {"reporter": {"accountId": "requestor-account"}}
    monkeypatch.setattr(settings, "TRADE_COMPLIANCE_USERS", GTC_EMAIL)
    reason = trade_compliance_transition_block_reason(
        {"email": "different@example.com", "accountId": "requestor-account"},
        issue,
        "Sent back to requestor for rework",
        "Resubmitted for review",
    )
    assert reason is None


def test_gtc_user_who_is_not_requestor_cannot_resubmit(monkeypatch):
    reason = _allow(
        monkeypatch,
        GTC_EMAIL,
        "Sent back to requestor for rework",
        "Resubmitted for review",
    )
    assert reason == "Only the requestor can resubmit this evaluation request"


def test_unrelated_status_change_is_not_blocked(monkeypatch):
    assert _allow(monkeypatch, OTHER_EMAIL, "In Progress", "Waiting for customer") is None
