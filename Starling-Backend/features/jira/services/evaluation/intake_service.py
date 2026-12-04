"""APINTAKE-49 evaluation intake: questionnaires, drafts, secondary-customer documents and GTC review."""

import hashlib
import os
import re
import traceback
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from fastapi import HTTPException, UploadFile
from fastapi.responses import JSONResponse

from config.constants import (
    EVAL_DURATION_CUSTOM_FIELD,
    EVAL_LICENSE_TYPE_CUSTOM_FIELD,
    EVAL_PRODUCT_CUSTOM_FIELD,
    SENT_BACK_FOR_REWORK,
)
from config.jira_mapping import is_jira_enabled
from config.settings import settings
from features.jira.helpers.helper import _is_gtc_user, _is_ticket_requestor
from features.jira.schemas import EvalIntake, ResubmitEvalIntakeRequest, RouteEvalQuestionnaireRequest
from features.jira.services.evaluation import questionnaire_engine as engine
from features.jira.services.evaluation.intake_repo import (
    PayloadTooLargeError,
    get_draft_store,
    get_intake_store,
)
from features.jira.services.evaluation.intake_validation import (
    PATH_SECONDARY,
    build_description_adf,
    validate_intake,
)
from features.jira.services.evaluation.routing import US_PERSON_QUESTION, determine_questionnaire
from utils.jira_client import get_jira_client
from utils.logger import logger
from utils.s3_client import s3_client

DRAFT_KEY_RE = re.compile(r"^(new|[A-Z][A-Z0-9_]*-\d+)$")
DRAFT_DOCUMENT_ROOT = "eval-request-drafts"
MAX_DOCUMENT_BYTES = 20 * 1024 * 1024
INTERNAL_ACCOUNT_TYPES = ("atlassian", "readonlyagent")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _owner(session_data: Dict[str, Any]) -> str:
    email = (session_data.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="No email in session")
    return email


def draft_document_prefix(email: str) -> str:
    digest = hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()[:24]
    return f"{DRAFT_DOCUMENT_ROOT}/{digest}/"


def _check_draft_key(draft_key: str) -> str:
    if not DRAFT_KEY_RE.match(draft_key or ""):
        raise HTTPException(status_code=400, detail="Invalid draft key")
    return draft_key


def _owned_document_key(session_data: Dict[str, Any], object_key: str) -> str:
    key = (object_key or "").strip()
    if not key or ".." in key or not key.startswith(draft_document_prefix(_owner(session_data))):
        raise HTTPException(status_code=404, detail="Document not found")
    return key


def _safe_pdf_name(filename: Optional[str]) -> str:
    base = os.path.basename((filename or "").replace("\\", "/")).strip()
    base = re.sub(r"[^A-Za-z0-9._ ()-]", "_", base)[:120].strip(" .")
    if not base.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Upload the completed questionnaire as a PDF file")
    return base


# ─── Questionnaires & routing ────────────────────────────────────────────────

async def get_questionnaire_template(template_id: str):
    try:
        return engine.load_template(template_id)
    except engine.UnknownTemplateError:
        raise HTTPException(status_code=404, detail="Questionnaire not found")


async def route_questionnaire(body: RouteEvalQuestionnaireRequest):
    decision = determine_questionnaire(body.organizationCountry, body.ipCountry, body.usPersonAnswer)
    return {"success": True, "usPersonQuestion": US_PERSON_QUESTION, **decision}


# ─── Drafts ──────────────────────────────────────────────────────────────────

async def get_draft(session_data: Dict[str, Any], draft_key: str):
    stored = get_draft_store().get(_owner(session_data), _check_draft_key(draft_key))
    if not stored:
        return {"success": True, "draft": None, "updatedAt": None}
    return {"success": True, **stored}


async def save_draft(session_data: Dict[str, Any], draft_key: str, draft: Dict[str, Any]):
    try:
        updated_at = get_draft_store().put(_owner(session_data), _check_draft_key(draft_key), draft)
    except PayloadTooLargeError as exc:
        return JSONResponse(status_code=413, content={"success": False, "error": str(exc)})
    return {"success": True, "updatedAt": updated_at}


async def delete_draft(session_data: Dict[str, Any], draft_key: str):
    get_draft_store().delete(_owner(session_data), _check_draft_key(draft_key))
    return {"success": True}


async def upload_draft_document(session_data: Dict[str, Any], draft_key: str, file: UploadFile):
    _check_draft_key(draft_key)
    file_name = _safe_pdf_name(file.filename)
    data = await file.read(MAX_DOCUMENT_BYTES + 1)
    if len(data) > MAX_DOCUMENT_BYTES:
        raise HTTPException(status_code=413, detail="The PDF must be 20 MB or smaller")
    if not data.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="The uploaded file is not a valid PDF")

    object_key = f"{draft_document_prefix(_owner(session_data))}{uuid.uuid4().hex[:8]}/{file_name}"
    s3_client.upload_bytes(data, object_key, content_type="application/pdf")
    return {
        "success": True,
        "document": {"objectKey": object_key, "fileName": file_name, "size": len(data), "uploadedAt": _now()},
    }


async def get_draft_document_url(session_data: Dict[str, Any], object_key: str):
    url = s3_client.generate_download_url(_owned_document_key(session_data, object_key), expiration=900)
    if not url:
        raise HTTPException(status_code=500, detail="Failed to generate download link")
    return {"success": True, "url": url}


async def delete_draft_document(session_data: Dict[str, Any], object_key: str):
    s3_client.delete_file(_owned_document_key(session_data, object_key))
    return {"success": True}


async def get_secondary_template_url():
    key = (settings.S3_EVAL_SECONDARY_TEMPLATE_KEY or "").strip()
    if not key:
        return JSONResponse(
            status_code=404,
            content={"success": False, "error": "The secondary-customer questionnaire is not available yet. Contact Atlas Portal support."},
        )
    url = s3_client.generate_download_url(key, expiration=900)
    if not url:
        raise HTTPException(status_code=500, detail="Failed to generate download link")
    return {"success": True, "url": url, "fileName": key.rsplit("/", 1)[-1]}


# ─── Submission ──────────────────────────────────────────────────────────────

def prepare_intake(
    intake_model: EvalIntake,
    session_data: Dict[str, Any],
    ticket_key: Optional[str] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], Optional[JSONResponse]]:
    """Validate and normalise an intake. Returns (intake, template, error_response)."""
    intake = intake_model.model_dump()
    issues, template = validate_intake(
        intake,
        draft_prefix=draft_document_prefix(_owner(session_data)),
        ticket_prefix=f"{ticket_key}/" if ticket_key else None,
    )
    if issues:
        return None, None, JSONResponse(
            status_code=422,
            content={
                "success": False,
                "error": "Complete the missing information before submitting.",
                "issues": issues,
            },
        )

    if intake.get("path") == PATH_SECONDARY:
        # The receiving organization answers on its own PDF; never store proxy answers.
        intake.update({"answers": {}, "questionnaireId": None, "usPersonAnswer": None})
    else:
        intake["answers"] = engine.visible_answers(template, intake.get("answers") or {})
        intake["secondaryDocument"] = None
    intake["schemaVersion"] = 1
    return intake, template, None


def description_for(intake: Dict[str, Any], template: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    product_label = ((intake.get("license") or {}).get("productLabel") or "").strip()
    return build_description_adf(intake, template, product_label)


async def _register_ticket_attachment(jira_client: Any, ticket_key: str, file_name: str, object_key: str) -> None:
    """Expose the file in Atlas ticket attachments the same way creation-time S3 uploads are."""
    from urllib.parse import quote

    existing = await jira_client.get_issue_property(ticket_key, "s3_attachments")
    attachments = existing.get("value") if existing.get("success") else []
    if not isinstance(attachments, list):
        attachments = []
    attachments.append({
        "name": file_name,
        "url": f"/api/jira/attachments/s3/download?objectKey={quote(object_key)}",
        "objectKey": object_key,
        "createdAt": datetime.now().isoformat(),
    })
    await jira_client.add_issue_property(ticket_key, "s3_attachments", attachments)


async def _move_secondary_document(jira_client: Any, ticket_key: str, intake: Dict[str, Any]) -> None:
    doc = intake.get("secondaryDocument")
    if not isinstance(doc, dict):
        return
    source = doc.get("objectKey") or ""
    if source.startswith(f"{ticket_key}/"):
        return
    file_name = doc.get("fileName") or source.rsplit("/", 1)[-1]
    destination = f"{ticket_key}/{uuid.uuid4().hex[:8]}/{file_name}"
    if not s3_client.copy_object(source, destination):
        raise RuntimeError(f"Failed to copy secondary questionnaire to {ticket_key}")
    doc["objectKey"] = destination
    await _register_ticket_attachment(jira_client, ticket_key, file_name, destination)
    s3_client.delete_file(source)


async def finalize_created_intake(
    jira_client: Any,
    issue_key: str,
    intake: Dict[str, Any],
    session_data: Dict[str, Any],
) -> None:
    """Persist the intake after Jira created the ticket. Failures are logged, not raised,
    because the request already exists in Jira."""
    owner = _owner(session_data)
    try:
        await _move_secondary_document(jira_client, issue_key, intake)
    except Exception:
        logger.error(f"[intake_service] [finalize_created_intake][{issue_key}] ✗ document\n{traceback.format_exc()}")
    try:
        get_intake_store().add_version(issue_key, intake, owner)
    except Exception:
        logger.error(f"[intake_service] [finalize_created_intake][{issue_key}] ✗ intake store\n{traceback.format_exc()}")
        return
    try:
        get_draft_store().delete(owner, "new")
    except Exception:
        logger.warning(f"[intake_service] [finalize_created_intake][{issue_key}] draft cleanup failed")


def _project_ticket(ticket_key: str) -> str:
    project_key = settings.JIRA_PROJECT_KEY or ""
    if not ticket_key.startswith(project_key + "-"):
        raise HTTPException(status_code=404, detail="Ticket not found")
    return ticket_key


async def get_ticket_intake(ticket_key: str, session_data: Dict[str, Any]):
    """Intake versions for GTC, internal agents and the requestor."""
    _project_ticket(ticket_key)
    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")
    ticket = await jira_client.get_ticket_by_key(ticket_key)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    allowed = (
        _is_gtc_user(session_data.get("email"))
        or session_data.get("accountType") in INTERNAL_ACCOUNT_TYPES
        or _is_ticket_requestor(session_data, ticket)
    )
    if not allowed:
        raise HTTPException(status_code=404, detail="Ticket not found")

    versions = get_intake_store().list_versions(ticket_key)
    if not versions:
        return JSONResponse(status_code=404, content={"success": False, "error": "No intake for this ticket"})
    return {"success": True, "versions": versions, "latest": versions[-1]}


async def resubmit_ticket_intake(ticket_key: str, body: ResubmitEvalIntakeRequest, session_data: Dict[str, Any]):
    """The requestor amends the intake while the ticket is sent back for rework."""
    _project_ticket(ticket_key)
    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})
    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    ticket = await jira_client.get_ticket_by_key(ticket_key)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    if (ticket.get("status") or "").strip().lower() != SENT_BACK_FOR_REWORK:
        return JSONResponse(status_code=409, content={"success": False, "error": "This request is not waiting for rework"})
    if not _is_ticket_requestor(session_data, ticket):
        raise HTTPException(status_code=403, detail="Only the requestor can resubmit this evaluation")

    intake, template, error = prepare_intake(body.intake, session_data, ticket_key=ticket_key)
    if error:
        return error

    fields: Dict[str, Any] = {"summary": body.summary}
    if EVAL_PRODUCT_CUSTOM_FIELD:
        fields[EVAL_PRODUCT_CUSTOM_FIELD] = {"id": body.evalProductId}
    if EVAL_LICENSE_TYPE_CUSTOM_FIELD and body.licenseType.strip():
        fields[EVAL_LICENSE_TYPE_CUSTOM_FIELD] = {"value": body.licenseType.strip()}
    if EVAL_DURATION_CUSTOM_FIELD:
        fields[EVAL_DURATION_CUSTOM_FIELD] = body.evalDuration

    updated = await jira_client.update_issue(ticket_key, fields)
    if not updated.get("success"):
        return JSONResponse(status_code=500, content={"success": False, "error": "Failed to update the evaluation request"})

    # Best effort: the summary is a convenience for Jira users; the stored intake is authoritative.
    described = await jira_client.update_issue(ticket_key, {"description": description_for(intake, template)})
    if not described.get("success"):
        logger.warning(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] description not updated: {described.get('error')}")

    owner = _owner(session_data)
    try:
        await _move_secondary_document(jira_client, ticket_key, intake)
        get_intake_store().add_version(ticket_key, intake, owner)
    except Exception:
        logger.error(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] ✗\n{traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": "Failed to save the amended questionnaire"})
    try:
        get_draft_store().delete(owner, ticket_key)
    except Exception:
        logger.warning(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] draft cleanup failed")
    return {"success": True}
