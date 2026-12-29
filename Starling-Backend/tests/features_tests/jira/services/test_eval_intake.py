"""APINTAKE-49 evaluation intake: routing, questionnaire rules and submission handling."""

import os
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.responses import JSONResponse

from features.jira.schemas import CreateEvalRequest, EvalIntake, RequestFieldValuesModel
from features.jira.services.eval_service import create_eval_license_request
from features.jira.services.evaluation import intake_service
from features.jira.services.evaluation import questionnaire_engine as engine
from features.jira.services.evaluation.intake_validation import validate_intake
from features.jira.services.evaluation.routing import (
    FULL_TEMPLATE_ID,
    US_PERSON_TEMPLATE_ID,
    determine_questionnaire,
)

EMAIL = "requestor@example.com"
SESSION = {"email": EMAIL, "displayName": "Requestor"}


@pytest.fixture(autouse=True)
def _json_questionnaires():
    """These tests cover the JSON questionnaires (EVAL_JIRA_QUESTIONNAIRE off)."""
    with patch("features.jira.services.evaluation.jira_forms.questionnaire_mode", return_value="json"):
        yield


def _party(**extra):
    return {"legalName": "Acme Inc", "street": "1 Main St", "city": "Austin", "state": "TX",
            "postalCode": "78701", "country": "US", **extra}


def _org(country="US"):
    return {**_party(country=country), "website": "https://acme.example", "registrationNumber": "REG-1"}


def _complete_answers(template):
    """A valid answer for every question; visibility decides which ones are kept."""
    answers = {}
    for _, q in engine.iter_questions(template):
        qtype = q["type"]
        if qtype == "yes_no":
            answers[q["id"]] = "no"
        elif qtype == "certification":
            answers[q["id"]] = "certify"
        elif qtype == "acknowledgement":
            answers[q["id"]] = "agree"
        elif qtype in ("single_choice", "multi_choice"):
            first = engine.question_options(template, q)[0]
            answers[q["id"]] = first if qtype == "single_choice" else [first]
        elif qtype == "party":
            answers[q["id"]] = _party()
        elif qtype == "party_list":
            answers[q["id"]] = [_party(role="Integrator", website="https://x.example")]
        elif qtype == "confirm":
            answers[q["id"]] = True
        elif qtype == "date":
            answers[q["id"]] = "2026-01-15"
        elif qtype == "number":
            answers[q["id"]] = "300"
        elif qtype == "email":
            answers[q["id"]] = "a@b.example"
        elif qtype == "phone":
            answers[q["id"]] = "+1 512 555 0100"
        else:
            answers[q["id"]] = "Detailed answer"
    return answers


def _intake(*, org_country="US", ip_country="US", us_person="yes", path="online", answers=None, template_id=None):
    route = determine_questionnaire(org_country, ip_country, us_person)
    template_id = template_id or route["templateId"]
    if answers is None and template_id:
        answers = _complete_answers(engine.load_template(template_id))
    return {
        "path": path,
        "customer": {
            "requestor": {"firstName": "Ada", "lastName": "Lee", "email": EMAIL, "phone": "+1 512 555 0100"},
            "receivesAndUses": "yes" if path == "online" else "no",
            "requestingOrg": _org(org_country),
            "receivingOrgSameAsRequesting": path == "online",
            "receivingOrg": None if path == "online" else _org("DE"),
            "endUserSameAs": "receiving",
            "endUser": None,
            "tradeComplianceContact": {"name": "Tom", "title": "TC Lead", "phone": "+1 512 555 0101", "email": "tc@example.com"},
        },
        "license": {"operatingSystem": "Linux", "hostId": "0x1234", "licenseStartDate": "2026-12-15", "productLabel": "ARC nSIM"},
        "geolocation": {"status": "success", "countryCode": ip_country, "location": "Austin, Texas, United States"},
        "usPersonAnswer": us_person,
        "questionnaireId": template_id,
        "answers": answers or {},
        "secondaryDocument": None,
    }


# ─── Routing ─────────────────────────────────────────────────────────────────

@pytest.mark.parametrize(
    "org, ip, answer, expected, needs_answer",
    [
        ("US", "US", "yes", US_PERSON_TEMPLATE_ID, True),
        ("US", "US", "no", FULL_TEMPLATE_ID, True),
        ("US", "US", None, None, True),
        ("US", "DE", None, FULL_TEMPLATE_ID, False),
        ("IN", "US", "yes", FULL_TEMPLATE_ID, False),
        ("US", "", "yes", None, False),
    ],
)
def test_routing_follows_ear_rules(org, ip, answer, expected, needs_answer):
    decision = determine_questionnaire(org, ip, answer)
    assert decision["templateId"] == expected
    assert decision["requiresUsPersonAnswer"] is needs_answer


def test_missing_geolocation_never_falls_back_to_a_questionnaire():
    assert determine_questionnaire("DE", None, None)["reason"] == "geolocation_unavailable"


# ─── Template integrity ──────────────────────────────────────────────────────

@pytest.mark.parametrize("template_id", engine.TEMPLATE_IDS)
def test_conditions_reference_earlier_questions_and_option_sets_exist(template_id):
    template = engine.load_template(template_id)
    seen = set()

    def refs(condition):
        if "all" in condition or "any" in condition:
            for c in condition.get("all", []) + condition.get("any", []):
                yield from refs(c)
        else:
            yield condition["question"]

    for section in template["sections"]:
        for ref in refs(section.get("showIf") or {"all": []}):
            assert ref in seen, f"{section['id']} depends on unknown {ref}"
        for q in section["questions"]:
            assert q["id"] not in seen, f"duplicate id {q['id']}"
            for ref in refs(q.get("showIf") or {"all": []}):
                assert ref in seen, f"{q['id']} depends on later/unknown {ref}"
            if q.get("optionSet"):
                assert q["optionSet"] in template["optionSets"]
            seen.add(q["id"])


# ─── Questionnaire rules ─────────────────────────────────────────────────────

def test_complete_answers_validate_and_hidden_branches_are_dropped():
    template = engine.load_template(FULL_TEMPLATE_ID)
    answers = _complete_answers(template)
    assert engine.validate_answers(template, answers) == []
    kept = engine.visible_answers(template, answers)
    assert "advancedNodeParties" not in kept  # only when "does not certify"
    assert "spaceFunction" not in kept  # space section hidden unless Space is selected


def test_does_not_certify_requires_its_follow_up_questions():
    template = engine.load_template(FULL_TEMPLATE_ID)
    answers = _complete_answers(template)
    answers["certAdvancedNode"] = "does_not_certify"
    for qid in ("advancedNodeTypes", "advancedNodeParties", "advancedNodeFacility", "advancedNodeUsage"):
        answers.pop(qid, None)
    missing = {issue["questionId"] for issue in engine.validate_answers(template, answers)}
    assert missing == {"advancedNodeTypes", "advancedNodeParties", "advancedNodeFacility", "advancedNodeUsage"}


def test_unanswered_question_is_not_treated_as_no():
    template = engine.load_template(US_PERSON_TEMPLATE_ID)
    answers = _complete_answers(template)
    del answers["programGovFunded"]
    issues = engine.validate_answers(template, answers)
    assert [i["questionId"] for i in issues] == ["programGovFunded"]


def test_nested_branch_hides_when_parent_branch_closes():
    template = engine.load_template(FULL_TEMPLATE_ID)
    answers = _complete_answers(template)
    answers["militaryInvolvement"] = ["meu"]  # stale answer while the parent certification is "certify"
    visible = engine.visible_question_ids(template, answers)
    assert "militaryInvolvement" not in visible
    assert "meuDescription" not in visible


def test_consignees_require_a_role():
    template = engine.load_template(US_PERSON_TEMPLATE_ID)
    answers = _complete_answers(template)
    answers["consignees"] = [_party()]
    assert [i["questionId"] for i in engine.validate_answers(template, answers)] == ["consignees"]


# ─── Intake validation ───────────────────────────────────────────────────────

def test_valid_online_intakes_pass_for_both_questionnaires():
    assert validate_intake(_intake())[0] == []
    issues, template = validate_intake(_intake(org_country="DE", ip_country="DE", us_person=None))
    assert issues == [] and template["id"] == FULL_TEMPLATE_ID


def test_geolocation_failure_blocks_submission():
    intake = _intake()
    intake["geolocation"] = {"status": "failed"}
    issues, _ = validate_intake(intake)
    assert any(i["questionId"] == "geolocation" for i in issues)


def test_questionnaire_must_match_routing():
    intake = _intake(us_person="no", template_id=US_PERSON_TEMPLATE_ID)
    issues, _ = validate_intake(intake)
    assert [i["questionId"] for i in issues] == ["questionnaireId"]


def test_trade_compliance_contact_is_required_on_secondary_path():
    intake = _intake(path="secondary", answers={})
    intake["customer"]["tradeComplianceContact"] = {}
    intake["secondaryDocument"] = {"objectKey": intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"}
    issues, _ = validate_intake(intake, draft_prefix=intake_service.draft_document_prefix(EMAIL))
    assert {i["questionId"] for i in issues} == {
        "tradeComplianceContact.name", "tradeComplianceContact.title",
        "tradeComplianceContact.phone", "tradeComplianceContact.email",
    }


def test_secondary_path_requires_document_owned_by_requestor():
    intake = _intake(path="secondary", answers={})
    intake["secondaryDocument"] = {"objectKey": "eval-request-drafts/someone-else/ab/form.pdf"}
    issues, _ = validate_intake(intake, draft_prefix=intake_service.draft_document_prefix(EMAIL))
    assert [i["questionId"] for i in issues] == ["secondaryDocument"]


def test_secondary_path_rejects_receiving_org_same_as_requestor():
    intake = _intake(path="secondary", answers={})
    intake["customer"]["receivingOrgSameAsRequesting"] = True
    intake["secondaryDocument"] = {"objectKey": intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"}
    issues, _ = validate_intake(intake, draft_prefix=intake_service.draft_document_prefix(EMAIL))
    assert [i["questionId"] for i in issues] == ["receivingOrgSameAsRequesting"]


async def test_prepare_intake_never_keeps_proxy_answers_for_secondary_customers():
    intake = _intake(path="secondary", answers={"certEmbargo": "certify"})
    intake["secondaryDocument"] = {"objectKey": intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf", "fileName": "form.pdf"}
    prepared, template, error = await intake_service.prepare_intake(EvalIntake(**intake), SESSION)
    assert error is None and template is None
    assert prepared["answers"] == {} and prepared["questionnaireId"] is None


def test_organization_type_is_not_required_or_described():
    intake = _intake(answers={})
    assert "organizationType" not in intake["customer"]
    issues, _ = validate_intake(intake)
    assert "organizationType" not in [i["questionId"] for i in issues]
    from features.jira.services.evaluation.intake_validation import build_description_adf
    from features.jira.services.evaluation.jira_forms import adf_text
    assert "Organization type" not in adf_text(build_description_adf(intake, None)["content"])


# ─── Create request ──────────────────────────────────────────────────────────

def _create_request(intake):
    return CreateEvalRequest(
        serviceDeskId="100",
        requestTypeId="200",
        requestFieldValues=RequestFieldValuesModel(summary="Eval Request"),
        intake=EvalIntake(**intake),
    )


def _patched(mock_jira):
    return (
        patch("features.jira.services.eval_service.is_jira_enabled", return_value=True),
        patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira),
        patch("features.jira.services.eval_service._check_eval_license_request_eligibility",
              new_callable=AsyncMock, return_value={"canCreateEval": True}),
        patch("features.jira.services.eval_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-1"),
        patch("features.jira.services.eval_service.activity_logger", MagicMock(log=AsyncMock())),
    )


async def test_incomplete_intake_is_rejected_before_jira_ticket_creation():
    intake = _intake()
    intake["answers"].pop("businessNature")
    mock_jira = MagicMock(create_service_desk_ticket=AsyncMock())
    p = _patched(mock_jira)
    with p[0], p[1], p[2], p[3], p[4]:
        res = await create_eval_license_request(_create_request(intake), SESSION)
    assert isinstance(res, JSONResponse) and res.status_code == 422
    mock_jira.create_service_desk_ticket.assert_not_called()


async def test_intake_request_creates_ticket_with_summary_and_stores_intake():
    mock_jira = MagicMock(
        create_service_desk_ticket=AsyncMock(return_value={"issueKey": "ATLPORTAL-9"}),
        submit_jsm_form=AsyncMock(),
        _make_request=AsyncMock(return_value={}),
    )
    store, drafts = MagicMock(), MagicMock()
    p = _patched(mock_jira)
    with p[0], p[1], p[2], p[3], p[4], \
         patch.object(intake_service, "get_intake_store", return_value=store), \
         patch.object(intake_service, "get_draft_store", return_value=drafts):
        res = await create_eval_license_request(_create_request(_intake()), SESSION)

    assert res["success"] is True
    payload = mock_jira.create_service_desk_ticket.call_args.args[0]
    assert "description" not in payload["requestFieldValues"]
    assert "intake" not in payload and "form" not in payload
    description_call = next(c for c in mock_jira._make_request.call_args_list if "description" in (c.kwargs.get("json_data") or {}).get("fields", {}))
    assert description_call.args[:2] == ("PUT", "/rest/api/3/issue/ATLPORTAL-9")
    assert description_call.kwargs["json_data"]["fields"]["description"]["type"] == "doc"
    mock_jira.submit_jsm_form.assert_not_called()
    ticket_key, stored, owner = store.add_version.call_args.args
    assert (ticket_key, owner, stored["questionnaireId"]) == ("ATLPORTAL-9", EMAIL, US_PERSON_TEMPLATE_ID)
    drafts.delete.assert_called_once_with(EMAIL, "new")


async def test_secondary_request_attaches_the_pdf_before_writing_the_description():
    intake, _ = _secondary_intake()
    mock_jira = _jira_for_documents()
    calls = []
    mock_jira.upload_attachments_streamed.side_effect = lambda *a, **k: calls.append("upload") or {"success": True, "data": [{"id": "10501"}]}
    mock_jira.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "ATLPORTAL-9"})
    mock_jira._make_request = AsyncMock(side_effect=lambda *a, **k: calls.append("description") or {} if "description" in ((k.get("json_data") or {}).get("fields") or {}) else {})
    store = MagicMock()
    p = _patched(mock_jira)
    with p[0], p[1], p[2], p[3], p[4], \
         patch.object(intake_service, "s3_client", _s3_for_documents([])), \
         patch.object(intake_service, "get_intake_store", return_value=store), \
         patch.object(intake_service, "get_draft_store", return_value=MagicMock()):
        res = await create_eval_license_request(_create_request(intake), SESSION)

    assert res["success"] is True and calls == ["upload", "description"]
    description_call = next(c for c in mock_jira._make_request.call_args_list if "description" in (c.kwargs.get("json_data") or {}).get("fields", {}))
    content = description_call.kwargs["json_data"]["fields"]["description"]["content"]
    assert {"type": "media", "attrs": {"id": "0f8e7d6c-5b4a-4321-9876-0123456789ab", "type": "file", "collection": ""}} in content[-2]["content"]
    stored = store.add_version.call_args.args[1]
    assert stored["secondaryDocument"]["jiraAttachmentId"] == "10501"


def _secondary_intake():
    intake = _intake(path="secondary", answers={})
    source = intake_service.draft_document_prefix(EMAIL) + "ab/form.pdf"
    intake["secondaryDocument"] = {"objectKey": source, "fileName": "form.pdf"}
    return intake, source


def _jira_for_documents(upload=None, media_id="0f8e7d6c-5b4a-4321-9876-0123456789ab"):
    return MagicMock(
        get_issue_property=AsyncMock(return_value={"success": False}),
        add_issue_property=AsyncMock(return_value={"success": True}),
        upload_attachments_streamed=AsyncMock(return_value=upload if upload is not None else {"success": True, "data": [{"id": "10501", "filename": "form.pdf"}]}),
        get_media_id_from_attachment=AsyncMock(return_value=media_id),
    )


def _s3_for_documents(uploaded):
    def download(object_key, path):
        with open(path, "wb") as fh:
            fh.write(b"%PDF-1.7 test")
        uploaded.append(object_key)
        return True

    return MagicMock(copy_object=MagicMock(return_value=True), download_to_path=MagicMock(side_effect=download))


async def test_secondary_document_is_moved_onto_the_ticket_and_attached_in_jira():
    intake, source = _secondary_intake()
    jira, downloaded = _jira_for_documents(), []
    s3 = _s3_for_documents(downloaded)
    with patch.object(intake_service, "s3_client", s3), \
         patch.object(intake_service, "get_intake_store", return_value=MagicMock()), \
         patch.object(intake_service, "get_draft_store", return_value=MagicMock()):
        await intake_service.finalize_created_intake(jira, "ATLPORTAL-9", intake, SESSION)

    destination = s3.copy_object.call_args.args[1]
    assert destination.startswith("ATLPORTAL-9/") and destination.endswith("/form.pdf")
    doc = intake["secondaryDocument"]
    assert doc["objectKey"] == destination and downloaded == [destination]
    assert (doc["jiraAttachmentId"], doc["jiraMediaId"]) == ("10501", "0f8e7d6c-5b4a-4321-9876-0123456789ab")
    meta = jira.upload_attachments_streamed.call_args.args[1][0]
    assert (meta["filename"], meta["content_type"], meta["size_bytes"]) == ("form.pdf", "application/pdf", 13)
    assert not os.path.exists(meta["tmp_path"])
    # A real Jira attachment is listed by Atlas already; no duplicate S3 entry.
    jira.add_issue_property.assert_not_called()
    s3.delete_file.assert_called_once_with(source)

    # Calling again (create flow, then finalize) never uploads twice.
    await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake)
    assert jira.upload_attachments_streamed.await_count == 1


async def test_failed_jira_upload_falls_back_to_atlas_attachments():
    intake, source = _secondary_intake()
    jira = _jira_for_documents(upload={"success": False, "error": "413"})
    s3 = _s3_for_documents([])
    with patch.object(intake_service, "s3_client", s3):
        await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake)

    doc = intake["secondaryDocument"]
    assert "jiraAttachmentId" not in doc and doc["objectKey"].startswith("ATLPORTAL-9/")
    assert jira.add_issue_property.call_args.args[2][0]["objectKey"] == doc["objectKey"]
    s3.delete_file.assert_called_once_with(source)


async def test_unchanged_document_on_resubmission_reuses_its_jira_attachment():
    key = "ATLPORTAL-9/ab12cd34/form.pdf"
    previous = {"intake": {"secondaryDocument": {"objectKey": key, "jiraAttachmentId": "10501", "jiraMediaId": "m-1"}}}
    intake = {"path": "secondary", "secondaryDocument": {"objectKey": key, "fileName": "form.pdf"}}
    jira, s3 = _jira_for_documents(), _s3_for_documents([])
    with patch.object(intake_service, "s3_client", s3), \
         patch.object(intake_service, "get_intake_store", return_value=MagicMock(list_versions=MagicMock(return_value=[previous]))):
        await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake)

    assert intake["secondaryDocument"] == {"objectKey": key, "fileName": "form.pdf", "jiraAttachmentId": "10501", "jiraMediaId": "m-1"}
    jira.upload_attachments_streamed.assert_not_called()
    s3.copy_object.assert_not_called()
    s3.delete_file.assert_not_called()


async def test_ticket_from_before_jira_attachments_gets_the_pdf_attached_once():
    key = "ATLPORTAL-9/ab12cd34/form.pdf"
    other = {"name": "log.txt", "objectKey": "ATLPORTAL-9/x/log.txt"}
    intake = {"path": "secondary", "secondaryDocument": {"objectKey": key, "fileName": "form.pdf", "size": 13}}
    jira, downloaded = _jira_for_documents(), []
    s3 = _s3_for_documents(downloaded)
    jira.get_issue_property = AsyncMock(return_value={"success": True, "value": [{"name": "form.pdf", "objectKey": key}, other]})
    jira._make_request = AsyncMock(return_value={"fields": {"attachment": [{"id": "7", "filename": "form.pdf", "size": 99}]}})
    with patch.object(intake_service, "s3_client", s3), \
         patch.object(intake_service, "get_intake_store", return_value=MagicMock(list_versions=MagicMock(return_value=[]))):
        await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", intake)

    # A same-named attachment of a different size is not this file.
    assert downloaded == [key] and intake["secondaryDocument"]["jiraAttachmentId"] == "10501"
    jira.add_issue_property.assert_awaited_once_with("ATLPORTAL-9", "s3_attachments", [other])

    # Running it again for the same stored document finds the attachment instead of uploading again.
    again = {"path": "secondary", "secondaryDocument": {"objectKey": key, "fileName": "form.pdf", "size": 13}}
    jira._make_request = AsyncMock(return_value={"fields": {"attachment": [{"id": "10501", "filename": "form.pdf", "size": 13}]}})
    with patch.object(intake_service, "s3_client", s3), \
         patch.object(intake_service, "get_intake_store", return_value=MagicMock(list_versions=MagicMock(return_value=[]))):
        await intake_service.attach_secondary_document(jira, "ATLPORTAL-9", again)
    assert again["secondaryDocument"]["jiraAttachmentId"] == "10501"
    assert downloaded == [key, key]
    assert jira.upload_attachments_streamed.await_count == 1


async def test_client_supplied_jira_attachment_fields_are_ignored():
    intake, _ = _secondary_intake()
    intake["secondaryDocument"].update({"jiraAttachmentId": "999", "jiraMediaId": "forged"})
    stored, _, error = await intake_service.prepare_intake(EvalIntake(**intake), SESSION)
    assert error is None
    assert stored["secondaryDocument"] == {"objectKey": intake["secondaryDocument"]["objectKey"], "fileName": "form.pdf"}


def test_secondary_description_shows_the_pdf_file_card_and_an_atlas_link():
    from features.jira.services.evaluation.intake_validation import build_description_adf
    from features.jira.services.evaluation.jira_forms import adf_text

    intake = _intake(path="secondary", answers={})
    intake["secondaryDocument"] = {"objectKey": "ATLPORTAL-9/ab12cd34/form v2.pdf", "fileName": "form v2.pdf", "jiraAttachmentId": "10501", "jiraMediaId": "m-1"}
    with patch("features.jira.services.evaluation.intake_validation.settings", MagicMock(FRONTEND_URL="https://atlas.example/")):
        content = build_description_adf(intake, None)["content"]
        without_card = build_description_adf(intake, None, with_media=False)["content"]

    start = next(i for i, b in enumerate(content) if adf_text(b) == "Completed questionnaire (secondary customer)")
    card, line = content[start + 1], content[start + 2]
    assert card == {"type": "mediaGroup", "content": [{"type": "media", "attrs": {"id": "m-1", "type": "file", "collection": ""}}]}
    assert adf_text(line).startswith("form v2.pdf – attached to this request.")
    link = line["content"][-1]
    assert link["marks"][0]["attrs"]["href"] == "https://atlas.example/api/jira/attachments/s3/download?objectKey=ATLPORTAL-9/ab12cd34/form%20v2.pdf"
    assert not any(b["type"] == "mediaGroup" for b in without_card) and line in without_card

    intake["secondaryDocument"] = {"objectKey": "ATLPORTAL-9/ab12cd34/form.pdf", "fileName": "form.pdf"}
    text = [adf_text(b) for b in build_description_adf(intake, None)["content"]]
    assert any(t.startswith("form.pdf – stored in Atlas Portal.") for t in text)
    with patch("features.jira.services.evaluation.intake_validation.settings", MagicMock(FRONTEND_URL="http://localhost:3000")):
        local = build_description_adf(intake, None)["content"]
    assert "localhost" not in str(local) and "form.pdf – stored in Atlas Portal." in [adf_text(b) for b in local]


async def test_description_is_written_without_the_file_card_if_jira_rejects_it():
    intake = _intake(path="secondary", answers={})
    intake["secondaryDocument"] = {"objectKey": "ATLPORTAL-9/ab/form.pdf", "fileName": "form.pdf", "jiraAttachmentId": "1", "jiraMediaId": "m-1"}
    written = []

    async def put(doc):
        written.append(doc)
        return not any(b["type"] == "mediaGroup" for b in doc["content"])

    assert await intake_service.write_description(intake, None, put) is True
    assert [any(b["type"] == "mediaGroup" for b in d["content"]) for d in written] == [True, False]
