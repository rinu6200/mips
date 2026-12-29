"""Stage 2 reliability, attachment retry, lease concurrency, and ProForma separation tests."""

import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from botocore.exceptions import ClientError

from features.jira.schemas import ResubmitEvalIntakeRequest
from features.jira.services.evaluation import intake_service
from features.jira.services.evaluation.intake_repo import EvalIntakeStore, ResubmitLeaseLostError
from routes import jira as jira_routes

pytestmark = pytest.mark.asyncio

EMAIL = "alice@example.com"
SESSION = {"email": EMAIL, "accountType": "customer"}


def _conditional_failed():
    return ClientError(
        {"Error": {"Code": "ConditionalCheckFailedException", "Message": "Condition failed"}},
        "UpdateItem",
    )


def _secondary_resubmit_body(source_key: str) -> ResubmitEvalIntakeRequest:
    party = {
        "legalName": "Acme Corp",
        "street": "1 Main St",
        "city": "Austin",
        "state": "TX",
        "postalCode": "78701",
        "country": "US",
        "website": "https://acme.example",
        "registrationNumber": "REG-1",
    }
    return ResubmitEvalIntakeRequest(
        summary="Updated eval",
        evalProductId="prod-1",
        licenseType="Node-Locked",
        evalDuration=30,
        intake={
            "license": {
                "operatingSystem": "Linux",
                "hostId": "001122334455",
                "licenseStartDate": "2026-12-15",
                "productLabel": "ARC nSIM",
            },
            "customer": {
                "requestor": {"firstName": "Ada", "lastName": "Lee", "email": EMAIL, "phone": "+1 512 555 0100"},
                "receivesAndUses": "no",
                "requestingOrg": party,
                "receivingOrgSameAsRequesting": False,
                "receivingOrg": {**party, "legalName": "Beta Labs", "country": "DE"},
                "endUserSameAs": "receiving",
                "endUser": None,
                "tradeComplianceContact": {
                    "name": "Tom",
                    "title": "TC Lead",
                    "phone": "+1 512 555 0101",
                    "email": "tc@example.com",
                },
            },
            "geolocation": {"status": "success", "countryCode": "US", "location": "Austin, Texas, United States"},
            "path": "secondary",
            "secondaryDocument": {"objectKey": source_key, "fileName": "form.pdf", "size": 13},
        },
    )


def _in_memory_table():
    """Minimal DynamoDB table double supporting conditional RESUBMIT_LEASE & version rows."""
    rows = {}

    def get_item(key=None, Key=None):
        k = key or Key
        return rows.get((k["pk"], k["sk"]))

    def create_item(item, condition_expression=None):
        pk_sk = (item["pk"], item["sk"])
        if condition_expression and pk_sk in rows:
            raise _conditional_failed()
        rows[pk_sk] = dict(item)

    def upsert_item(item):
        rows[(item["pk"], item["sk"])] = dict(item)

    def query_by_pk(pk_name=None, pk_value=None, scan_index_forward=True):
        return [dict(v) for (pk, _), v in rows.items() if pk == pk_value]

    def table_update_item(Key, UpdateExpression, ConditionExpression, ExpressionAttributeValues):
        pk_sk = (Key["pk"], Key["sk"])
        existing = rows.get(pk_sk)
        if "attribute_not_exists(pk)" in ConditionExpression:
            now = ExpressionAttributeValues[":now"]
            if existing and int(existing.get("leaseUntil") or 0) >= now:
                raise _conditional_failed()
            rows[pk_sk] = {
                "pk": Key["pk"],
                "sk": Key["sk"],
                "itemType": ExpressionAttributeValues[":kind"],
                "leaseOwner": ExpressionAttributeValues[":owner"],
                "leaseUntil": ExpressionAttributeValues[":until"],
            }
            return
        if "leaseOwner = :owner AND leaseUntil >= :now" in ConditionExpression:
            now = ExpressionAttributeValues[":now"]
            if not existing or existing.get("leaseOwner") != ExpressionAttributeValues[":owner"] or int(existing.get("leaseUntil") or 0) < now:
                raise _conditional_failed()
            existing["leaseUntil"] = ExpressionAttributeValues[":until"]
            return
        if "leaseOwner = :owner" in ConditionExpression:
            if not existing or existing.get("leaseOwner") != ExpressionAttributeValues[":owner"]:
                raise _conditional_failed()
            existing["leaseUntil"] = 0
            existing.pop("leaseOwner", None)
            return
        raise AssertionError(f"Unexpected ConditionExpression: {ConditionExpression}")

    def transact_write_items(TransactItems):
        from boto3.dynamodb.types import TypeDeserializer
        deserializer = TypeDeserializer()
        check = TransactItems[0]["ConditionCheck"]
        put = TransactItems[1]["Put"]
        reasons = [{"Code": "None"}, {"Code": "None"}]

        ck_key = {k: deserializer.deserialize(v) for k, v in check["Key"].items()}
        ck_vals = {k: deserializer.deserialize(v) for k, v in check["ExpressionAttributeValues"].items()}
        lease_row = rows.get((ck_key["pk"], ck_key["sk"]))
        if not lease_row or lease_row.get("leaseOwner") != ck_vals[":owner"] or int(lease_row.get("leaseUntil") or 0) < int(ck_vals[":now"]):
            reasons[0] = {"Code": "ConditionalCheckFailed"}

        put_item = {k: deserializer.deserialize(v) for k, v in put["Item"].items()}
        if (put_item["pk"], put_item["sk"]) in rows:
            reasons[1] = {"Code": "ConditionalCheckFailed"}

        if any(r["Code"] != "None" for r in reasons):
            raise ClientError(
                {
                    "Error": {"Code": "TransactionCanceledException", "Message": "Transaction cancelled"},
                    "CancellationReasons": reasons,
                },
                "TransactWriteItems",
            )
        rows[(put_item["pk"], put_item["sk"])] = put_item

    table_obj = MagicMock()
    table_obj.name = "starling-eval-request-intake"
    table_obj.update_item.side_effect = table_update_item
    table_obj.meta = MagicMock(client=MagicMock(transact_write_items=MagicMock(side_effect=transact_write_items)))
    repo = MagicMock()
    repo.table_name = "starling-eval-request-intake"
    repo.get_item.side_effect = get_item
    repo.create_item.side_effect = create_item
    repo.upsert_item.side_effect = upsert_item
    repo.query_by_pk.side_effect = query_by_pk
    repo.table = table_obj
    return repo, rows


def _mock_jira_for_resubmit(existing_attachments=None, s3_prop=None):
    return MagicMock(
        get_ticket_by_key=AsyncMock(return_value={
            "key": "ATLPORTAL-9",
            "status": "sent back to requestor for rework",
            "reporter": {"emailAddress": EMAIL},
        }),
        update_issue=AsyncMock(return_value={"success": True}),
        get_issue_property=AsyncMock(return_value={"success": True, "value": s3_prop or []}),
        add_issue_property=AsyncMock(return_value={"success": True}),
        upload_attachments_streamed=AsyncMock(return_value={"success": True, "data": [{"id": "10501", "filename": "form.pdf"}]}),
        get_media_id_from_attachment=AsyncMock(return_value="m-1"),
        _make_request=AsyncMock(return_value={"fields": {"attachment": existing_attachments or []}}),
    )


def _mock_s3(copy_ok=True):
    def download(object_key, path):
        with open(path, "wb") as fh:
            fh.write(b"%PDF-1.7 test")
        return True

    return MagicMock(
        copy_object=MagicMock(return_value=copy_ok),
        download_to_path=MagicMock(side_effect=download),
        delete_file=MagicMock(return_value=True),
    )


async def test_s3_copy_failure_preserves_source_key_and_returns_500():
    source = intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"
    intake = {"path": "secondary", "secondaryDocument": {"objectKey": source, "fileName": "form.pdf", "size": 13}}
    jira = _mock_jira_for_resubmit()
    s3 = _mock_s3(copy_ok=False)

    with patch.object(intake_service, "s3_client", s3):
        with pytest.raises(RuntimeError, match="Failed to copy secondary questionnaire"):
            await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake, delete_source=False)

    assert intake["secondaryDocument"]["objectKey"] == source
    s3.delete_file.assert_not_called()


async def test_registration_failure_preserves_source_key_and_retry_registers_without_duplicates():
    source = intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"
    intake = {"path": "secondary", "secondaryDocument": {"objectKey": source, "fileName": "form.pdf", "size": 13}}
    jira = _mock_jira_for_resubmit()
    jira.upload_attachments_streamed = AsyncMock(return_value={"success": False, "error": "413"})
    jira.add_issue_property = AsyncMock(side_effect=RuntimeError("jira property write failed"))
    s3 = _mock_s3()

    with patch.object(intake_service, "s3_client", s3):
        with pytest.raises(RuntimeError, match="jira property write failed"):
            await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake, delete_source=False)

    # Original draft objectKey is preserved on failure and source is never deleted.
    assert intake["secondaryDocument"]["objectKey"] == source
    s3.delete_file.assert_not_called()

    # Retry succeeds and registers once; a duplicate retry does not append a second s3_attachments row.
    stored_props = []

    async def save_prop(_key, _prop, value):
        stored_props[:] = value
        return {"success": True}

    jira.add_issue_property = AsyncMock(side_effect=save_prop)
    jira.get_issue_property = AsyncMock(side_effect=lambda *_a: {"success": True, "value": list(stored_props)})

    with patch.object(intake_service, "s3_client", s3):
        await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake, delete_source=False)
        dest = intake["secondaryDocument"]["objectKey"]
        assert dest.startswith("ATLPORTAL-9/")
        assert len(stored_props) == 1
        # Retry with the same target_key must not duplicate the s3_attachments entry.
        await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake, delete_source=False)
        assert len(stored_props) == 1


async def test_dynamodb_snapshot_failure_preserves_s3_draft_and_retry_avoids_duplicate_attachment():
    repo, rows = _in_memory_table()
    store = EvalIntakeStore(repo=repo)
    source = intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"
    body = _secondary_resubmit_body(source)
    jira = _mock_jira_for_resubmit()
    s3 = _mock_s3()
    draft_store = MagicMock()

    with patch.object(intake_service, "is_jira_enabled", return_value=True), \
         patch.object(intake_service, "get_jira_client", return_value=jira), \
         patch.object(intake_service, "get_intake_store", return_value=store), \
         patch.object(intake_service, "get_draft_store", return_value=draft_store), \
         patch.object(intake_service, "s3_client", s3), \
         patch.object(intake_service.settings, "JIRA_PROJECT_KEY", "ATLPORTAL"), \
         patch.object(intake_service.settings, "EVAL_TRUSTED_PROXY_HOPS", None), \
         patch.object(intake_service.jira_forms, "questionnaire_mode", return_value="json"):

        # Attempt 1: Jira upload succeeds, DynamoDB snapshot write fails -> must return 500 and NOT delete source PDF.
        with patch.object(store, "add_version", side_effect=RuntimeError("ddb down")):
            resp1 = await intake_service.resubmit_ticket_intake("ATLPORTAL-9", body, SESSION)
        assert resp1.status_code == 500
        s3.delete_file.assert_not_called()
        draft_store.delete.assert_not_called()
        assert store.list_versions("ATLPORTAL-9") == []

        # Attempt 2: Exact same PDF bytes -> eval_secondary_attachments property (same contentSha256)
        # matches without re-uploading, DynamoDB persists + verifies, then S3 source is deleted.
        jira.upload_attachments_streamed.reset_mock()
        resp2 = await intake_service.resubmit_ticket_intake("ATLPORTAL-9", body, SESSION)

    assert resp2 == {"success": True}
    jira.upload_attachments_streamed.assert_not_called()
    s3.delete_file.assert_called_once_with(source)
    draft_store.delete.assert_called_once_with(EMAIL, "ATLPORTAL-9")
    assert len(store.list_versions("ATLPORTAL-9")) == 1
    assert ("ATLPORTAL-9", "0001") in rows


async def test_atomic_transaction_blocks_stale_worker_after_lease_expiry_and_allows_renewal():
    repo, rows = _in_memory_table()
    store = EvalIntakeStore(repo=repo)

    owner1 = store.acquire_resubmit_lease("ATLPORTAL-9", lease_seconds=60)
    assert owner1 is not None
    assert store.renew_resubmit_lease("ATLPORTAL-9", owner1, lease_seconds=120) is True

    # Simulate owner1 stalling past expiry and owner2 taking over the lease.
    rows[("ATLPORTAL-9", "RESUBMIT_LEASE")]["leaseUntil"] = int(time.time()) - 5
    owner2 = store.acquire_resubmit_lease("ATLPORTAL-9", lease_seconds=60)
    assert owner2 is not None and owner2 != owner1

    # Stale owner1 cannot renew or commit an atomic snapshot transaction.
    assert store.renew_resubmit_lease("ATLPORTAL-9", owner1, lease_seconds=120) is False
    with pytest.raises(ResubmitLeaseLostError):
        store.add_version("ATLPORTAL-9", {"stale": True}, EMAIL, lease_owner=owner1)
    assert store.list_versions("ATLPORTAL-9") == []

    # Active owner2 commits cleanly inside TransactWriteItems.
    v = store.add_version("ATLPORTAL-9", {"fresh": True}, EMAIL, lease_owner=owner2)
    assert v == 1
    assert store.list_versions("ATLPORTAL-9")[0]["intake"] == {"fresh": True}


async def test_different_pdfs_with_same_filename_and_size_are_not_deduplicated_while_identical_pdf_is():
    pdf_a = b"%PDF-1.7 AAAA"
    pdf_b = b"%PDF-1.7 BBBB"
    assert len(pdf_a) == len(pdf_b) == 13

    repo, _ = _in_memory_table()
    store = EvalIntakeStore(repo=repo)
    upload_counter = {"n": 0}

    async def upload_streamed(_key, files):
        upload_counter["n"] += 1
        return {"success": True, "data": [{"id": f"att-{upload_counter['n']}", "filename": files[0]["filename"]}]}

    jira = _mock_jira_for_resubmit()
    jira.upload_attachments_streamed = AsyncMock(side_effect=upload_streamed)
    jira._make_request = AsyncMock(side_effect=lambda *_a, **_k: {
        "fields": {"attachment": [{"id": f"att-{i}", "filename": "form.pdf", "size": 13} for i in range(1, upload_counter["n"] + 1)]}
    })

    current_bytes = {"data": pdf_a}

    def download(_key, path):
        with open(path, "wb") as fh:
            fh.write(current_bytes["data"])
        return True

    s3 = MagicMock(
        copy_object=MagicMock(return_value=True),
        download_to_path=MagicMock(side_effect=download),
        delete_file=MagicMock(return_value=True),
    )

    with patch.object(intake_service, "s3_client", s3), \
         patch.object(intake_service, "get_intake_store", return_value=store):
        source1 = intake_service.draft_document_prefix(EMAIL) + "d1/form.pdf"
        intake1 = {"path": "secondary", "secondaryDocument": {"objectKey": source1, "fileName": "form.pdf", "size": 13}}
        await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake1, delete_source=False)
        assert intake1["secondaryDocument"]["jiraAttachmentId"] == "att-1"

        # Retry with the exact same PDF bytes (pdf_a) -> reuses att-1 by contentSha256.
        intake1_retry = {"path": "secondary", "secondaryDocument": {"objectKey": source1, "fileName": "form.pdf", "size": 13}}
        await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake1_retry, delete_source=False)
        assert intake1_retry["secondaryDocument"]["jiraAttachmentId"] == "att-1"
        assert upload_counter["n"] == 1

        # Upload a DIFFERENT PDF with the exact same filename ("form.pdf") and size (13) -> must upload att-2!
        current_bytes["data"] = pdf_b
        source2 = intake_service.draft_document_prefix(EMAIL) + "d2/form.pdf"
        intake2 = {"path": "secondary", "secondaryDocument": {"objectKey": source2, "fileName": "form.pdf", "size": 13}}
        await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake2, delete_source=False)
        assert intake2["secondaryDocument"]["jiraAttachmentId"] == "att-2"
        assert upload_counter["n"] == 2


async def test_finalize_created_intake_preserves_s3_and_draft_on_ddb_or_verify_failure_and_handles_s3_delete_error():
    repo, _ = _in_memory_table()
    store = EvalIntakeStore(repo=repo)
    source = intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"
    draft_store = MagicMock()
    jira = _mock_jira_for_resubmit()
    s3 = _mock_s3()

    # 1. DynamoDB write failure -> S3 source and draft must NOT be deleted.
    intake_fail_ddb = {"path": "secondary", "secondaryDocument": {"objectKey": source, "fileName": "form.pdf", "size": 13}}
    with patch.object(intake_service, "s3_client", s3), \
         patch.object(intake_service, "get_intake_store", return_value=store), \
         patch.object(intake_service, "get_draft_store", return_value=draft_store), \
         patch.object(store, "add_version", side_effect=RuntimeError("ddb write error")):
        await intake_service.finalize_created_intake(jira, "ATLPORTAL-9", intake_fail_ddb, SESSION)
    s3.delete_file.assert_not_called()
    draft_store.delete.assert_not_called()

    # 2. Snapshot read-back verification failure -> S3 source and draft must NOT be deleted.
    intake_fail_verify = {"path": "secondary", "secondaryDocument": {"objectKey": source, "fileName": "form.pdf", "size": 13}}
    with patch.object(intake_service, "s3_client", s3), \
         patch.object(intake_service, "get_intake_store", return_value=store), \
         patch.object(intake_service, "get_draft_store", return_value=draft_store), \
         patch.object(store, "verify_version", return_value=False):
        await intake_service.finalize_created_intake(jira, "ATLPORTAL-9", intake_fail_verify, SESSION)
    s3.delete_file.assert_not_called()
    draft_store.delete.assert_not_called()

    # 3. Retry after partial completion when S3 delete fails -> DynamoDB snapshot succeeds and draft is still cleaned up.
    repo2, _ = _in_memory_table()
    store2 = EvalIntakeStore(repo=repo2)
    s3_del_err = _mock_s3()
    s3_del_err.delete_file.side_effect = RuntimeError("s3 transient error")
    intake_ok = {"path": "secondary", "secondaryDocument": {"objectKey": source, "fileName": "form.pdf", "size": 13}}
    with patch.object(intake_service, "s3_client", s3_del_err), \
         patch.object(intake_service, "get_intake_store", return_value=store2), \
         patch.object(intake_service, "get_draft_store", return_value=draft_store):
        await intake_service.finalize_created_intake(jira, "ATLPORTAL-9", intake_ok, SESSION)
    assert len(store2.list_versions("ATLPORTAL-9")) == 1
    draft_store.delete.assert_called_once_with(EMAIL, "new")


def test_record_document_attachment_is_conditional_and_preserves_first_mapping():
    repo, rows = _in_memory_table()
    store = EvalIntakeStore(repo=repo)
    content_hash = "abc123"

    first = store.record_document_attachment("ATLPORTAL-9", content_hash, {"jiraAttachmentId": "10501", "jiraMediaId": "m-1"})
    # Concurrent/second attempt with a different attachment ID must NOT overwrite the existing mapping.
    second = store.record_document_attachment("ATLPORTAL-9", content_hash, {"jiraAttachmentId": "99999", "jiraMediaId": "m-9"})

    assert first == {"jiraAttachmentId": "10501", "jiraMediaId": "m-1"}
    assert second == {"jiraAttachmentId": "10501", "jiraMediaId": "m-1"}
    assert store.get_document_attachment("ATLPORTAL-9", content_hash) == {"jiraAttachmentId": "10501", "jiraMediaId": "m-1"}
    assert store.list_versions("ATLPORTAL-9") == []
    assert rows[("ATLPORTAL-9", f"DOC_HASH#{content_hash}")]["jiraAttachmentId"] == "10501"


@pytest.mark.parametrize("bad_date", ["2026-02-30", "2025-02-29", "2026-04-31", "2026-13-01", "not-a-date"])
def test_impossible_and_malformed_dates_are_rejected_across_backend_validators(bad_date):
    from features.jira.services.evaluation import intake_validation, jira_form_engine, questionnaire_engine

    license_issues = intake_validation.validate_license(
        {"operatingSystem": "Linux", "hostId": "0x1234", "licenseStartDate": bad_date}
    )
    assert any(i["questionId"] == "licenseStartDate" for i in license_issues)
    assert questionnaire_engine.value_issue({}, {"type": "date"}, bad_date) == "must be a valid date"
    assert jira_form_engine.value_issue({"type": "date", "required": True, "validation": {}}, bad_date) == "must be a valid date"


async def test_concurrent_resubmission_is_rejected_and_lease_recovers_after_expiry():
    repo, rows = _in_memory_table()
    store = EvalIntakeStore(repo=repo)

    owner1 = store.acquire_resubmit_lease("ATLPORTAL-9", lease_seconds=60)
    assert owner1 is not None
    # Concurrent acquisition while owner1 is active must fail.
    assert store.acquire_resubmit_lease("ATLPORTAL-9", lease_seconds=60) is None

    # Concurrent resubmit_ticket_intake gets HTTP 409 immediately.
    source = intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"
    body = _secondary_resubmit_body(source)
    jira = _mock_jira_for_resubmit()
    with patch.object(intake_service, "is_jira_enabled", return_value=True), \
         patch.object(intake_service, "get_jira_client", return_value=jira), \
         patch.object(intake_service, "get_intake_store", return_value=store), \
         patch.object(intake_service.settings, "JIRA_PROJECT_KEY", "ATLPORTAL"), \
         patch.object(intake_service.settings, "EVAL_TRUSTED_PROXY_HOPS", None), \
         patch.object(intake_service.jira_forms, "questionnaire_mode", return_value="json"):
        conflict = await intake_service.resubmit_ticket_intake("ATLPORTAL-9", body, SESSION)
    assert conflict.status_code == 409

    # Simulate crashed owner1 whose lease expired -> owner2 recovers the lease.
    rows[("ATLPORTAL-9", "RESUBMIT_LEASE")]["leaseUntil"] = int(time.time()) - 5
    owner2 = store.acquire_resubmit_lease("ATLPORTAL-9", lease_seconds=60)
    assert owner2 is not None and owner2 != owner1

    # Stale owner1 must NOT release owner2's active lease.
    assert store.release_resubmit_lease("ATLPORTAL-9", owner1) is False
    assert store.has_resubmit_lease("ATLPORTAL-9", owner2) is True

    # Lease item must never appear as a version in list_versions.
    assert store.list_versions("ATLPORTAL-9") == []

    # Valid owner2 releases cleanly.
    assert store.release_resubmit_lease("ATLPORTAL-9", owner2) is True
    assert store.has_resubmit_lease("ATLPORTAL-9", owner2) is False


async def test_transition_skips_legacy_proforma_for_apintake49_and_keeps_it_for_legacy():
    from features.jira import routes as jira_feature_routes
    from features.jira.schemas import IssueTransitionRequest
    from features.jira.services import ticket_update_service

    req = IssueTransitionRequest(transition_id="31")
    jira_client = MagicMock(
        get_ticket_by_key=AsyncMock(return_value={"key": "ATLPORTAL-9", "status": "Sent Back to Requestor for Rework"}),
        get_ticket_transitions=AsyncMock(return_value={"success": True, "transitions": [{"id": "31", "to": {"name": "Resubmitted for Review"}}]}),
        transition_issue=AsyncMock(return_value={"success": True}),
    )

    with patch.object(jira_feature_routes, "validate_user_session", return_value={"email": EMAIL, "username": EMAIL}), \
         patch.object(jira_feature_routes, "is_jira_enabled", return_value=True), \
         patch.object(jira_feature_routes.settings, "JIRA_PROJECT_KEY", "ATLPORTAL"), \
         patch.object(jira_feature_routes, "get_jira_client", return_value=jira_client), \
         patch.object(ticket_update_service, "trade_compliance_transition_block_reason", return_value=None), \
         patch.object(ticket_update_service.activity_logger, "log", new=AsyncMock()), \
         patch.object(ticket_update_service, "commit_eval_submission_on_resubmit", new=AsyncMock()) as legacy_commit:

        # Case 1: Authoritative APINTAKE-49 intake exists -> legacy ProForma commit must NOT run.
        with patch("features.jira.services.evaluation.intake_service.has_authoritative_eval_intake", return_value=True):
            res_ap = await jira_feature_routes.transition_ticket_status("ATLPORTAL-9", req, user_session="cookie")
        assert res_ap["success"] is True
        legacy_commit.assert_not_awaited()

        # Case 2: No APINTAKE-49 intake record -> legacy ProForma commit runs as before.
        with patch("features.jira.services.evaluation.intake_service.has_authoritative_eval_intake", return_value=False):
            res_legacy = await jira_feature_routes.transition_ticket_status("ATLPORTAL-9", req, user_session="cookie")
        assert res_legacy["success"] is True
        legacy_commit.assert_awaited_once_with(jira_client, "ATLPORTAL-9")


async def test_repeated_resubmit_with_same_submission_id_returns_stored_resubmission():
    repo, _rows = _in_memory_table()
    store = EvalIntakeStore(repo=repo)
    source = intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"
    body = _secondary_resubmit_body(source).model_copy(update={"submissionId": "9b2e4c6d-1a3f-4e5b-8c7d-6f5e4d3c2b1a"})
    jira = _mock_jira_for_resubmit()
    draft_store = MagicMock()
    draft_store.claim_submission.side_effect = [None, {"status": "created", "issueKey": "ATLPORTAL-9"}]

    with patch.object(intake_service, "is_jira_enabled", return_value=True), \
         patch.object(intake_service, "get_jira_client", return_value=jira), \
         patch.object(intake_service, "get_intake_store", return_value=store), \
         patch.object(intake_service, "get_draft_store", return_value=draft_store), \
         patch.object(intake_service, "s3_client", _mock_s3()), \
         patch.object(intake_service.settings, "JIRA_PROJECT_KEY", "ATLPORTAL"), \
         patch.object(intake_service.settings, "EVAL_TRUSTED_PROXY_HOPS", None), \
         patch.object(intake_service.jira_forms, "questionnaire_mode", return_value="json"):
        first = await intake_service.resubmit_ticket_intake("ATLPORTAL-9", body, SESSION)
        jira.update_issue.reset_mock()
        repeat = await intake_service.resubmit_ticket_intake("ATLPORTAL-9", body, SESSION)

    assert first == {"success": True}
    draft_store.complete_submission.assert_called_once_with(EMAIL, body.submissionId, "ATLPORTAL-9")
    assert repeat["success"] is True and repeat["duplicateSubmission"] is True
    jira.update_issue.assert_not_called()
    assert len(store.list_versions("ATLPORTAL-9")) == 1


async def test_failed_resubmit_releases_its_submission_id():
    source = intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"
    body = _secondary_resubmit_body(source).model_copy(update={"submissionId": "9b2e4c6d-1a3f-4e5b-8c7d-6f5e4d3c2b1a"})
    jira = _mock_jira_for_resubmit()
    jira.update_issue = AsyncMock(return_value={"success": False, "error": "boom"})
    draft_store = MagicMock()
    draft_store.claim_submission.return_value = None

    with patch.object(intake_service, "is_jira_enabled", return_value=True), \
         patch.object(intake_service, "get_jira_client", return_value=jira), \
         patch.object(intake_service, "get_intake_store", return_value=EvalIntakeStore(repo=_in_memory_table()[0])), \
         patch.object(intake_service, "get_draft_store", return_value=draft_store), \
         patch.object(intake_service, "s3_client", _mock_s3()), \
         patch.object(intake_service.settings, "JIRA_PROJECT_KEY", "ATLPORTAL"), \
         patch.object(intake_service.settings, "EVAL_TRUSTED_PROXY_HOPS", None), \
         patch.object(intake_service.jira_forms, "questionnaire_mode", return_value="json"):
        resp = await intake_service.resubmit_ticket_intake("ATLPORTAL-9", body, SESSION)

    assert resp.status_code == 500
    draft_store.release_submission.assert_called_once_with(EMAIL, body.submissionId)
    draft_store.complete_submission.assert_not_called()
