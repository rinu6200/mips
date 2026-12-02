"""Comment create/update business logic for Jira tickets."""
import asyncio
import re
import traceback
from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import Cookie, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from config.jira_mapping import is_jira_enabled
from config.settings import settings
from features.jira.helpers.adf_helper import (
    _build_add_comment_adf,
    _build_update_comment_adf,
    _build_attachment_uuid_map,
    _cleanup_comment_temp_paths,
    _cleanup_orphaned_comment_attachments,
    _merge_preuploaded_comment_attachments,
    _parse_update_comment_request,
    _resolve_attachment_filename,
    _spool_comment_upload_files,
    _upload_comment_attachment_map,
)
from features.jira.helpers.helper import (
    _comment_is_internal_from_jira,
    _is_agent_user,
    _is_jira_comment_author,
    _resolve_account_info,
)
from services.activity_logger import ActivityLogger
from utils.jira_client import (
    extract_description_text,
    fetch_mention_user_ids,
    get_jira_client,
)
from utils.logger import logger
from utils.session import get_user_session_data

activity_logger = ActivityLogger()


async def _maybe_update_ttfr_after_agent_comment(
    jira_client,
    ticket_key: str,
    *,
    public: bool,
    session_data: Dict[str, Any],
    comment_result: dict,
) -> None:
    """Set Time To First Response on first public agent comment. Never raises."""
    try:
        if not (
            public
            and await _is_agent_user(jira_client, session_data)
            and settings.JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD
        ):
            return

        issue_result = await jira_client.get_ticket_full_details(ticket_key)
        if not issue_result:
            return

        issue_created = issue_result.get("created")
        existing_ttfr = issue_result.get("timeToFirstResponse")
        comment_created = comment_result.get("data", {}).get("created")

        if existing_ttfr is not None or not issue_created or not comment_created:
            return

        issue_created_dt = datetime.fromisoformat(str(issue_created).replace("Z", "+00:00"))
        comment_created_dt = datetime.fromisoformat(str(comment_created).replace("Z", "+00:00"))
        ttfr_days = max(
            0.0,
            round((comment_created_dt - issue_created_dt).total_seconds() / 86400, 2),
        )

        update_res = await jira_client.update_issue(
            ticket_key,
            {settings.JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD: ttfr_days},
        )
        if update_res and update_res.get("success"):
            logger.info(
                f"[comment_service] [_maybe_update_ttfr_after_agent_comment][{ticket_key}] "
                f"{ticket_key}: {ttfr_days} days "
                f"(created={issue_created}, first_agent_public_comment={comment_created})"
            )
        else:
            logger.error(
                f"[comment_service] [_maybe_update_ttfr_after_agent_comment][{ticket_key}] "
                f"Failed to update TTFR field on {ticket_key}: "
                f"{update_res.get('error') if update_res else 'Unknown error'}"
            )
    except Exception as ttfr_err:
        logger.error(
            f"[comment_service] [_maybe_update_ttfr_after_agent_comment][{ticket_key}] "
            f"Error calculating/updating TTFR for {ticket_key}: {str(ttfr_err)}"
        )


async def _maybe_auto_move_on_customer_comment(
    jira_client,
    ticket_key: str,
    *,
    session_data: Dict[str, Any],
    user_email: Optional[str],
) -> None:
    """
    Auto-move ticket when a customer comments:
    - Waiting for Customer / Waiting for Customer Ack -> In Progress
    - Closed -> Reopened
    Never raises.
    """
    try:
        ticket_details = await jira_client.get_ticket_by_key(ticket_key)
        current_status = (ticket_details or {}).get("status", "").strip().lower()

        target_status_name = None
        if current_status in ("waiting for customer", "waiting for customer ack"):
            target_status_name = "in progress"
        elif current_status == "closed":
            target_status_name = "reopened"

        if not target_status_name:
            return

        account_type, _ = await _resolve_account_info(session_data, jira_client, user_email)
        if account_type != "customer":
            return

        transitions_res = await jira_client.get_ticket_transitions(ticket_key)
        transitions = transitions_res.get("transitions", []) if transitions_res.get("success") else []
        target_transition = next(
            (
                t for t in transitions
                if (t.get("to") or {}).get("name", "").strip().lower() == target_status_name
            ),
            None,
        )

        if not target_transition:
            logger.warning(
                f"[comment_service] [_maybe_auto_move_on_customer_comment][{ticket_key}] "
                f"No transition to '{target_status_name}' available for {ticket_key} from '{current_status}'"
            )
            return

        to_status = target_transition["to"]["name"]
        logger.info(
            f"[comment_service] [_maybe_auto_move_on_customer_comment][{ticket_key}] "
            f"Auto-moving {ticket_key} to '{to_status}' after customer comment"
        )
        await jira_client.transition_issue(ticket_key, target_transition["id"])
        await activity_logger.log(
            ticket_id=ticket_key,
            session_data=session_data,
            action="TRANSITION_ISSUE",
            metadata=[{
                "field": "status",
                "from": ticket_details.get("status", ""),
                "to": to_status,
                "transition_id": target_transition["id"],
                "summary": f"Status changed from '{ticket_details.get('status', '')}' to '{to_status}'",
            }],
        )
    except Exception as auto_move_err:
        logger.error(
            f"[comment_service] [_maybe_auto_move_on_customer_comment][{ticket_key}] "
            f"Error auto-moving {ticket_key} status after comment: {str(auto_move_err)}"
        )


def _build_edit_comment_activity(
    *,
    comment_id: str,
    display_name: Optional[str],
    adf_body: dict,
    existing_body: dict,
    comment_text: Optional[str],
    files_meta: List[dict],
    deleted_cleaned: List[str],
    ticket_attachment_map: Dict[str, str],
) -> dict:
    """Build activity-log metadata for a comment edit (same summary rules as before)."""
    plain_comment = extract_description_text(adf_body)
    old_plain_comment = extract_description_text(existing_body)
    mention_user_ids = fetch_mention_user_ids(comment_text)

    old_s3_files = dict(re.findall(r'\[\[S3_ATTACHMENT\|(.*?)\|(.*?)\]\]', old_plain_comment))
    new_s3_files = dict(re.findall(r'\[\[S3_ATTACHMENT\|(.*?)\|(.*?)\]\]', plain_comment))
    deleted_s3_filenames = [name for name in old_s3_files if name not in new_s3_files]
    added_s3_filenames = [name for name in new_s3_files if name not in old_s3_files]

    clean_old_text = re.sub(r'\[\[S3_ATTACHMENT\|.*?\|.*?\]\]', '', old_plain_comment).strip()
    clean_new_text = re.sub(r'\[\[S3_ATTACHMENT\|.*?\|.*?\]\]', '', plain_comment).strip()

    deleted_filenames = [
        _resolve_attachment_filename(att_id, ticket_attachment_map, existing_body)
        for att_id in deleted_cleaned
    ] if deleted_cleaned else []
    if deleted_s3_filenames:
        deleted_filenames.extend(deleted_s3_filenames)

    added_filenames = [
        f.get("filename") for f in files_meta if f.get("filename")
    ] if files_meta else []
    if added_s3_filenames:
        added_filenames.extend(added_s3_filenames)

    deleted_text = f"Deleted file(s): {', '.join(deleted_filenames)}" if deleted_filenames else ""
    added_text = f"Added file(s): {', '.join(added_filenames)}" if added_filenames else ""

    text_changed = (clean_old_text != clean_new_text)

    summary_parts = []
    if text_changed:
        summary_parts.append(f"Comment changed from '{clean_old_text}' to '{clean_new_text}'")
    elif clean_new_text:
        summary_parts.append(clean_new_text)
    else:
        summary_parts.append("Comment updated")

    if added_text:
        summary_parts.append(added_text)
    if deleted_text:
        summary_parts.append(deleted_text)

    edit_summary = ""
    for part in summary_parts:
        part = part.strip()
        if not part:
            continue
        if not edit_summary:
            edit_summary = part
        elif edit_summary.endswith(":") or edit_summary.endswith("."):
            edit_summary = f"{edit_summary} {part}"
        else:
            edit_summary = f"{edit_summary}. {part}"

    comment_metadata = {
        "field": "comment",
        "is_edit": True,
        "comment_id": comment_id,
        "from": display_name,
        "comment": adf_body,
        "public": False,
        "summary": edit_summary,
        "mentions": mention_user_ids,
    }
    if deleted_cleaned or deleted_s3_filenames:
        if deleted_cleaned:
            comment_metadata["deleted_attachments"] = deleted_cleaned
        comment_metadata["deleted_attachment_names"] = deleted_filenames
    return comment_metadata


async def add_ticket_comment(
    ticket_key: str,
    comment: Optional[str] = Form(None),
    public: bool = Form(True),
    attachment_ids: Optional[str] = Form(None),
    files: List[UploadFile] = File(default=[]),
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    """
    Add a comment to an existing JIRA ticket. If files are provided, they are uploaded as attachments and linked in the comment.
    Also supports `attachment_ids` (JSON string or list of IDs) pre-uploaded to avoid sending large multipart bodies.
    """
    temp_paths: list[str] = []

    try:
        session_data = get_user_session_data(user_session, authorization)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        displayName = session_data.get("displayName")
        user_email = session_data.get("email")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"}
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        files_meta, temp_paths = await _spool_comment_upload_files(files)
        logger.info(
            f"[comment_service] [add_ticket_comment][{ticket_key}] "
            f"files received: {[u.filename for u in files if u.filename]}"
        )
        logger.info(f"[comment_service] [add_ticket_comment][{ticket_key}] files_meta: {files_meta}")

        try:
            uploaded_map = await _upload_comment_attachment_map(jira_client, ticket_key, files_meta)
        except HTTPException as upload_err:
            return JSONResponse(
                status_code=upload_err.status_code,
                content={"success": False, "error": str(upload_err.detail)},
            )

        activity_file_name = (
            ", ".join([f.get("filename", "file") for f in files_meta]) if files_meta else None
        )
        attachment_map, this_comment_map = await _merge_preuploaded_comment_attachments(
            jira_client, ticket_key, uploaded_map, attachment_ids
        )

        adf_body = await _build_add_comment_adf(
            comment,
            has_file_uploads=bool(files),
            jira_client=jira_client,
            attachment_map=attachment_map,
            this_comment_attachment_map=this_comment_map,
            user_name=session_data.get("displayName", "User"),
            user_email=user_email,
            ticket_key=ticket_key,
        )

        result = await jira_client.add_platform_comment(
            issue_key=ticket_key,
            body_adf=adf_body,
            public=public
        )

        if not result.get("success"):
            raw_error = result.get("error")
            status_code = result.get("status_code", 500)
            logger.error(
                f"[comment_service] [add_ticket_comment][{ticket_key}] "
                f"Jira add comment failed: status_code={status_code}, error={raw_error}"
            )
            is_client_error = (status_code == 400) or (raw_error and "INVALID_INPUT" in str(raw_error))
            error_msg = (
                "Your comment could not be submitted. Please verify that your comment contains "
                "valid content, formatting, and does not include unsupported characters or formatting."
            )
            return JSONResponse(
                status_code=400 if is_client_error else 500,
                content={"success": False, "error": error_msg}
            )

        await _maybe_update_ttfr_after_agent_comment(
            jira_client,
            ticket_key,
            public=public,
            session_data=session_data,
            comment_result=result,
        )
        await _maybe_auto_move_on_customer_comment(
            jira_client,
            ticket_key,
            session_data=session_data,
            user_email=user_email,
        )

        plain_comment = extract_description_text(adf_body)
        activity_summary = (
            f"{plain_comment} with file {activity_file_name}" if activity_file_name else plain_comment
        )
        mention_user_ids = fetch_mention_user_ids(comment)

        await activity_logger.log(
            ticket_id=ticket_key,
            session_data=session_data,
            action="COMMENT_TICKET",
            metadata=[{
                "field": "comment",
                "from": displayName,
                "comment": adf_body,
                "public": public,
                "summary": activity_summary,
                "mentions": mention_user_ids,
            }],
        )
        return {
            "success": True,
            "message": "Comment added successfully",
            "data": result.get("data")
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[comment_service] [add_ticket_comment][{ticket_key}] Error in add_ticket_comment: {str(e)}")
        logger.error(f"[comment_service] [add_ticket_comment][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})
    finally:
        _cleanup_comment_temp_paths(temp_paths, ticket_key=ticket_key, function_name="add_ticket_comment")


async def update_ticket_comment(
    ticket_key: str,
    comment_id: str,
    request: Request,
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    """
    Update an existing internal comment. Only the original author (agent) may edit.
    Accepts JSON `{ "comment": "..." }` or multipart `comment` + optional `files`.
    """
    temp_paths: List[str] = []
    try:
        comment_text, upload_files, kept_attachment_ids, deleted_attachment_ids = await _parse_update_comment_request(request)
        if not comment_text and not upload_files and not kept_attachment_ids and not deleted_attachment_ids:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "comment is required"},
            )

        session_data = get_user_session_data(user_session, authorization)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")

        display_name = session_data.get("displayName")
        user_email = session_data.get("email")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"},
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type, _ = await _resolve_account_info(session_data, jira_client, user_email)
        if account_type == "customer":
            return JSONResponse(
                status_code=403,
                content={"success": False, "error": "Only agents can edit internal comments"},
            )

        existing = await jira_client.get_issue_comment(ticket_key, comment_id)
        if not existing.get("success"):
            return JSONResponse(
                status_code=existing.get("status_code", 404),
                content={"success": False, "error": existing.get("error", "Comment not found")},
            )

        comment_data = existing.get("data") or {}
        if not _comment_is_internal_from_jira(comment_data):
            return JSONResponse(
                status_code=403,
                content={"success": False, "error": "Only internal comments can be edited"},
            )

        if not await _is_jira_comment_author(comment_data, session_data, jira_client):
            return JSONResponse(
                status_code=403,
                content={"success": False, "error": "You can only edit your own comments"},
            )

        files_meta, temp_paths = await _spool_comment_upload_files(upload_files)
        new_attachment_map = await _upload_comment_attachment_map(jira_client, ticket_key, files_meta)
        ticket_attachment_map = await _build_attachment_uuid_map(jira_client, ticket_key)
        attachment_map = {**ticket_attachment_map, **new_attachment_map}

        adf_body, original_author = await _build_update_comment_adf(
            comment_text,
            upload_files=upload_files,
            jira_client=jira_client,
            ticket_key=ticket_key,
            comment_data=comment_data,
            attachment_map=attachment_map,
            new_attachment_map=new_attachment_map,
            ticket_attachment_map=ticket_attachment_map,
            kept_attachment_ids=kept_attachment_ids,
            display_name=display_name,
        )
        existing_body = comment_data.get("body") or {}

        result = await jira_client.update_platform_comment(
            issue_key=ticket_key,
            comment_id=comment_id,
            body_adf=adf_body,
            public=False,
        )

        if not result.get("success") and "ATTACHMENT_VALIDATION_ERROR" in str(result.get("error") or ""):
            logger.info(
                f"[comment_service] [update_ticket_comment][{ticket_key}] "
                f"Retrying update_platform_comment for {ticket_key} comment {comment_id} after ATTACHMENT_VALIDATION_ERROR..."
            )
            await asyncio.sleep(1.5)
            result = await jira_client.update_platform_comment(
                issue_key=ticket_key,
                comment_id=comment_id,
                body_adf=adf_body,
                public=False,
            )

        if not result.get("success"):
            error = str(result.get("error") or "")
            if "CONTENT_LIMIT_EXCEEDED" in error:
                return JSONResponse(
                    status_code=413,
                    content={
                        "success": False,
                        "error": (
                            "Comment is too large for Jira. Upload images as file attachments "
                            "instead of embedding image data in the comment body."
                        ),
                    },
                )
            status_code = result.get("status_code", 500)
            logger.error(
                f"[comment_service] [update_ticket_comment][{ticket_key}] "
                f"Jira update comment failed: status_code={status_code}, error={error}"
            )
            is_client_error = (status_code == 400) or ("INVALID_INPUT" in error)
            error_msg = (
                "Your comment could not be submitted. Please verify that your comment contains "
                "valid content, formatting, and does not include unsupported characters or formatting."
            )
            return JSONResponse(
                status_code=400 if is_client_error else 500,
                content={"success": False, "error": error_msg},
            )

        deleted_cleaned: List[str] = []
        try:
            deleted_cleaned = await _cleanup_orphaned_comment_attachments(
                jira_client, ticket_key, comment_id, deleted_attachment_ids, ticket_attachment_map,
            )
        except Exception as cleanup_err:
            logger.warning(
                f"[comment_service] [update_ticket_comment][{ticket_key}] "
                f"Attachment cleanup after edit failed: {cleanup_err}"
            )

        comment_metadata = _build_edit_comment_activity(
            comment_id=comment_id,
            display_name=display_name,
            adf_body=adf_body,
            existing_body=existing_body,
            comment_text=comment_text,
            files_meta=files_meta,
            deleted_cleaned=deleted_cleaned,
            ticket_attachment_map=ticket_attachment_map,
        )

        await activity_logger.log(
            ticket_id=ticket_key,
            session_data=session_data,
            action="COMMENT_TICKET",
            metadata=[comment_metadata],
        )

        return {
            "success": True,
            "message": "Comment updated successfully",
            "data": {
                **(result.get("data") or {}),
                "edited": True,
                "author": original_author,
            },
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[comment_service] [update_ticket_comment][{ticket_key}] Error in update_ticket_comment: {str(e)}")
        logger.error(f"[comment_service] [update_ticket_comment][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})
    finally:
        _cleanup_comment_temp_paths(temp_paths, ticket_key=ticket_key, function_name="update_ticket_comment")
