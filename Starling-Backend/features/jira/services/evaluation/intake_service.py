"""APINTAKE-49 evaluation intake: questionnaires, drafts, secondary-customer documents and GTC review."""

import hashlib
import os
import re
import tempfile
import traceback
import uuid
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, Optional, Tuple

from fastapi import HTTPException, Request, UploadFile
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
from features.jira.schemas import (
    EvalIntake,
    ResolveJiraQuestionnaireRequest,
    ResubmitEvalIntakeRequest,
    RouteEvalQuestionnaireRequest,
)
from features.jira.services.evaluation import ip_verification, jira_form_submission, jira_forms
from features.jira.services.evaluation import jira_form_engine as jira_engine
from features.jira.services.evaluation import questionnaire_engine as engine
from features.jira.services.evaluation.intake_repo import (
    PayloadTooLargeError,
    ResubmitLeaseLostError,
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
# The client sends these; the Jira attachment fields are only ever set by the server.
CLIENT_DOCUMENT_FIELDS = ("objectKey", "fileName", "size", "uploadedAt")
JIRA_DOCUMENT_FIELDS = ("jiraAttachmentId", "jiraMediaId")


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


def _jira_error(exc: "jira_forms.JiraFormError") -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"success": False, "error": exc.message, "code": exc.code})


async def get_questionnaire_mode():
    """Which questionnaire source the wizard must use; the backend enforces the same choice."""
    try:
        return {"success": True, "mode": jira_forms.questionnaire_mode()}
    except jira_forms.JiraFormError as exc:
        return _jira_error(exc)


async def resolve_jira_questionnaire(body: ResolveJiraQuestionnaireRequest, http_request: Request):
    """Route with the server-verified IP country and return the selected Jira questionnaire.

    The client never chooses a form: it supplies only the organization country and the
    U.S.-person answer, and receives the questionnaire the routing rules select.
    """
    try:
        if jira_forms.questionnaire_mode() != jira_forms.MODE_JIRA:
            return JSONResponse(status_code=409, content={"success": False, "error": "Jira questionnaires are not enabled.", "code": "jira_disabled"})
    except jira_forms.JiraFormError as exc:
        return _jira_error(exc)
    try:
        geolocation = await ip_verification.verify_request_country(
            http_request.headers, http_request.client.host if http_request.client else None
        )
    except ip_verification.IpVerificationError as exc:
        return JSONResponse(status_code=exc.status_code, content={"success": False, "error": exc.message, "code": exc.code})

    decision = determine_questionnaire(body.organizationCountry, geolocation["countryCode"], body.usPersonAnswer)
    questionnaire = None
    if decision["templateId"] and body.includeQuestionnaire:
        try:
            questionnaire = await jira_forms.get_questionnaire(decision["templateId"])
        except jira_forms.JiraFormError as exc:
            return _jira_error(exc)
    return {
        "success": True,
        "mode": jira_forms.MODE_JIRA,
        "geolocation": {**geolocation, "checkedAt": geolocation.get("verifiedAt")},
        "usPersonQuestion": US_PERSON_QUESTION,
        **decision,
        "questionnaire": questionnaire,
    }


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

async def _server_geolocation(intake: Dict[str, Any], http_request: Optional[Request], mode: str) -> Optional[JSONResponse]:
    """Replace the client-reported geolocation with the server-verified one when required.

    Verification is required for Jira questionnaires and wherever EVAL_TRUSTED_PROXY_HOPS is
    configured. It fails closed: an unverifiable country blocks the submission.
    """
    if mode != jira_forms.MODE_JIRA and settings.EVAL_TRUSTED_PROXY_HOPS is None:
        return None
    try:
        if http_request is None:
            raise ip_verification.IpVerificationError("Your location could not be verified.", "ip_request_missing", 503)
        verified = await ip_verification.verify_request_country(
            http_request.headers, http_request.client.host if http_request.client else None
        )
    except ip_verification.IpVerificationError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "success": False,
                "error": exc.message,
                "code": exc.code,
                "issues": [{"sectionId": "questionnaire", "questionId": "geolocation", "message": exc.message}],
            },
        )
    client_geo = intake.get("geolocation") if isinstance(intake.get("geolocation"), dict) else {}
    intake["clientGeolocation"] = client_geo
    intake["geolocation"] = {**verified, "checkedAt": verified.get("verifiedAt")}
    return None


async def prepare_intake(
    intake_model: EvalIntake,
    session_data: Dict[str, Any],
    ticket_key: Optional[str] = None,
    http_request: Optional[Request] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], Optional[JSONResponse]]:
    """Validate and normalise an intake. Returns (intake, template, error_response).

    For Jira questionnaires `template` is the normalized Jira Form schema.
    """
    intake = intake_model.model_dump()
    try:
        mode = jira_forms.questionnaire_mode()
    except jira_forms.JiraFormError as exc:
        return None, None, _jira_error(exc)

    geo_error = await _server_geolocation(intake, http_request, mode)
    if geo_error:
        return None, None, geo_error

    jira_schema = None
    if mode == jira_forms.MODE_JIRA and intake.get("path") != PATH_SECONDARY:
        customer = intake.get("customer") if isinstance(intake.get("customer"), dict) else {}
        requesting = customer.get("requestingOrg") if isinstance(customer.get("requestingOrg"), dict) else {}
        route = determine_questionnaire(
            requesting.get("country"), (intake.get("geolocation") or {}).get("countryCode"), intake.get("usPersonAnswer")
        )
        if route["templateId"]:
            try:
                jira_schema = await jira_forms.get_questionnaire(route["templateId"])
            except jira_forms.JiraFormError as exc:
                return None, None, _jira_error(exc)

    issues, template = validate_intake(
        intake,
        draft_prefix=draft_document_prefix(_owner(session_data)),
        ticket_prefix=f"{ticket_key}/" if ticket_key else None,
        jira_schema=jira_schema,
        jira_mode=mode == jira_forms.MODE_JIRA,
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
        intake.update({"answers": {}, "questionnaireId": None, "usPersonAnswer": None, "questionnaireSource": None, "questionnaireVersion": None})
        doc = intake.get("secondaryDocument")
        if isinstance(doc, dict):
            intake["secondaryDocument"] = {k: doc[k] for k in CLIENT_DOCUMENT_FIELDS if k in doc}
        intake["schemaVersion"] = 1
    elif template and template.get("source") == jira_forms.SOURCE:
        submitted = intake.get("answers") or {}
        intake["answers"] = jira_engine.visible_answers(template, submitted)
        countries = jira_engine.country_answers(template, submitted)
        if countries:
            intake["countryAnswers"] = countries
        intake["secondaryDocument"] = None
        intake["questionnaireSource"] = jira_forms.SOURCE
        intake["questionnaireVersion"] = template.get("updated")
        # Historical records render from this snapshot, never from the live Jira Form.
        intake["questionnaireSnapshot"] = template
        intake["schemaVersion"] = 2
    else:
        intake["answers"] = engine.visible_answers(template, intake.get("answers") or {})
        intake["secondaryDocument"] = None
        intake["questionnaireSource"] = "json"
        intake["questionnaireVersion"] = None
        intake["schemaVersion"] = 1
    return intake, template, None


def description_for(intake: Dict[str, Any], template: Optional[Dict[str, Any]], with_media: bool = True) -> Dict[str, Any]:
    product_label = ((intake.get("license") or {}).get("productLabel") or "").strip()
    return build_description_adf(intake, template, product_label, with_media=with_media)


async def write_description(
    intake: Dict[str, Any],
    template: Optional[Dict[str, Any]],
    put: Callable[[Dict[str, Any]], Awaitable[bool]],
) -> bool:
    """Write the summary description with `put`. If Jira rejects the embedded PDF file card, the
    description is written again without it (the Atlas Portal link stays)."""
    has_media = bool((intake.get("secondaryDocument") or {}).get("jiraMediaId")) if isinstance(intake.get("secondaryDocument"), dict) else False
    for with_media in ((True, False) if has_media else (False,)):
        if await put(description_for(intake, template, with_media=with_media)):
            return True
        if with_media:
            logger.warning("[intake_service] [write_description] description with the PDF file card was rejected; retrying without it")
    return False


async def _register_ticket_attachment(jira_client: Any, ticket_key: str, file_name: str, object_key: str) -> None:
    """Expose the file in Atlas ticket attachments the same way creation-time S3 uploads are."""
    from urllib.parse import quote

    existing = await jira_client.get_issue_property(ticket_key, "s3_attachments")
    attachments = existing.get("value") if existing.get("success") else []
    if not isinstance(attachments, list):
        attachments = []
    if any(isinstance(a, dict) and a.get("objectKey") == object_key for a in attachments):
        return
    attachments.append({
        "name": file_name,
        "url": f"/api/jira/attachments/s3/download?objectKey={quote(object_key)}",
        "objectKey": object_key,
        "createdAt": datetime.now().isoformat(),
    })
    await jira_client.add_issue_property(ticket_key, "s3_attachments", attachments)


def _file_sha256(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _stored_jira_attachment(
    ticket_key: str,
    object_key: str,
    content_sha256: Optional[str] = None,
) -> Optional[Dict[str, str]]:
    """Jira attachment recorded for this exact file/hash by an earlier version of the intake."""
    try:
        versions = get_intake_store().list_versions(ticket_key)
    except Exception:
        logger.warning(f"[intake_service] [_stored_jira_attachment][{ticket_key}] intake versions unavailable")
        return None
    for version in reversed(versions or []):
        doc = (version.get("intake") or {}).get("secondaryDocument")
        if not isinstance(doc, dict) or not doc.get("jiraAttachmentId"):
            continue
        stored_hash = doc.get("contentSha256")
        if content_sha256 and stored_hash:
            if stored_hash == content_sha256:
                return {k: str(doc[k]) for k in JIRA_DOCUMENT_FIELDS if doc.get(k)}
            continue
        if doc.get("objectKey") == object_key:
            return {k: str(doc[k]) for k in JIRA_DOCUMENT_FIELDS if doc.get(k)}
    return None


async def _recorded_jira_attachment_by_hash(
    jira_client: Any,
    ticket_key: str,
    content_sha256: Optional[str],
) -> Optional[Dict[str, str]]:
    """Find an existing Jira attachment on the issue matching content_sha256 via EvalIntakeStore."""
    if not content_sha256:
        return None
    try:
        store = get_intake_store()
        match = store.get_document_attachment(ticket_key, content_sha256) if hasattr(store, "get_document_attachment") else None
        if not isinstance(match, dict) or not match.get("jiraAttachmentId"):
            return None
        att_id = str(match["jiraAttachmentId"])
        # Confirm attachment still exists on the Jira issue if attachment listing is available.
        try:
            res = await jira_client._make_request("GET", f"/rest/api/3/issue/{ticket_key}", params={"fields": "attachment"})
            if isinstance(res, dict) and isinstance((res.get("fields") or {}).get("attachment"), list):
                ids = {str(a.get("id")) for a in res["fields"]["attachment"] if isinstance(a, dict) and a.get("id")}
                if ids and att_id not in ids:
                    return None
        except Exception:
            pass
        return match
    except Exception:
        return None


def _record_jira_attachment_hash(
    ticket_key: str,
    content_sha256: Optional[str],
    attached: Dict[str, str],
) -> None:
    """Persist contentSha256 -> jiraAttachmentId in EvalIntakeStore so retries never duplicate."""
    if not content_sha256 or not attached.get("jiraAttachmentId"):
        return
    try:
        store = get_intake_store()
        if hasattr(store, "record_document_attachment"):
            store.record_document_attachment(ticket_key, content_sha256, attached)
    except Exception:
        logger.warning(f"[intake_service] [_record_jira_attachment_hash][{ticket_key}] store write failed")


async def _upload_local_document_to_jira(jira_client: Any, ticket_key: str, tmp_path: str, file_name: str) -> Optional[Dict[str, str]]:
    """Upload a downloaded temp PDF as a Jira issue attachment. Returns its attachment and media ids, or None."""
    try:
        result = await jira_client.upload_attachments_streamed(ticket_key, [{
            "filename": file_name,
            "tmp_path": tmp_path,
            "content_type": "application/pdf",
            "size_bytes": os.path.getsize(tmp_path),
        }])
        data = result.get("data") if isinstance(result, dict) and result.get("success") else None
        attachment_id = str((data[0] or {}).get("id") or "") if isinstance(data, list) and data else ""
        if not attachment_id:
            logger.warning(f"[intake_service] [_upload_document_to_jira][{ticket_key}] Jira upload failed: {(result or {}).get('error')}")
            return None
        attached = {"jiraAttachmentId": attachment_id}
        try:
            media_id = await jira_client.get_media_id_from_attachment(attachment_id)
        except Exception as exc:
            logger.warning(f"[intake_service] [_upload_document_to_jira][{ticket_key}] media id unavailable: {exc}")
            media_id = None
        if media_id:
            attached["jiraMediaId"] = str(media_id)
        logger.info(f"[intake_service] [_upload_document_to_jira][{ticket_key}] ✓ attached {file_name} as {attachment_id}")
        return attached
    except Exception as exc:
        logger.warning(f"[intake_service] [_upload_document_to_jira][{ticket_key}] ✗ {exc}")
        return None


async def _existing_jira_attachment(jira_client: Any, ticket_key: str, file_name: str, size: Any) -> Optional[Dict[str, str]]:
    """Jira attachment already on the issue with this file's name and size, if any."""
    try:
        res = await jira_client._make_request("GET", f"/rest/api/3/issue/{ticket_key}", params={"fields": "attachment"})
        attachments = ((res or {}).get("fields") or {}).get("attachment") or [] if isinstance(res, dict) else []
        expected_size = int(size) if str(size or "").isdigit() else None
        match = next(
            (a for a in attachments if isinstance(a, dict) and a.get("filename") == file_name
             and (expected_size is None or int(a.get("size") or -1) == expected_size)),
            None,
        )
        if not match or not match.get("id"):
            return None
        attached = {"jiraAttachmentId": str(match["id"])}
        media_id = await jira_client.get_media_id_from_attachment(str(match["id"]))
        if media_id:
            attached["jiraMediaId"] = str(media_id)
        return attached
    except Exception as exc:
        logger.warning(f"[intake_service] [_existing_jira_attachment][{ticket_key}] lookup failed: {exc}")
        return None


async def _unregister_ticket_attachment(jira_client: Any, ticket_key: str, object_key: str) -> None:
    """Drop the Atlas-only listing of a file that is now a real Jira attachment (the S3 copy stays)."""
    existing = await jira_client.get_issue_property(ticket_key, "s3_attachments")
    attachments = existing.get("value") if existing.get("success") else None
    if not isinstance(attachments, list):
        return
    kept = [a for a in attachments if not (isinstance(a, dict) and a.get("objectKey") == object_key)]
    if len(kept) != len(attachments):
        await jira_client.add_issue_property(ticket_key, "s3_attachments", kept)


async def attach_secondary_document(
    jira_client: Any,
    ticket_key: str,
    intake: Dict[str, Any],
    *,
    delete_source: bool = True,
) -> Optional[str]:
    """Copy the secondary-customer PDF under the ticket and attach it to the Jira issue.

    Preserves doc["objectKey"] until attachment or Atlas registration succeeds, deduplicates by
    SHA-256 content hash (falling back to filename+size only for pre-hash ticket-scoped files),
    and defers deleting the source draft object when delete_source=False until DynamoDB persists.
    """
    doc = intake.get("secondaryDocument")
    if not isinstance(doc, dict) or doc.get("jiraAttachmentId"):
        return None
    source = doc.get("objectKey") or ""
    file_name = doc.get("fileName") or source.rsplit("/", 1)[-1]
    moved = bool(source) and not source.startswith(f"{ticket_key}/")
    target_key = doc.get("destinationObjectKey") if moved else source
    attached = None

    if moved:
        if not target_key:
            target_key = f"{ticket_key}/{uuid.uuid4().hex[:8]}/{file_name}"
        if not s3_client.copy_object(source, target_key):
            raise RuntimeError(f"Failed to copy secondary questionnaire to {ticket_key}")
    else:
        attached = _stored_jira_attachment(ticket_key, source)
        if attached:
            doc.update(attached)
            await _unregister_ticket_attachment(jira_client, ticket_key, target_key)
            return None

    fd, tmp_path = tempfile.mkstemp(suffix=".pdf")
    os.close(fd)
    content_sha256: Optional[str] = None
    downloaded_ok = False
    try:
        downloaded_ok = bool(s3_client.download_to_path(target_key, tmp_path))
        if downloaded_ok:
            content_sha256 = _file_sha256(tmp_path)
            doc["contentSha256"] = content_sha256

        if moved:
            attached = _stored_jira_attachment(ticket_key, source, content_sha256) or await _recorded_jira_attachment_by_hash(
                jira_client, ticket_key, content_sha256
            )
        else:
            attached = await _recorded_jira_attachment_by_hash(jira_client, ticket_key, content_sha256)
            if attached is None:
                # Pre-hash legacy fallback when reusing an already-moved ticket-scoped file.
                attached = await _existing_jira_attachment(jira_client, ticket_key, file_name, doc.get("size"))

        if attached is None and downloaded_ok:
            attached = await _upload_local_document_to_jira(jira_client, ticket_key, tmp_path, file_name)
    finally:
        try:
            os.remove(tmp_path)
        except OSError:
            pass

    if attached:
        _record_jira_attachment_hash(ticket_key, content_sha256, attached)
        if not moved:
            # Tickets from before Jira attachments listed the file in Atlas only; avoid listing it twice.
            await _unregister_ticket_attachment(jira_client, ticket_key, target_key)
        doc.update(attached)
    else:
        await _register_ticket_attachment(jira_client, ticket_key, file_name, target_key)

    doc["objectKey"] = target_key
    doc.pop("destinationObjectKey", None)

    if moved and source:
        if delete_source:
            s3_client.delete_file(source)
        return source
    return None


def _other_form_ids(template: Dict[str, Any]) -> list:
    ids = [(getattr(settings, name, None) or "").strip() for name in jira_forms.FORM_ID_SETTINGS.values()]
    return [i for i in ids if i and i != template.get("formId")]


async def persist_jira_form(issue_key: str, intake: Dict[str, Any], template: Optional[Dict[str, Any]], resubmission: bool = False) -> Optional[Dict[str, Any]]:
    """Save Jira-sourced answers onto the issue's Jira Form. Returns the state to store, or None."""
    if not template or intake.get("questionnaireSource") != jira_forms.SOURCE:
        return None
    return await jira_form_submission.persist_answers(
        issue_key, template, intake.get("answers") or {},
        resubmission=resubmission, superseded_template_ids=_other_form_ids(template),
    )


async def finalize_created_intake(
    jira_client: Any,
    issue_key: str,
    intake: Dict[str, Any],
    session_data: Dict[str, Any],
    jira_form: Optional[Dict[str, Any]] = None,
    source_to_delete: Optional[str] = None,
) -> None:
    """Persist and verify the initial intake after Jira created the ticket before deleting draft S3/DynamoDB data."""
    owner = _owner(session_data)
    if source_to_delete is None:
        try:
            source_to_delete = await attach_secondary_document(jira_client, issue_key, intake, delete_source=False)
        except Exception:
            logger.error(f"[intake_service] [finalize_created_intake][{issue_key}] ✗ document\n{traceback.format_exc()}")
    store = get_intake_store()
    try:
        if jira_form:
            version = store.add_version(issue_key, intake, owner, jira_form=jira_form)
        else:
            version = store.add_version(issue_key, intake, owner)
        if isinstance(version, int) and not store.verify_version(issue_key, version):
            raise RuntimeError(f"Persisted initial intake version {version} could not be verified for {issue_key}")
    except Exception:
        logger.error(f"[intake_service] [finalize_created_intake][{issue_key}] ✗ intake store\n{traceback.format_exc()}")
        return
    if source_to_delete:
        try:
            s3_client.delete_file(source_to_delete)
        except Exception:
            logger.warning(f"[intake_service] [finalize_created_intake][{issue_key}] source document cleanup failed")
    try:
        get_draft_store().delete(owner, "new")
    except Exception:
        logger.warning(f"[intake_service] [finalize_created_intake][{issue_key}] draft cleanup failed")


def has_authoritative_eval_intake(ticket_key: str) -> bool:
    """Return True when the ticket has an APINTAKE-49 record in EvalIntakeStore."""
    return bool(get_intake_store().list_versions(ticket_key))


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
    if not _can_view_intake(session_data, ticket):
        raise HTTPException(status_code=404, detail="Ticket not found")

    versions = get_intake_store().list_versions(ticket_key)
    if not versions:
        return JSONResponse(status_code=404, content={"success": False, "error": "No intake for this ticket"})
    for version in versions:
        if "jiraForm" in version:
            version["jiraForm"] = jira_form_submission.public_state(version["jiraForm"])
    return {"success": True, "versions": versions, "latest": versions[-1]}


def _can_view_intake(session_data: Dict[str, Any], ticket: Dict[str, Any]) -> bool:
    return bool(
        _is_gtc_user(session_data.get("email"))
        or session_data.get("accountType") in INTERNAL_ACCOUNT_TYPES
        or _is_ticket_requestor(session_data, ticket)
    )


async def retry_jira_form(ticket_key: str, session_data: Dict[str, Any]):
    """Re-attempt saving the latest version's answers to the Jira Form after a failure.

    Uses the stored questionnaire snapshot and answers, never client input, and a DynamoDB
    lease so concurrent retries cannot attach or submit twice.
    """
    _project_ticket(ticket_key)
    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")
    ticket = await jira_client.get_ticket_by_key(ticket_key)
    if not ticket or not _can_view_intake(session_data, ticket):
        raise HTTPException(status_code=404, detail="Ticket not found")

    store = get_intake_store()
    versions = store.list_versions(ticket_key)
    latest = versions[-1] if versions else None
    snapshot = (latest or {}).get("intake", {}).get("questionnaireSnapshot")
    if not latest or not isinstance(snapshot, dict):
        return JSONResponse(status_code=404, content={"success": False, "error": "This request has no Jira questionnaire to save."})
    current = latest.get("jiraForm") or {}
    if current.get("status") == jira_form_submission.STATUS_SUBMITTED:
        return {"success": True, "jiraForm": jira_form_submission.public_state(current)}
    if not store.claim_jira_form_retry(ticket_key, latest["version"]):
        return JSONResponse(status_code=409, content={"success": False, "error": "The Jira form is already being saved. Try again in a few minutes."})

    state = await jira_form_submission.persist_answers(
        ticket_key, snapshot, latest["intake"].get("answers") or {},
        resubmission=latest["version"] > 1, superseded_template_ids=_other_form_ids(snapshot),
    )
    state["attempts"] = int(current.get("attempts") or 1) + 1
    store.set_jira_form_state(ticket_key, latest["version"], state)
    if state["status"] != jira_form_submission.STATUS_SUBMITTED:
        return JSONResponse(status_code=502, content={"success": False, "error": state.get("error") or "The Jira form could not be saved.", "jiraForm": jira_form_submission.public_state(state)})
    return {"success": True, "jiraForm": jira_form_submission.public_state(state)}


async def resubmit_ticket_intake(
    ticket_key: str,
    body: ResubmitEvalIntakeRequest,
    session_data: Dict[str, Any],
    http_request: Optional[Request] = None,
):
    """The requestor amends the intake while the ticket is sent back for rework.

    With a submissionId, a repeated resubmit (e.g. after a proxy timeout hid the first answer)
    returns the stored resubmission instead of adding another version and Jira Form submission.
    """
    submission_id = body.submissionId
    owner = (session_data.get("email") or "").strip().lower()
    drafts = get_draft_store()
    if submission_id and owner:
        try:
            existing = drafts.claim_submission(owner, submission_id)
        except Exception as exc:
            logger.error(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] ✗ submission claim submission={submission_id} {exc}")
        else:
            if existing is not None:
                return _existing_resubmission_response(ticket_key, existing, owner, submission_id)
            result = None
            try:
                result = await _resubmit_ticket_intake(ticket_key, body, session_data, http_request)
            finally:
                try:
                    if isinstance(result, dict) and result.get("success"):
                        drafts.complete_submission(owner, submission_id, ticket_key)
                    else:
                        drafts.release_submission(owner, submission_id)
                except Exception as exc:
                    logger.error(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] ✗ submission record submission={submission_id} {exc}")
            return result
    return await _resubmit_ticket_intake(ticket_key, body, session_data, http_request)


def _existing_resubmission_response(ticket_key: str, existing: Dict[str, Any], owner: str, submission_id: str):
    if existing.get("status") != "created" or existing.get("issueKey") != ticket_key:
        logger.info(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] submission={submission_id} still in progress")
        return JSONResponse(
            status_code=409,
            content={
                "success": False,
                "code": "submission_in_progress",
                "error": "Your resubmission is still being saved. Please wait a few minutes, then reopen the request before trying again.",
            },
        )
    logger.info(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] submission={submission_id} already stored; returning it")
    try:
        get_draft_store().delete(owner, ticket_key)
    except Exception:
        logger.warning(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] draft cleanup failed")
    response: Dict[str, Any] = {"success": True, "duplicateSubmission": True}
    try:
        versions = get_intake_store().list_versions(ticket_key)
        if versions and versions[-1].get("jiraForm"):
            response["jiraForm"] = jira_form_submission.public_state(versions[-1]["jiraForm"])
    except Exception:
        logger.warning(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] jira form state lookup failed")
    return response


async def _resubmit_ticket_intake(
    ticket_key: str,
    body: ResubmitEvalIntakeRequest,
    session_data: Dict[str, Any],
    http_request: Optional[Request] = None,
):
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

    intake, template, error = await prepare_intake(body.intake, session_data, ticket_key=ticket_key, http_request=http_request)
    if error:
        return error

    store = get_intake_store()
    lease_owner = store.acquire_resubmit_lease(ticket_key)
    if not lease_owner:
        return JSONResponse(
            status_code=409,
            content={"success": False, "error": "A resubmission is already in progress for this request. Please try again shortly."},
        )

    try:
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

        # Copy and attach the secondary-customer PDF first so the description can reference it,
        # but keep the original draft S3 object until the DynamoDB snapshot is persisted & verified.
        source_to_delete: Optional[str] = None
        try:
            source_to_delete = await attach_secondary_document(jira_client, ticket_key, intake, delete_source=False)
        except Exception:
            logger.error(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] ✗ document\n{traceback.format_exc()}")
            return JSONResponse(status_code=500, content={"success": False, "error": "Failed to save the amended questionnaire"})

        # Best effort: the summary is a convenience for Jira users; the stored intake is authoritative.
        async def _put_description(doc: Dict[str, Any]) -> bool:
            described = await jira_client.update_issue(ticket_key, {"description": doc})
            if not described.get("success"):
                logger.warning(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] description not updated: {described.get('error')}")
            return bool(described.get("success"))

        await write_description(intake, template, _put_description)

        owner = _owner(session_data)
        jira_form = await persist_jira_form(ticket_key, intake, template, resubmission=True)

        if hasattr(store, "renew_resubmit_lease") and not store.renew_resubmit_lease(ticket_key, lease_owner):
            return JSONResponse(
                status_code=409,
                content={"success": False, "error": "Your resubmission lock expired before completion. Please try again."},
            )

        try:
            if jira_form:
                version = store.add_version(ticket_key, intake, owner, jira_form=jira_form, lease_owner=lease_owner)
            else:
                version = store.add_version(ticket_key, intake, owner, lease_owner=lease_owner)
            if isinstance(version, int) and not store.verify_version(ticket_key, version):
                raise RuntimeError(f"Persisted intake version {version} could not be verified for {ticket_key}")
        except ResubmitLeaseLostError:
            return JSONResponse(
                status_code=409,
                content={"success": False, "error": "Your resubmission lock expired before completion. Please try again."},
            )
        except Exception:
            logger.error(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] ✗\n{traceback.format_exc()}")
            return JSONResponse(status_code=500, content={"success": False, "error": "Failed to save the amended questionnaire"})

        if source_to_delete:
            try:
                s3_client.delete_file(source_to_delete)
            except Exception:
                logger.warning(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] source document cleanup failed")
        try:
            get_draft_store().delete(owner, ticket_key)
        except Exception:
            logger.warning(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] draft cleanup failed")
        if jira_form:
            return {"success": True, "jiraForm": jira_form_submission.public_state(jira_form)}
        return {"success": True}
    finally:
        try:
            store.release_resubmit_lease(ticket_key, lease_owner)
        except Exception:
            logger.warning(f"[intake_service] [resubmit_ticket_intake][{ticket_key}] lease release failed")
