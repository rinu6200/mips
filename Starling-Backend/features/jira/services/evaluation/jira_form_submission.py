"""Persist questionnaire answers to the Jira Form on the created evaluation issue.

Workflow (Jira Forms API, verified in UAT):
1. GET  /issue/{key}/form                    – reuse an attached copy of the template if present
2. POST /issue/{key}/form {formTemplate:{id}} – attach the template otherwise
3. GET  /issue/{key}/form/{formId}           – confirm the attached design matches our snapshot
4. PUT  /issue/{key}/form/{formId}/action/reopen (only if already submitted and answers differ)
5. PUT  /issue/{key}/form/{formId} {answers}  – save answers (attaching does not save answers)
6. PUT  /issue/{key}/form/{formId}/action/submit
7. GET  /issue/{key}/form/{formId}           – verify the stored answers

Every step is safe to repeat, so a failed attempt can be retried without attaching a second
copy of the form or submitting twice. Failures are returned as a recoverable state, never raised.
"""

from datetime import datetime, timezone
from typing import Any, Dict, Iterable, Optional

from features.jira.services.evaluation import jira_form_engine as engine
from features.jira.services.evaluation.jira_forms import CHOICE_TYPES, JiraFormError, forms_request
from utils.logger import logger

STATUS_SUBMITTED = "submitted"
STATUS_FAILED = "failed"
STATUS_PENDING = "pending"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _normalized_answer(field: Dict[str, Any], answer: Any) -> Any:
    answer = answer if isinstance(answer, dict) else {}
    if field["type"] in CHOICE_TYPES:
        return sorted(str(c) for c in answer.get("choices") or [])
    if field["type"] == "date":
        return (answer.get("date") or "")[:10]
    text = answer.get("text")
    if text is None and isinstance(answer.get("adf"), dict):
        from features.jira.services.evaluation.jira_forms import adf_text

        text = adf_text(answer["adf"])
    # Multi-line answers (repeatable-group overflow text) may come back with normalized line breaks.
    return " ".join((text or "").split())


def _mismatches(schema: Dict[str, Any], expected: Dict[str, Dict[str, Any]], stored: Dict[str, Any]) -> list:
    """Question ids whose stored Jira answer differs from what we saved."""
    different = []
    for qid, answer in expected.items():
        field = schema["fields"].get(qid)
        if field and _normalized_answer(field, answer) != _normalized_answer(field, stored.get(qid)):
            different.append(qid)
    return different


def _design_mismatches(schema: Dict[str, Any], design: Dict[str, Any], question_ids) -> list:
    """Questions whose id/key/type on the attached form no longer match the snapshot."""
    questions = (design or {}).get("questions") or {}
    different = []
    for qid in question_ids:
        field = schema["fields"][qid]
        attached = questions.get(qid)
        if not isinstance(attached, dict) or (attached.get("type") or "") != field["jiraType"]:
            different.append(qid)
        elif field.get("keySource") == "questionKey" and (attached.get("questionKey") or "") != field["key"]:
            different.append(qid)
    return different


async def _reopen_superseded(issue_key: str, index: list, template_ids: set) -> list:
    """Reopen submitted copies of the other questionnaire (best effort; answers stay for audit)."""
    reopened = []
    for entry in index:
        if not isinstance(entry, dict) or not entry.get("submitted"):
            continue
        if str((entry.get("formTemplate") or {}).get("id")) not in template_ids:
            continue
        try:
            await forms_request("PUT", f"/issue/{issue_key}/form/{entry['id']}/action/reopen", operation="reopen_superseded")
            reopened.append(entry.get("name") or str(entry.get("id")))
            logger.info(f"[jira_form_submission] [{issue_key}] reopened superseded form {entry.get('id')}")
        except JiraFormError as exc:
            logger.warning(f"[jira_form_submission] [{issue_key}] could not reopen superseded form {entry.get('id')}: {exc.code}")
    return reopened


async def persist_answers(
    issue_key: str,
    schema: Dict[str, Any],
    answers: Dict[str, Any],
    *,
    resubmission: bool = False,
    superseded_template_ids: Iterable[str] = (),
) -> Dict[str, Any]:
    """Attach, save, submit and verify. Returns the jiraForm state stored with the intake version.

    superseded_template_ids are the other questionnaire forms: on resubmission, a submitted copy
    of one of them belongs to an earlier routing decision and is reopened so that only the
    current questionnaire remains submitted on the issue.
    """
    template_id = schema["formId"]
    expected = engine.jira_answers(schema, answers, clear_hidden=resubmission)
    filled = {qid: a for qid, a in expected.items() if a.get("text") or a.get("choices") or a.get("date")}
    state: Dict[str, Any] = {
        "formTemplateId": template_id,
        "formName": schema.get("name"),
        "status": STATUS_FAILED,
        "attemptedAt": _now(),
        "answerCount": len(filled),
    }
    not_in_form = engine.entries_not_in_form(schema, answers)
    if not_in_form:
        # Kept in Atlas and the issue description; the form has no overflow question to hold them.
        state["groupEntriesNotInForm"] = not_in_form
        logger.warning(f"[jira_form_submission] [{issue_key}] form has no overflow question for {not_in_form}")
    step = "list_issue_forms"
    try:
        index = await forms_request("GET", f"/issue/{issue_key}/form", operation=step) or []
        entry = next(
            (f for f in index if isinstance(f, dict) and str((f.get("formTemplate") or {}).get("id")) == template_id),
            None,
        )
        if entry is None:
            step = "attach"
            entry = await forms_request("POST", f"/issue/{issue_key}/form", json_body={"formTemplate": {"id": template_id}}, operation=step)
            logger.info(f"[jira_form_submission] [{issue_key}] attached form template {template_id} as {entry.get('id')}")
        form_id = str(entry.get("id") or "")
        if not form_id:
            raise JiraFormError("Jira did not return the attached form.", 502, "jira_invalid_response")
        state["issueFormId"] = form_id

        step = "read_form"
        form = await forms_request("GET", f"/issue/{issue_key}/form/{form_id}", operation=step) or {}
        changed = _design_mismatches(schema, form.get("design"), filled.keys())
        if changed:
            raise JiraFormError(
                "The Jira questionnaire changed after it was answered; the answers could not be mapped safely.",
                409,
                "form_changed",
            )

        status = ((form.get("state") or {}).get("status") or "o").lower()
        stored = (form.get("state") or {}).get("answers") or {}
        if status in ("s", "l") and not _mismatches(schema, filled, stored) and not (resubmission and _mismatches(schema, expected, stored)):
            # A previous attempt already saved and submitted these exact answers.
            state.update({"status": STATUS_SUBMITTED, "submittedAt": _now(), "verified": True})
            if resubmission:
                superseded = await _reopen_superseded(issue_key, index, set(superseded_template_ids) - {template_id})
                if superseded:
                    state["supersededForms"] = superseded
            return state
        if status in ("s", "l"):
            step = "reopen"
            await forms_request("PUT", f"/issue/{issue_key}/form/{form_id}/action/reopen", operation=step)

        step = "save_answers"
        await forms_request("PUT", f"/issue/{issue_key}/form/{form_id}", json_body={"answers": expected}, operation=step)
        step = "submit"
        submitted = await forms_request("PUT", f"/issue/{issue_key}/form/{form_id}/action/submit", operation=step) or {}

        step = "verify"
        form = await forms_request("GET", f"/issue/{issue_key}/form/{form_id}", operation=step) or {}
        different = _mismatches(schema, expected if resubmission else filled, (form.get("state") or {}).get("answers") or {})
        if different:
            logger.error(f"[jira_form_submission] [{issue_key}] stored answers differ for questions {different}")
            raise JiraFormError("Jira did not store every answer.", 502, "answers_not_stored")
        state.update({
            "status": STATUS_SUBMITTED,
            "jiraStatus": submitted.get("status") or (form.get("state") or {}).get("status"),
            "submittedAt": _now(),
            "verified": True,
        })
        logger.info(f"[jira_form_submission] [{issue_key}] ✓ form {form_id} saved and submitted ({len(filled)} answers)")
        if resubmission:
            superseded = await _reopen_superseded(issue_key, index, set(superseded_template_ids) - {template_id})
            if superseded:
                state["supersededForms"] = superseded
        return state
    except JiraFormError as exc:
        logger.error(f"[jira_form_submission] [{issue_key}] ✗ step={step} code={exc.code} {exc.message}")
        state.update({"failedStep": step, "errorCode": exc.code, "error": exc.message})
        if exc.question_ids:
            fields = schema.get("fields", {})
            state["questions"] = [fields[q]["key"] if q in fields else f"jira:{q}" for q in exc.question_ids]
        return state
    except Exception as exc:  # never fail the already-created ticket
        logger.error(f"[jira_form_submission] [{issue_key}] ✗ step={step} unexpected {exc}", exc_info=True)
        state.update({"failedStep": step, "errorCode": "unexpected", "error": "Unexpected error while saving the Jira form."})
        return state


def public_state(state: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not isinstance(state, dict):
        return None
    keys = ("status", "formName", "submittedAt", "attemptedAt", "failedStep", "error", "questions", "answerCount", "verified", "attempts", "supersededForms", "groupEntriesNotInForm")
    return {k: state[k] for k in keys if k in state}
