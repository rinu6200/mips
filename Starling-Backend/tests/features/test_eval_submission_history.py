"""Snapshots of evaluation-license submissions for the Eval Details history."""

import asyncio

import pytest
from fastapi import HTTPException

from config.settings import settings
from features.jira.schemas import EvalFormAnswer, UpdateEvalFormRequest
from botocore.exceptions import ClientError

from features.jira.services import eval_service
from features.jira.routes import get_eval_submissions


class FakeJira:
    def __init__(self, tickets):
        self.tickets = list(tickets)
        self.stored = None
        self.read_error = None
        self.updated = None
        self.submitted = None
        self.form_data = None

    async def get_issue_property(self, issue_key, property_key):
        if self.read_error:
            return {"success": False, "status_code": self.read_error, "error": "unavailable"}
        if self.stored is None:
            return {"success": False, "status_code": 404, "error": "missing"}
        return {"success": True, "value": self.stored}

    async def add_issue_property(self, issue_key, property_key, value):
        self.stored = value
        return {"success": True, "data": {}}

    async def _make_request(self, method, endpoint, params=None, json_data=None, force_basic=True):
        if not self.tickets:
            return {"error": "empty"}
        ticket = self.tickets.pop(0)
        fields = {"summary": ticket["summary"]}
        if eval_service.EVAL_PRODUCT_CUSTOM_FIELD:
            fields[eval_service.EVAL_PRODUCT_CUSTOM_FIELD] = {"value": ticket["evalLicenseProduct"]}
        if eval_service.EVAL_LICENSE_TYPE_CUSTOM_FIELD:
            fields[eval_service.EVAL_LICENSE_TYPE_CUSTOM_FIELD] = {"value": ticket["licenseType"]}
        if eval_service.EVAL_DURATION_CUSTOM_FIELD:
            fields[eval_service.EVAL_DURATION_CUSTOM_FIELD] = ticket["duration"]
        self.form_data = ticket["formData"]
        return {"fields": fields}

    async def get_jsm_forms_data(self, issue_key):
        return self.form_data

    async def get_ticket_by_key(self, issue_key):
        return {
            "status": "Sent back to requestor for rework",
            "reporter": {"emailAddress": "requestor@example.com", "accountId": "requestor-account"},
            "requestTypeId": "42",
        }

    async def update_issue(self, issue_key, fields):
        self.updated = fields
        return {"success": True}

    async def submit_jsm_form(self, issue_key, answers, request_type_id=None):
        self.submitted = answers
        return True


def _ticket(summary, company):
    return {
        "summary": summary,
        "evalLicenseProduct": "ASIP Programmer for VPU_Orin (Nvidia)",
        "licenseType": "Node-Locked",
        "duration": 30,
        "formData": {"Full Legal Name for Company/Institution": company},
    }


class MemoryVersionRepo:
    def __init__(self, items=None, fail_read=False):
        self.items = list(items or [])
        self.pending = {}
        self.fail_read = fail_read

    def list_for_ticket(self, ticket_id):
        if self.fail_read:
            raise RuntimeError("versions unreadable")
        rows = [
            item for item in self.items
            if item.get("pk") == ticket_id and item.get("sk") != "PENDING"
        ]
        rows.sort(key=lambda item: (
            0 if item.get("kind") == "original" else 1,
            int(item.get("version") or 0),
        ))
        return rows

    def put_version(self, ticket_id, snapshot):
        version = int(snapshot["version"])
        sk = str(snapshot.get("sk") or f"{version:04d}")
        if any(item.get("pk") == ticket_id and item.get("sk") == sk for item in self.items):
            return False
        self.items.append({
            "pk": ticket_id,
            "sk": sk,
            **snapshot,
            "version": version,
        })
        return True

    def get_pending(self, ticket_id):
        return self.pending.get(ticket_id)

    def put_pending(self, ticket_id, snapshot):
        self.pending[ticket_id] = dict(snapshot)

    def delete_pending(self, ticket_id):
        self.pending.pop(ticket_id, None)


def _use_repo(monkeypatch, repo=None):
    repo = repo or MemoryVersionRepo()
    monkeypatch.setattr(eval_service, "get_eval_request_version_repo", lambda: repo)
    return repo


def _form():
    return UpdateEvalFormRequest(
        answers={"1": EvalFormAnswer(text="Test1")},
        summary="Resubmitted summary",
        evalProductId="100",
        licenseType="Node-Locked",
        evalDuration=30,
    )


def test_resubmit_keeps_original_then_appends_resubmission(monkeypatch):
    asyncio.run(_resubmit_keeps_original_then_appends_resubmission(monkeypatch))


async def _resubmit_keeps_original_then_appends_resubmission(monkeypatch):
    client = FakeJira([
        _ticket("Test", "Original Co"),
        _ticket("Resubmitted summary", "Test1"),
    ])
    repo = _use_repo(monkeypatch)
    monkeypatch.setattr(eval_service, "is_jira_enabled", lambda: True)
    monkeypatch.setattr(eval_service, "get_jira_client", lambda: client)
    monkeypatch.setattr(eval_service, "EVAL_PRODUCT_CUSTOM_FIELD", "customfield_product")
    monkeypatch.setattr(eval_service, "EVAL_LICENSE_TYPE_CUSTOM_FIELD", "customfield_type")
    monkeypatch.setattr(eval_service, "EVAL_DURATION_CUSTOM_FIELD", "customfield_duration")

    result = await eval_service.update_eval_form_answers(
        "UN-1",
        _form(),
        {"email": "requestor@example.com", "accountId": "requestor-account"},
    )

    assert result == {"success": True}
    assert [item["label"] for item in repo.list_for_ticket("UN-1")] == ["Original"]
    await eval_service.commit_eval_submission_on_resubmit(client, "UN-1")
    assert repo.get_pending("UN-1") is None
    versions = repo.list_for_ticket("UN-1")
    assert [item["kind"] for item in versions] == ["original", "resubmitted"]
    assert versions[0]["pk"] == "UN-1"
    assert versions[0]["sk"] == "0000"
    assert versions[0]["label"] == "Original"
    assert versions[0]["formData"]["Full Legal Name for Company/Institution"] == "Original Co"
    assert versions[0]["summary"] == "Test"
    assert versions[1]["summary"] == "Resubmitted summary"
    assert versions[1]["label"] == "Version 1"
    assert versions[1]["sk"] == "0001"


def test_two_customer_updates_keep_every_submission(monkeypatch):
    asyncio.run(_two_customer_updates_keep_every_submission(monkeypatch))


async def _two_customer_updates_keep_every_submission(monkeypatch):
    client = FakeJira([
        _ticket("Original", "Original Co"),
        _ticket("First update", "First Co"),
        _ticket("Second update", "Second Co"),
    ])
    repo = _use_repo(monkeypatch)
    monkeypatch.setattr(eval_service, "is_jira_enabled", lambda: True)
    monkeypatch.setattr(eval_service, "get_jira_client", lambda: client)
    monkeypatch.setattr(eval_service, "EVAL_PRODUCT_CUSTOM_FIELD", "customfield_product")
    monkeypatch.setattr(eval_service, "EVAL_LICENSE_TYPE_CUSTOM_FIELD", "customfield_type")
    monkeypatch.setattr(eval_service, "EVAL_DURATION_CUSTOM_FIELD", "customfield_duration")
    session = {"email": "requestor@example.com", "accountId": "requestor-account"}

    await eval_service.update_eval_form_answers("UN-1", _form(), session)
    await eval_service.commit_eval_submission_on_resubmit(client, "UN-1")
    await eval_service.update_eval_form_answers("UN-1", _form(), session)
    await eval_service.commit_eval_submission_on_resubmit(client, "UN-1")

    versions = repo.list_for_ticket("UN-1")
    assert [item["summary"] for item in versions] == ["Original", "First update", "Second update"]
    assert [item["label"] for item in versions] == [
        "Original",
        "Version 1",
        "Version 2",
    ]
    assert versions[0]["formData"]["Full Legal Name for Company/Institution"] == "Original Co"
    assert versions[1]["formData"]["Full Legal Name for Company/Institution"] == "First Co"
    assert versions[2]["formData"]["Full Legal Name for Company/Institution"] == "Second Co"
    client.tickets.append(_ticket("Second update", "Second Co"))
    await eval_service.commit_eval_submission_on_resubmit(client, "UN-1")
    assert [item["sk"] for item in repo.list_for_ticket("UN-1")] == ["0000", "0001", "0002"]


def test_existing_history_is_not_replaced_on_resubmit(monkeypatch):
    asyncio.run(_existing_history_is_not_replaced_on_resubmit(monkeypatch))


async def _existing_history_is_not_replaced_on_resubmit(monkeypatch):
    client = FakeJira([_ticket("Second resubmit", "Changed")])
    repo = _use_repo(monkeypatch, MemoryVersionRepo([{
        "pk": "UN-1",
        "sk": "0001",
        "version": 1,
        "kind": "original",
        "label": "Version 1 · Original submission",
        "summary": "Test",
        "evalLicenseProduct": "ASIP Programmer for VPU_Orin (Nvidia)",
        "licenseType": "Node-Locked",
        "duration": "30",
        "formData": {"Full Legal Name for Company/Institution": "Original Co"},
    }]))
    monkeypatch.setattr(eval_service, "is_jira_enabled", lambda: True)
    monkeypatch.setattr(eval_service, "get_jira_client", lambda: client)
    monkeypatch.setattr(eval_service, "EVAL_PRODUCT_CUSTOM_FIELD", "customfield_product")
    monkeypatch.setattr(eval_service, "EVAL_LICENSE_TYPE_CUSTOM_FIELD", "")
    monkeypatch.setattr(eval_service, "EVAL_DURATION_CUSTOM_FIELD", "")

    await eval_service.update_eval_form_answers(
        "UN-1",
        _form(),
        {"email": "requestor@example.com", "accountId": "requestor-account"},
    )
    assert [item["version"] for item in repo.list_for_ticket("UN-1")] == [1]
    await eval_service.commit_eval_submission_on_resubmit(client, "UN-1")

    versions = repo.list_for_ticket("UN-1")
    assert [item["summary"] for item in versions] == ["Test", "Second resubmit"]
    assert versions[0]["kind"] == "original"
    assert versions[0]["summary"] == "Test"
    assert versions[1]["kind"] == "resubmitted"
    assert versions[1]["label"] == "Version 1"
    assert versions[1]["summary"] == "Second resubmit"
    assert versions[1]["sk"] == "0002"


def test_unreadable_history_is_not_overwritten(monkeypatch):
    asyncio.run(_unreadable_history_is_not_overwritten(monkeypatch))


async def _unreadable_history_is_not_overwritten(monkeypatch):
    client = FakeJira([_ticket("Current", "Co")])
    repo = _use_repo(monkeypatch, MemoryVersionRepo(fail_read=True))
    monkeypatch.setattr(eval_service, "get_jira_client", lambda: client)

    await eval_service.record_eval_submission(client, "UN-1", "original")

    assert repo.items == []
    assert client.tickets  # ticket was not read after a failed history load


def test_list_is_limited_to_trade_compliance_users(monkeypatch):
    asyncio.run(_list_is_limited_to_trade_compliance_users(monkeypatch))


async def _list_is_limited_to_trade_compliance_users(monkeypatch):
    monkeypatch.setattr(settings, "TRADE_COMPLIANCE_USERS", "gtc.reviewer@example.com")
    monkeypatch.setattr(eval_service, "is_jira_enabled", lambda: True)

    with pytest.raises(HTTPException) as exc:
        await eval_service.list_eval_submissions("UN-1", {"email": "requestor@example.com"})
    assert exc.value.status_code == 403

    _use_repo(monkeypatch, MemoryVersionRepo([{
        "pk": "UN-1",
        "sk": "0001",
        "version": 1,
        "kind": "original",
        "label": "Version 1 · Original submission",
        "summary": "Test",
        "formData": {"Full Legal Name for Company/Institution": "Test1"},
    }]))
    monkeypatch.setattr(eval_service, "get_jira_client", lambda: FakeJira([]))
    listed = await eval_service.list_eval_submissions("UN-1", {"email": "gtc.reviewer@example.com"})
    assert listed["success"] is True
    assert listed["versions"][0]["label"] == "Original"
    assert listed["versions"][0]["formData"]["Full Legal Name for Company/Institution"] == "Test1"


def test_changelog_rebuilds_previous_form_answers():
    current = {
        "summary": "Updated summary",
        "evalLicenseProduct": "ASIP Programmer for VPU_Orin (Nvidia)",
        "licenseType": "Node-Locked",
        "duration": 30,
        "formData": {
            "Full Legal Name for Company/Institution": "New Co",
            "Company/Institution Website": "https://example.com",
        },
        "created": "2026-01-01T00:00:00.000+0000",
    }
    histories = [
        {
            "created": "2026-01-02T00:00:00.000+0000",
            "items": [{
                "field": "status",
                "fromString": "Pending Trade Compliance Approval",
                "toString": "Sent back to requestor for rework",
            }],
        },
        {
            "created": "2026-01-03T00:00:00.000+0000",
            "items": [
                {"field": "summary", "fromString": "Original summary", "toString": "Updated summary"},
                {
                    "field": "Full Legal Name for Company/Institution",
                    "fromString": "Original Co",
                    "toString": "New Co",
                },
            ],
        },
        {
            "created": "2026-01-04T00:00:00.000+0000",
            "items": [{
                "field": "status",
                "fromString": "Sent back to requestor for rework",
                "toString": "Resubmitted for review",
            }],
        },
    ]

    versions = eval_service.build_submission_versions(current, histories, current["created"])

    assert len(versions) == 1
    assert versions[0]["label"] == "Original"
    assert versions[0]["summary"] == "Original summary"
    assert versions[0]["formData"]["Full Legal Name for Company/Institution"] == "Original Co"
    assert versions[0]["formData"]["Company/Institution Website"] == "https://example.com"
    assert versions[0]["evalLicenseProduct"] == "ASIP Programmer for VPU_Orin (Nvidia)"


def test_list_returns_only_stored_snapshots(monkeypatch):
    asyncio.run(_list_returns_only_stored_snapshots(monkeypatch))


async def _list_returns_only_stored_snapshots(monkeypatch):
    _use_repo(monkeypatch, MemoryVersionRepo([
        {
            "pk": "UN-1",
            "sk": "0000",
            "version": 0,
            "kind": "original",
            "label": "Original",
            "summary": "Original",
            "formData": {"Full Legal Name for Company/Institution": "Original Co"},
        },
        {
            "pk": "UN-1",
            "sk": "0001",
            "version": 1,
            "kind": "resubmitted",
            "label": "Version 1",
            "summary": "First update",
            "formData": {"Full Legal Name for Company/Institution": "First Co"},
        },
        {
            "pk": "UN-1",
            "sk": "0002",
            "version": 2,
            "kind": "resubmitted",
            "label": "Version 2",
            "summary": "Second update",
            "formData": {"Full Legal Name for Company/Institution": "Second Co"},
        },
    ]))
    monkeypatch.setattr(settings, "TRADE_COMPLIANCE_USERS", "gtc.reviewer@example.com")
    monkeypatch.setattr(eval_service, "is_jira_enabled", lambda: True)
    monkeypatch.setattr(eval_service, "get_jira_client", lambda: FakeJira([]))

    listed = await eval_service.list_eval_submissions("UN-1", {"email": "gtc.reviewer@example.com"})

    assert listed["success"] is True
    assert [item["label"] for item in listed["versions"]] == ["Original", "Version 1", "Version 2"]
    assert [item["summary"] for item in listed["versions"]] == ["Original", "First update", "Second update"]
    assert listed["versions"][0]["formData"]["Full Legal Name for Company/Institution"] == "Original Co"
    assert listed["versions"][2]["formData"]["Full Legal Name for Company/Institution"] == "Second Co"


def test_submission_route_hides_other_projects(monkeypatch):
    asyncio.run(_submission_route_hides_other_projects(monkeypatch))


async def _submission_route_hides_other_projects(monkeypatch):
    monkeypatch.setattr(settings, "JIRA_PROJECT_KEY", "UN")
    monkeypatch.setattr(
        "features.jira.routes.get_user_session_data",
        lambda cookie: {"email": "gtc.reviewer@example.com"},
    )

    with pytest.raises(HTTPException) as exc:
        await get_eval_submissions("OTHER-9", user_session="session")
    assert exc.value.status_code == 404


class _FakeVersionTable:
    def __init__(self):
        self.items = []
        self.queries = []

    def query_by_pk(self, *, pk_name, pk_value, scan_index_forward=True, **kwargs):
        self.queries.append({"pk_name": pk_name, "pk_value": pk_value, "scan_index_forward": scan_index_forward})
        rows = [item for item in self.items if item[pk_name] == pk_value]
        rows.sort(key=lambda item: item["sk"], reverse=not scan_index_forward)
        return rows

    def create_item(self, item, *, condition_expression=None, **kwargs):
        if any(existing["pk"] == item["pk"] and existing["sk"] == item["sk"] for existing in self.items):
            raise ClientError(
                {"Error": {"Code": "ConditionalCheckFailedException", "Message": "exists"}},
                "PutItem",
            )
        self.items.append(item)
        return item


def test_repo_stores_versions_oldest_first_and_skips_duplicates():
    table = _FakeVersionTable()
    repo = eval_service._EvalVersionStore(table)
    repo.put_version("UN-9", {
        "version": 1,
        "kind": "original",
        "label": "Version 1 · Original submission",
        "summary": "A",
        "submittedAt": "2026-01-01T00:00:00Z",
        "formData": {"Full Legal Name for Company/Institution": "Old"},
    })
    repo.put_version("UN-9", {
        "version": 2,
        "kind": "resubmitted",
        "label": "Version 2 · Resubmitted",
        "summary": "B",
        "submittedAt": "2026-02-01T00:00:00Z",
        "formData": {"Full Legal Name for Company/Institution": "New"},
    })
    assert repo.put_version("UN-9", {"version": 1, "kind": "original", "summary": "A", "formData": {}}) is False

    listed = repo.list_for_ticket("UN-9")
    assert [item["sk"] for item in listed] == ["0001", "0002"]
    assert [item["summary"] for item in listed] == ["A", "B"]
    assert listed[0]["formData"]["Full Legal Name for Company/Institution"] == "Old"
    assert table.queries[0]["scan_index_forward"] is True
    assert table.queries[0]["pk_value"] == "UN-9"
