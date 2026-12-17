"""ADF and comment/description media helpers for Jira rich text."""
import asyncio
import json
import os
import tempfile
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, Request, UploadFile

from config.constants import (
    BLOCKED_EXTENSIONS,
    COMMENT_FILE_CHUNK_SIZE,
    JIRA_ADF_MAX_CHARS,
    MAX_COMMENT_FILE_SIZE_BYTES,
)
from utils.jira_client import build_starling_comment_author_paragraph, ensure_starling_comment_author_header, extract_starling_comment_author
from utils.logger import logger

def _normalize_adf_document(adf_body: dict) -> dict:
    """Normalize editor ADF variants to a Jira-compatible doc structure."""
    if not isinstance(adf_body, dict):
        return {"type": "doc", "version": 1, "content": []}
    if adf_body.get("type") != "doc":
        return adf_body
    if "version" not in adf_body:
        adf_body["version"] = 1
    if not isinstance(adf_body.get("content"), list):
        adf_body["content"] = []
    return adf_body

def _try_parse_adf_from_string(comment: str) -> Optional[dict]:
    """Parse ADF JSON tolerating minor editor serialization differences."""
    if not comment or not isinstance(comment, str):
        return None
    stripped = comment.strip()
    if not stripped:
        return None
    try:
        parsed = json.loads(stripped)
        if isinstance(parsed, dict) and parsed.get("type") == "doc":
            return _normalize_adf_document(parsed)
        if isinstance(parsed, str):
            inner = json.loads(parsed.strip())
            if isinstance(inner, dict) and inner.get("type") == "doc":
                return _normalize_adf_document(inner)
    except Exception:
        return None
    return None

def _empty_adf_document() -> dict:
    return {"type": "doc", "version": 1, "content": []}

def _parse_comment_to_adf_with_meta(
    comment: str,
    *,
    has_file_uploads: bool = False,
) -> tuple[dict, bool]:
    """Parse ADF JSON or plain text. Returns (adf_body, was_parsed_as_adf)."""
    if comment:
        parsed = _try_parse_adf_from_string(comment)
        if parsed is not None:
            cleaned = _strip_embedded_preview_media(parsed)
            return cleaned, True

        # Editor may embed a base64 preview in a huge non-JSON/HTML payload while
        # the real image is uploaded separately via multipart `files`.
        if has_file_uploads and len(comment) > JIRA_ADF_MAX_CHARS:
            logger.warning(
                "[adf_helper] [_parse_comment_to_adf_with_meta] Oversized non-JSON comment with file uploads; "
                "using minimal ADF body and uploaded files"
            )
            return _empty_adf_document(), False

        if len(comment) > JIRA_ADF_MAX_CHARS:
            raise HTTPException(
                status_code=413,
                detail=(
                    "Comment content is too large. Send ADF JSON with image file uploads "
                    "instead of embedding image data in the comment field."
                ),
            )
    return {
        "type": "doc",
        "version": 1,
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": comment or ""}],
            }
        ],
    }, False

def _parse_comment_to_adf(comment: str) -> dict:
    """Parse ADF JSON or plain text into an ADF document body."""
    adf_body, is_adf = _parse_comment_to_adf_with_meta(comment)
    if is_adf:
        try:
            adf_body = _strip_embedded_preview_media(adf_body)
        except ValueError as e:
            logger.warning(f"[adf_helper] [_parse_comment_to_adf] ADF parsing validation failed: {str(e)}")
            raise HTTPException(status_code=400, detail=str(e))
    return adf_body

async def _prepare_description_adf_for_jira(
    adf_body: dict,
    jira_client,
    attachment_map: Optional[Dict[str, str]] = None,
) -> dict:
    """Shared ADF preparation for descriptions (same rich text editor as comments)."""
    if not isinstance(adf_body, dict) or adf_body.get("type") != "doc":
        return adf_body
    prepared = _normalize_adf_document(adf_body)
    prepared = await _prepare_comment_adf_for_jira(prepared, jira_client, attachment_map, is_create=True)
    try:
        prepared = _strip_embedded_preview_media(prepared, is_create=True)
    except ValueError as e:
        logger.warning(f"[adf_helper] [_prepare_description_adf_for_jira] Description ADF validation failed: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    return prepared

async def _resolve_description_adf_field(
    desc: Any,
    jira_client,
    attachment_map: Optional[Dict[str, str]] = None,
) -> Any:
    if isinstance(desc, dict) and desc.get("type") == "doc":
        resolved = await _prepare_description_adf_for_jira(desc, jira_client, attachment_map)
        _validate_adf_size_for_jira(resolved)
        return resolved
    return desc

def _is_uuid_string(val: Any) -> bool:
    """Check if a string has the 36-character hyphenated UUID format (8-4-4-4-12)."""
    if not isinstance(val, str) or len(val) != 36:
        return False
    parts = val.split("-")
    return len(parts) == 5 and [len(p) for p in parts] == [8, 4, 4, 4, 12]

async def _prepare_comment_adf_for_jira(
    adf_body: dict,
    jira_client,
    attachment_map: Optional[Dict[str, str]] = None,
    is_create: bool = False,
) -> dict:
    """
    Resolve inline media placeholders to Jira UUIDs and drop unresolved nodes.
    Shared by add-comment and edit-comment flows (STARLINGEX-204).
    """
    if not adf_body:
        return adf_body

    attachment_map = attachment_map or {}

    def strip_query_from_media_ids(node):
        if isinstance(node, dict):
            if node.get("type") == "media" and "attrs" in node:
                mid = node["attrs"].get("id", "")
                if mid and "?" in str(mid):
                    node["attrs"]["id"] = str(mid).split("?")[0]
            for val in node.values():
                strip_query_from_media_ids(val)
        elif isinstance(node, list):
            for item in node:
                strip_query_from_media_ids(item)

    strip_query_from_media_ids(adf_body)

    async def resolve_comment_media_uuids(node):
        if not isinstance(node, dict):
            return
        if node.get("type") == "media" and "attrs" in node:
            attrs = node["attrs"]
            placeholder_id = attrs.get("id")
            if placeholder_id:
                uuid = attachment_map.get(placeholder_id) or attachment_map.get(str(placeholder_id).lower())
                if not uuid:
                    alt_val = attrs.get("alt")
                    if alt_val:
                        uuid = attachment_map.get(alt_val) or attachment_map.get(alt_val.lower())
                if not uuid:
                    clean_id = str(placeholder_id).split("?")[0].split("/")[-1]
                    uuid = attachment_map.get(clean_id) or attachment_map.get(clean_id.lower())
                if not uuid and str(placeholder_id).isdigit():
                    try:
                        uuid = await jira_client.get_media_id_from_attachment(placeholder_id)
                        logger.info(f"[adf_helper] [resolve_comment_media_uuids] Resolved numeric attachment ID {placeholder_id} → {uuid}")
                    except Exception as resolve_err:
                        logger.warning(f"[adf_helper] [resolve_comment_media_uuids] Could not resolve numeric attachment ID {placeholder_id}: {resolve_err}")
                logger.info(f"[adf_helper] [resolve_comment_media_uuids] Resolving placeholder {placeholder_id} (alt: {attrs.get('alt')}) -> matched: {uuid}")
                if uuid:
                    attrs["id"] = uuid

        if "content" in node and isinstance(node["content"], list):
            for child in node["content"]:
                await resolve_comment_media_uuids(child)

    await resolve_comment_media_uuids(adf_body)

    def clean_unresolved_media(node):
        if not isinstance(node, dict):
            return node

        # Sanitize marks on this node (e.g. invalid textColor value)
        if "marks" in node and isinstance(node["marks"], list):
            cleaned_marks = []
            for mark in node["marks"]:
                if not isinstance(mark, dict):
                    continue
                if mark.get("type") == "textColor":
                    attrs = mark.get("attrs")
                    if isinstance(attrs, dict):
                        color = attrs.get("color")
                        if isinstance(color, str):
                            color_lower = color.lower().strip()
                            if color_lower == "black":
                                attrs["color"] = "#000000"
                                cleaned_marks.append(mark)
                            elif color_lower.startswith("#") and len(color_lower) in (4, 7):
                                cleaned_marks.append(mark)
                            else:
                                logger.warning(f"[adf_helper] [clean_unresolved_media] Dropping invalid textColor mark color: {color}")
                        else:
                            logger.warning("[adf_helper] [clean_unresolved_media] Dropping textColor mark without string color")
                    else:
                        logger.warning("[adf_helper] [clean_unresolved_media] Dropping textColor mark without attrs")
                else:
                    cleaned_marks.append(mark)
            if cleaned_marks:
                node["marks"] = cleaned_marks
            else:
                node.pop("marks", None)

        if "content" in node and isinstance(node["content"], list):
            cleaned_content = []
            for child in node["content"]:
                if not isinstance(child, dict):
                    continue

                if child.get("type") == "mediaSingle":
                    media_child = next(
                        (c for c in child.get("content", []) if isinstance(c, dict) and c.get("type") == "media"),
                        None,
                    )
                    if not media_child:
                        logger.warning("[adf_helper] [clean_unresolved_media] Dropping empty mediaSingle node")
                        continue
                    media_id = media_child.get("attrs", {}).get("id", "")
                    if not media_id or not _is_uuid_string(str(media_id)):
                        if is_create:
                            pass
                        else:
                            logger.warning(f"[adf_helper] [clean_unresolved_media] Dropping unresolved mediaSingle with id '{media_id}' to prevent Jira 400 error")
                            continue

                if child.get("type") == "mediaGroup":
                    kept_media = []
                    for c in child.get("content", []):
                        if isinstance(c, dict) and c.get("type") == "media":
                            media_id = c.get("attrs", {}).get("id", "")
                            if not media_id or not _is_uuid_string(str(media_id)):
                                if is_create:
                                    kept_media.append(c)
                                else:
                                    logger.warning(f"[adf_helper] [clean_unresolved_media] Dropping unresolved mediaGroup item with id '{media_id}'")
                            else:
                                kept_media.append(c)
                    if not kept_media:
                        continue
                    child["content"] = kept_media

                if child.get("type") == "media":
                    media_id = child.get("attrs", {}).get("id", "")
                    if not media_id or not _is_uuid_string(str(media_id)):
                        if is_create:
                            pass
                        else:
                            logger.warning(f"[adf_helper] [clean_unresolved_media] Dropping unresolved loose media with id '{media_id}'")
                            continue

                if child.get("type") == "text" and not child.get("text"):
                    logger.warning("[adf_helper] [clean_unresolved_media] Dropping empty text node")
                    continue

                cleaned_child = clean_unresolved_media(child)
                cleaned_content.append(cleaned_child)
            node["content"] = cleaned_content
            if not cleaned_content and node.get("type") in ("paragraph", "heading", "listItem"):
                node.pop("content", None)
        return node

    try:
        adf_body = clean_unresolved_media(adf_body)
    except ValueError as e:
        logger.warning(f"[adf_helper] [_prepare_comment_adf_for_jira] Validation failed: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    return adf_body

def _adf_serialized_length(adf_body: dict) -> int:
    try:
        return len(json.dumps(adf_body, separators=(",", ":")))
    except Exception:
        return len(str(adf_body))

def _paragraph_is_author_header(block: dict) -> bool:
    if not isinstance(block, dict) or block.get("type") != "paragraph":
        return False
    para_content = block.get("content") or []
    if not para_content:
        return False
    text_node = para_content[0]
    if not isinstance(text_node, dict) or text_node.get("type") != "text":
        return False
    return str(text_node.get("text") or "").strip().endswith(" commented:")

def _dedupe_starling_author_headers(adf_body: dict) -> dict:
    """Keep a single '{Name} commented:' header at the top of the document."""
    if not isinstance(adf_body, dict):
        return adf_body
    content = adf_body.get("content") or []
    if not content:
        return adf_body

    seen_header = False
    deduped = []
    for block in content:
        if _paragraph_is_author_header(block):
            if seen_header:
                continue
            seen_header = True
        deduped.append(block)
    adf_body["content"] = deduped
    return adf_body

def _strip_embedded_preview_media(adf_body: dict, is_create: bool = False) -> dict:
    """
    Remove editor-embedded preview images (base64/external/blob URLs) from ADF.
    Real images must be uploaded via multipart files and referenced by attachment id/UUID.

    :param adf_body: The raw ADF dictionary to clean.
    :param is_create: Set to True during ticket creation or description updates to allow
                     temporary filename-only placeholders (e.g. "image002.png"). These
                     placeholders are resolved asynchronously by the frontend background
                     uploader after the ticket/description is saved. Set to False for
                     comments, which resolve attachment inline UUIDs synchronously.
    """
    if not isinstance(adf_body, dict):
        return adf_body

    def should_drop_media(attrs: dict) -> bool:
        if not isinstance(attrs, dict):
            return False
        media_type = str(attrs.get("type") or "").lower()
        media_id = str(attrs.get("id") or "")
        url = str(attrs.get("url") or "")
        if media_type == "external":
            return True
        if url.startswith(("data:", "blob:")):
            return True
        if media_id and "-" not in media_id and not media_id.isdigit():
            if is_create:
                # For ticket descriptions, the frontend sends temporary filename placeholders 
                # (like "image002.png") which are resolved in a background job after creation/update.
                pass
            else:
                return True
        return False

    def clean_nodes(nodes: list) -> list:
        cleaned = []
        for child in nodes:
            if not isinstance(child, dict):
                cleaned.append(child)
                continue

            if child.get("type") == "mediaSingle":
                media_child = next(
                    (c for c in child.get("content", []) if isinstance(c, dict) and c.get("type") == "media"),
                    None,
                )
                if media_child and should_drop_media(media_child.get("attrs", {})):
                    continue

            if child.get("type") == "media":
                if should_drop_media(child.get("attrs", {})):
                    continue

            if child.get("type") == "paragraph":
                para_content = []
                for text_node in child.get("content") or []:
                    if not isinstance(text_node, dict) or text_node.get("type") != "text":
                        para_content.append(text_node)
                        continue
                    text = text_node.get("text") or ""
                    if text.startswith("data:") or text.startswith("blob:"):
                        continue
                    if len(text) > 5000 and "base64" in text.lower():
                        continue
                    para_content.append(text_node)
                child = {**child, "content": para_content}

            if "content" in child and isinstance(child["content"], list):
                child = {**child, "content": clean_nodes(child["content"])}

            cleaned.append(child)
        return cleaned

    if "content" in adf_body and isinstance(adf_body["content"], list):
        adf_body["content"] = clean_nodes(adf_body["content"])
    return adf_body

def _validate_adf_size_for_jira(adf_body: dict, *, allow_file_uploads: bool = False) -> None:
    adf_size = _adf_serialized_length(adf_body)
    if adf_size <= JIRA_ADF_MAX_CHARS:
        return

    if allow_file_uploads:
        # Strip mutates in place and returns the same dict — copy before clear/update.
        stripped = _strip_embedded_preview_media(adf_body)
        stripped_copy = json.loads(json.dumps(stripped))
        if _adf_serialized_length(stripped_copy) <= JIRA_ADF_MAX_CHARS:
            adf_body.clear()
            adf_body.update(stripped_copy)
            return
        logger.warning(
            "[adf_helper] [_validate_adf_size_for_jira] ADF still oversized after stripping previews; "
            "resetting body and relying on uploaded files"
        )
        adf_body.clear()
        adf_body.update(_empty_adf_document())
        return

    raise HTTPException(
        status_code=413,
        detail=(
            f"Comment is too large for Jira ({adf_size} characters; limit is {JIRA_ADF_MAX_CHARS}). "
            "Upload images as file attachments instead of embedding them in the comment body."
        ),
    )

def _collect_media_attrs_by_id(adf_body: dict) -> Dict[str, dict]:
    """Index media attrs from ADF by media id (UUID or numeric attachment id)."""
    attrs_by_id: Dict[str, dict] = {}

    def walk(node):
        if isinstance(node, dict):
            if node.get("type") == "media" and isinstance(node.get("attrs"), dict):
                media_id = str(node["attrs"].get("id") or "").lower()
                if media_id:
                    attrs_by_id[media_id] = dict(node["attrs"])
            for val in node.values():
                walk(val)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    if isinstance(adf_body, dict):
        walk(adf_body)
    return attrs_by_id

async def _build_attachment_uuid_map(jira_client, ticket_key: str, required_ids: Optional[set] = None) -> Dict[str, str]:
    """Map attachment numeric IDs and UUIDs to Jira media UUIDs for a ticket in parallel."""
    attachment_map: Dict[str, str] = {}
    issue_info = await jira_client._make_request(
        "GET",
        f"/rest/api/3/issue/{ticket_key}",
        params={"fields": "attachment"},
        force_basic=True,
    )
    attachments = (issue_info.get("fields") or {}).get("attachment") or []
    
    target_attachments = []
    for att in attachments:
        att_id = str(att.get("id"))
        filename = att.get("filename")
        if required_ids:
            if att_id in required_ids or (filename and filename.lower() in required_ids):
                target_attachments.append(att)
            elif att.get("mediaId"):
                uuid = str(att.get("mediaId")).lower()
                attachment_map[att_id] = uuid
                attachment_map[att_id.lower()] = uuid
                attachment_map[uuid] = uuid
                if filename:
                    attachment_map[filename] = uuid
                    attachment_map[filename.lower()] = uuid
        else:
            target_attachments.append(att)

    async def _resolve_att_media(att):
        att_id = str(att.get("id"))
        uuid = att.get("mediaId")
        if not uuid:
            try:
                uuid = await jira_client.get_media_id_from_attachment(att_id)
            except Exception as e:
                logger.warning(f"[adf_helper] [_resolve_att_media] Failed to resolve media ID for {att_id}: {e}")
        return att, uuid

    if target_attachments:
        results = await asyncio.gather(*[_resolve_att_media(att) for att in target_attachments], return_exceptions=True)
        for res in results:
            if isinstance(res, tuple) and res[1]:
                att, uuid = res
                att_id = str(att.get("id"))
                uuid = str(uuid).lower()
                attachment_map[att_id] = uuid
                attachment_map[att_id.lower()] = uuid
                attachment_map[uuid] = uuid
                filename = att.get("filename")
                if filename:
                    attachment_map[filename] = uuid
                    attachment_map[filename.lower()] = uuid
    return attachment_map

async def _cleanup_orphaned_comment_attachments(
    jira_client,
    ticket_key: str,
    comment_id: str,
    deleted_attachment_ids: List[str],
    ticket_attachment_map: Dict[str, str],
) -> List[str]:
    """
    Safely delete attachments that were explicitly removed during a comment edit,
    provided they are not referenced anywhere else on the ticket (in the description
    or in any other comment).
    Returns list of successfully deleted attachment IDs.
    """
    if not deleted_attachment_ids:
        return []

    # Clean up and normalize deleted_attachment_ids
    target_ids = set()
    for att_id in deleted_attachment_ids:
        att_str = str(att_id).strip()
        # Skip S3 pseudo-IDs or empty strings
        if att_str and not att_str.startswith("s3-") and att_str.isdigit():
            target_ids.add(att_str)

    if not target_ids:
        return []

    # Safety check: fetch issue description and all comments to ensure we do not
    # delete attachments that are still referenced elsewhere on the ticket.
    try:
        issue_data = await jira_client._make_request(
            "GET",
            f"/rest/api/3/issue/{ticket_key}",
            params={"fields": "description,comment"},
            force_basic=True,
        )
    except Exception as e:
        logger.error(f"[adf_helper] [_cleanup_orphaned_comment_attachments][{ticket_key}] Failed to fetch ticket {ticket_key} for orphan check: {e}")
        return []

    fields = (issue_data.get("fields") if isinstance(issue_data, dict) else {}) or {}

    # Map UUIDs to numeric IDs using ticket_attachment_map
    uuid_to_numeric = {v: k for k, v in ticket_attachment_map.items() if k.isdigit()}

    def extract_referenced_numeric_ids(adf_node: Any) -> set:
        raw_ids = set(_collect_media_attrs_by_id(adf_node).keys())
        numeric_ids = set()
        for mid in raw_ids:
            if mid.isdigit():
                numeric_ids.add(mid)
            else:
                mapped = uuid_to_numeric.get(str(mid).lower())
                if mapped:
                    numeric_ids.add(mapped)
        return numeric_ids

    # 1. Check description
    referenced_in_ticket = extract_referenced_numeric_ids(fields.get("description") or {})

    # 2. Check all other comments (excluding the one just edited)
    for other_comment in (fields.get("comment") or {}).get("comments", []):
        if str(other_comment.get("id")) == str(comment_id):
            continue
        referenced_in_ticket |= extract_referenced_numeric_ids(other_comment.get("body") or {})

    # Only delete attachments that are NOT referenced elsewhere
    safe_to_delete = target_ids - referenced_in_ticket
    skipped = target_ids & referenced_in_ticket
    if skipped:
        logger.info(f"[adf_helper] [_cleanup_orphaned_comment_attachments][{ticket_key}] Skipped deletion of attachments {list(skipped)} on {ticket_key} because they are still referenced in description or other comments")

    deleted_ids = []
    for attachment_id in safe_to_delete:
        try:
            delete_result = await jira_client.delete_attachment(attachment_id)
            if delete_result.get("success"):
                deleted_ids.append(attachment_id)
                logger.info(f"[adf_helper] [_cleanup_orphaned_comment_attachments][{ticket_key}] Deleted orphaned attachment {attachment_id} removed from comment {comment_id} on {ticket_key}")
            else:
                logger.warning(f"[adf_helper] [_cleanup_orphaned_comment_attachments][{ticket_key}] Failed to delete orphaned attachment {attachment_id}: {delete_result.get('error')}")
        except Exception as del_err:
            logger.error(f"[adf_helper] [_cleanup_orphaned_comment_attachments][{ticket_key}] Exception deleting attachment {attachment_id}: {del_err}")

    return deleted_ids

def _resolve_attachment_filename(
    att_id: Any,
    ticket_attachment_map: Dict[str, str],
    existing_adf: Optional[dict] = None,
) -> str:
    """Resolve human-readable filename for an attachment ID or UUID."""
    att_str = str(att_id).strip()
    if not att_str:
        return ""

    uuid = ticket_attachment_map.get(att_str) or ticket_attachment_map.get(att_str.lower()) or att_str
    # 1. Search in ticket_attachment_map for the human-readable filename mapped to this UUID
    for k, v in ticket_attachment_map.items():
        if v and str(v).lower() == str(uuid).lower() and not k.isdigit() and not _is_uuid_string(k):
            return k

    # 2. Check existing ADF media attrs for alt or name
    if existing_adf:
        for media_id, attrs in _collect_media_attrs_by_id(existing_adf).items():
            if str(media_id).lower() in (att_str.lower(), str(uuid).lower()):
                fn = attrs.get("alt") or attrs.get("name")
                if fn:
                    return fn

    return att_str

async def _merge_existing_media_attrs(
    new_adf: dict,
    existing_adf: dict,
    jira_client,
    attachment_map: Dict[str, str],
) -> None:
    """Preserve Jira-required media attrs (especially `collection`) from the stored comment."""
    existing_attrs = _collect_media_attrs_by_id(existing_adf)
    if not existing_attrs:
        return

    resolved_existing: Dict[str, dict] = {}
    for media_id, attrs in existing_attrs.items():
        resolved_existing[media_id] = attrs
        if media_id.isdigit():
            uuid = attachment_map.get(media_id) or await jira_client.get_media_id_from_attachment(media_id)
            if uuid:
                resolved_existing[str(uuid).lower()] = attrs

    async def walk(node):
        if not isinstance(node, dict):
            return
        if node.get("type") == "media" and isinstance(node.get("attrs"), dict):
            attrs = node["attrs"]
            raw_id = str(attrs.get("id") or "")
            lookup_keys = [raw_id.lower()]
            if raw_id.isdigit():
                uuid = attachment_map.get(raw_id) or await jira_client.get_media_id_from_attachment(raw_id)
                if uuid:
                    lookup_keys.append(str(uuid).lower())

            merged_from = None
            for key in lookup_keys:
                if key in resolved_existing:
                    merged_from = resolved_existing[key]
                    break

            if merged_from:
                for key in ("type", "collection", "width", "height", "alt"):
                    value = merged_from.get(key)
                    if value not in (None, ""):
                        attrs[key] = value

        if "content" in node and isinstance(node["content"], list):
            for child in node["content"]:
                await walk(child)

    await walk(new_adf)

def _validate_comment_file(filename: str, size_bytes: int = 0) -> None:
    if os.path.splitext(filename)[1].lower() in BLOCKED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"File '{filename}' is not allowed for security reasons.",
        )
    if size_bytes > MAX_COMMENT_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File '{filename}' exceeds the 1 GB size limit and cannot be uploaded.",
        )


async def _spool_comment_upload_files(files: List[UploadFile]) -> tuple[List[dict], List[str]]:
    files_meta: List[dict] = []
    temp_paths: List[str] = []

    for upload in files:
        if not upload.filename:
            continue

        original_name = upload.filename
        content_type = upload.content_type or "application/octet-stream"
        ext = os.path.splitext(original_name)[1]

        _validate_comment_file(original_name)

        tmp_fd, tmp_path = tempfile.mkstemp(suffix=ext)
        temp_paths.append(tmp_path)

        try:
            total_bytes = 0
            with os.fdopen(tmp_fd, "wb") as tmp_file:
                while True:
                    chunk = await upload.read(COMMENT_FILE_CHUNK_SIZE)
                    if not chunk:
                        break
                    total_bytes += len(chunk)
                    _validate_comment_file(original_name, total_bytes)
                    tmp_file.write(chunk)
        except HTTPException:
            raise
        except Exception as write_err:
            logger.error(f"[adf_helper] [_spool_comment_upload_files] Failed to spool '{original_name}' to disk: {write_err}")
            raise

        files_meta.append({
            "filename": original_name,
            "tmp_path": tmp_path,
            "content_type": content_type,
            "size_bytes": total_bytes,
        })

    return files_meta, temp_paths

async def _upload_comment_attachment_map(
    jira_client,
    ticket_key: str,
    files_meta: List[dict],
    *,
    retry_transient: bool = True,
    log_prefix: Optional[str] = None,
) -> Dict[str, str]:
    attachment_map: Dict[str, str] = {}
    if not files_meta:
        return attachment_map

    upload_kwargs = {}
    if not retry_transient:
        upload_kwargs["retry_transient"] = False
    if log_prefix:
        upload_kwargs["log_prefix"] = log_prefix
    upload_res = await jira_client.upload_attachments_streamed(
        ticket_key,
        files_meta,
        **upload_kwargs,
    )
    if not upload_res.get("success"):
        raise HTTPException(
            status_code=upload_res.get("status_code", 500),
            detail="Failed to upload attachments: Please try again",
        )

    for att in upload_res.get("data", []):
        att_id = str(att.get("id"))
        filename = att.get("filename")
        uuid = await jira_client.get_media_id_from_attachment(att_id)
        if not uuid:
            continue
        uuid = str(uuid).lower()
        attachment_map[att_id] = uuid
        attachment_map[att_id.lower()] = uuid
        attachment_map[uuid] = uuid
        if filename:
            attachment_map[filename] = uuid
            attachment_map[filename.lower()] = uuid
        if log_prefix:
            logger.info(
                "%s Jira attachment mapped. ticket=%s filename=%s attachment_id=%s media_id=%s",
                log_prefix,
                ticket_key,
                filename,
                att_id,
                uuid,
            )

    return attachment_map

def _is_inline_attachment_name(name: str) -> bool:
    """Check if an attachment name follows the client inline naming convention."""
    return bool(name and str(name).lower().startswith("inline-"))

def _append_unreferenced_attachment_media_group(
    adf_body: dict,
    attachment_map: Dict[str, str],
    *,
    require_uuid: bool = True,
    log_prefix: Optional[str] = None,
) -> dict:
    """
    Append standard (non-inline) file attachments to Jira's mediaGroup block.
    Inline images are embedded in mediaSingle nodes in text and must not be added here.

    require_uuid: when True (default, edit path), skip non-UUID media ids.
    Create/add path historically accepted any resolved media id string.
    """
    if not adf_body or not attachment_map:
        return adf_body

    comment_str = json.dumps(adf_body)
    media_nodes = []
    seen_uuids = set()
    for key, uuid in attachment_map.items():
        if not uuid:
            continue
        if require_uuid and not _is_uuid_string(str(uuid)):
            continue
        if _is_inline_attachment_name(str(key)):
            continue
        if uuid in seen_uuids:
            continue
        if uuid in comment_str:
            continue
        seen_uuids.add(uuid)
        media_nodes.append({
            "type": "media",
            "attrs": {
                "id": uuid,
                "type": "file",
                "collection": "",
            },
        })

    if media_nodes and "content" in adf_body:
        adf_body["content"].append({
            "type": "mediaGroup",
            "content": media_nodes,
        })
        if log_prefix:
            logger.info(
                "%s ADF mediaGroup appended. media_count=%s",
                log_prefix,
                len(media_nodes),
            )
        else:
            logger.info(f"[adf_helper] [_append_unreferenced_attachment_media_group] Appended mediaGroup for standard attachments: {media_nodes}")

    return adf_body

async def _parse_update_comment_request(request: Request) -> tuple[Optional[str], List[UploadFile], List[str], List[str]]:
    """Support JSON `{comment}` or multipart `comment` + `files` on comment edit."""
    content_type = (request.headers.get("content-type") or "").lower()
    kept_attachment_ids: List[str] = []
    deleted_attachment_ids: List[str] = []
    if "multipart/form-data" in content_type:
        form = await request.form()
        comment = form.get("comment")
        comment_text = comment if isinstance(comment, str) else None

        # Parse keptAttachmentIds — a JSON list or list of existing attachment IDs to preserve
        kept_atts_raw = form.get("keptAttachmentIds")
        if kept_atts_raw:
            if isinstance(kept_atts_raw, list):
                kept_attachment_ids = [str(x) for x in kept_atts_raw if x]
            elif isinstance(kept_atts_raw, str):
                try:
                    parsed = json.loads(kept_atts_raw)
                    if isinstance(parsed, list):
                        kept_attachment_ids = [str(x) for x in parsed if x]
                except Exception as e:
                    logger.warning(f"[adf_helper] [_parse_update_comment_request] Failed to parse keptAttachmentIds string: {e}")

        # Parse deleted_attachment_ids — a JSON list or list of attachment IDs to delete
        deleted_atts_raw = form.get("deleted_attachment_ids") or form.get("deletedAttachmentIds")
        if deleted_atts_raw:
            if isinstance(deleted_atts_raw, list):
                deleted_attachment_ids = [str(x) for x in deleted_atts_raw if x]
            elif isinstance(deleted_atts_raw, str):
                try:
                    parsed = json.loads(deleted_atts_raw)
                    if isinstance(parsed, list):
                        deleted_attachment_ids = [str(x) for x in parsed if x]
                    elif isinstance(parsed, str):
                        deleted_attachment_ids = [parsed]
                except Exception as e:
                    logger.warning(f"[adf_helper] [_parse_update_comment_request] Failed to parse deleted_attachment_ids string: {e}")

        # request.form() yields starlette's UploadFile, not fastapi's subclass, so
        # isinstance against fastapi.UploadFile would silently drop every real
        # upload. Duck-type on the upload attributes instead of the exact class.
        upload_files = [
            item for item in form.getlist("files")
            if hasattr(item, "filename") and hasattr(item, "file") and item.filename
        ]
        return comment_text, upload_files, kept_attachment_ids, deleted_attachment_ids

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid request body")

    if isinstance(body, dict):
        comment = body.get("comment")
        raw_kept = body.get("keptAttachmentIds", [])
        if isinstance(raw_kept, list):
            kept_attachment_ids = [str(x) for x in raw_kept if x]
        elif isinstance(raw_kept, str):
            try:
                parsed = json.loads(raw_kept)
                if isinstance(parsed, list):
                    kept_attachment_ids = [str(x) for x in parsed if x]
            except Exception:
                pass

        raw_deleted = body.get("deleted_attachment_ids") or body.get("deletedAttachmentIds", [])
        if isinstance(raw_deleted, list):
            deleted_attachment_ids = [str(x) for x in raw_deleted if x]
        elif isinstance(raw_deleted, str):
            try:
                parsed = json.loads(raw_deleted)
                if isinstance(parsed, list):
                    deleted_attachment_ids = [str(x) for x in parsed if x]
                elif isinstance(parsed, str):
                    deleted_attachment_ids = [parsed]
            except Exception:
                pass

        return (comment if isinstance(comment, str) else None), [], kept_attachment_ids, deleted_attachment_ids
    return None, [], [], []


def _parse_comment_attachment_ids(attachment_ids: Optional[str]) -> List[str]:
    """Parse attachment_ids form value as JSON list/scalar or comma-separated string."""
    if not attachment_ids:
        return []
    try:
        parsed = json.loads(attachment_ids)
        if isinstance(parsed, list):
            return [str(x) for x in parsed if x]
        if isinstance(parsed, (str, int)):
            return [str(parsed)]
    except Exception:
        return [s.strip() for s in str(attachment_ids).split(",") if s.strip()]
    return []


async def _merge_preuploaded_comment_attachments(
    jira_client,
    ticket_key: str,
    uploaded_map: Dict[str, str],
    attachment_ids: Optional[str],
) -> tuple[Dict[str, str], Dict[str, str]]:
    """
    Merge newly uploaded attachments with optional pre-uploaded attachment IDs.

    Returns (full_attachment_map, this_comment_attachment_map).
    this_comment_attachment_map is scoped to attachments belonging to this comment only
    (for mediaGroup append).
    """
    attachment_map: Dict[str, str] = dict(uploaded_map or {})
    this_comment_map: Dict[str, str] = dict(uploaded_map or {})

    parsed_attachment_ids = _parse_comment_attachment_ids(attachment_ids)
    if not parsed_attachment_ids:
        return attachment_map, this_comment_map

    ticket_attachment_map = await _build_attachment_uuid_map(
        jira_client, ticket_key, required_ids=set(parsed_attachment_ids)
    )
    attachment_map = {**ticket_attachment_map, **attachment_map}

    missing_ids = [str(aid) for aid in parsed_attachment_ids if not ticket_attachment_map.get(str(aid))]
    if missing_ids:
        async def _resolve_media(aid: str):
            try:
                u = await jira_client.get_media_id_from_attachment(aid)
                return aid, u
            except Exception as e:
                logger.warning(
                    f"[adf_helper] [_merge_preuploaded_comment_attachments][{ticket_key}] "
                    f"Failed to resolve media UUID for attachment ID {aid}: {e}"
                )
                return aid, None

        resolved_items = await asyncio.gather(*[_resolve_media(aid) for aid in missing_ids])
        for aid, u in resolved_items:
            if u:
                ticket_attachment_map[aid] = u

    for att_id in parsed_attachment_ids:
        uuid = ticket_attachment_map.get(str(att_id))
        if not uuid:
            continue
        filename = next(
            (
                k for k, v in ticket_attachment_map.items()
                if v == uuid and not k.isdigit() and not _is_uuid_string(k)
            ),
            f"attachment_{att_id}",
        )
        for target in (attachment_map, this_comment_map):
            target[filename] = uuid
            target[filename.lower()] = uuid
            target[str(att_id)] = uuid
            target[str(att_id).lower()] = uuid

    return attachment_map, this_comment_map


async def _build_add_comment_adf(
    comment: Optional[str],
    *,
    has_file_uploads: bool,
    jira_client,
    attachment_map: Dict[str, str],
    this_comment_attachment_map: Dict[str, str],
    inline_image_attachments: Optional[Dict[str, str]] = None,
    log_prefix: Optional[str] = None,
    user_name: str,
    user_email: Optional[str],
    ticket_key: str,
) -> dict:
    """Parse/prepare ADF for a new comment, append unreferenced files, prepend author header."""
    adf_body, is_adf = _parse_comment_to_adf_with_meta(comment or "", has_file_uploads=has_file_uploads)

    for filename, media_id in (inline_image_attachments or {}).items():
        if not media_id:
            continue
        adf_body.setdefault("content", []).append({
            "type": "mediaSingle",
            "attrs": {"layout": "center"},
            "content": [{
                "type": "media",
                "attrs": {
                    "id": media_id,
                    "type": "file",
                    "collection": "",
                    "alt": filename,
                },
            }],
        })

    if log_prefix:
        logger.info(
            "%s ADF preparation started. ticket=%s attachment_count=%s inline_image_count=%s",
            log_prefix,
            ticket_key,
            len(this_comment_attachment_map),
            len(inline_image_attachments or {}),
        )

    if is_adf or attachment_map:
        adf_body = await _prepare_comment_adf_for_jira(adf_body, jira_client, attachment_map)

    if is_adf:
        try:
            adf_body = _strip_embedded_preview_media(adf_body)
        except ValueError as e:
            logger.warning(
                f"[adf_helper] [_build_add_comment_adf][{ticket_key}] Comment media validation failed: {str(e)}"
            )
            raise HTTPException(status_code=400, detail=str(e))

    adf_body = _append_unreferenced_attachment_media_group(
        adf_body,
        this_comment_attachment_map,
        require_uuid=False,
        log_prefix=log_prefix,
    )

    author_paragraph = build_starling_comment_author_paragraph(user_name, user_email)
    if "content" in adf_body:
        adf_body["content"].insert(0, author_paragraph)
    return adf_body


async def _build_kept_attachment_map(
    jira_client,
    ticket_key: str,
    kept_attachment_ids: List[str],
    ticket_attachment_map: Dict[str, str],
    adf_body: dict,
) -> Dict[str, str]:
    """Resolve kept non-inline attachments that are not already referenced in ADF."""
    kept_attachment_map: Dict[str, str] = {}
    if not kept_attachment_ids:
        return kept_attachment_map

    adf_str = json.dumps(adf_body)
    for att_id in kept_attachment_ids:
        if _is_inline_attachment_name(str(att_id)):
            continue
        uuid = ticket_attachment_map.get(str(att_id))
        if not uuid:
            try:
                uuid = await jira_client.get_media_id_from_attachment(str(att_id))
            except Exception as e:
                logger.warning(
                    f"[adf_helper] [_build_kept_attachment_map][{ticket_key}] "
                    f"Failed to resolve media UUID for attachment ID {att_id}: {e}"
                )
        if uuid and uuid not in adf_str:
            filename = next(
                (
                    k for k, v in ticket_attachment_map.items()
                    if v == uuid and not k.isdigit() and not _is_uuid_string(k)
                ),
                "",
            )
            if not _is_inline_attachment_name(filename):
                kept_attachment_map[str(att_id)] = uuid
    return kept_attachment_map


async def _build_update_comment_adf(
    comment_text: Optional[str],
    *,
    upload_files: List[UploadFile],
    jira_client,
    ticket_key: str,
    comment_data: dict,
    attachment_map: Dict[str, str],
    new_attachment_map: Dict[str, str],
    ticket_attachment_map: Dict[str, str],
    kept_attachment_ids: List[str],
    display_name: Optional[str],
) -> tuple[dict, Optional[str]]:
    """
    Build ADF for comment edit: prepare media, preserve kept files, restore author header.
    Returns (adf_body, original_author).
    """
    adf_body, _ = _parse_comment_to_adf_with_meta(
        comment_text or "",
        has_file_uploads=bool(upload_files),
    )
    adf_body = _dedupe_starling_author_headers(adf_body)
    existing_body = comment_data.get("body") or {}
    await _merge_existing_media_attrs(adf_body, existing_body, jira_client, attachment_map)
    adf_body = await _prepare_comment_adf_for_jira(adf_body, jira_client, attachment_map)
    try:
        adf_body = _strip_embedded_preview_media(adf_body)
    except ValueError as e:
        logger.warning(
            f"[adf_helper] [_build_update_comment_adf][{ticket_key}] Comment edit media validation failed: {str(e)}"
        )
        raise HTTPException(status_code=400, detail=str(e))

    adf_body = _append_unreferenced_attachment_media_group(adf_body, new_attachment_map)

    kept_attachment_map = await _build_kept_attachment_map(
        jira_client, ticket_key, kept_attachment_ids, ticket_attachment_map, adf_body
    )
    if kept_attachment_map:
        adf_body = _append_unreferenced_attachment_media_group(adf_body, kept_attachment_map)
        logger.info(
            f"[adf_helper] [_build_update_comment_adf][{ticket_key}] "
            f"Preserved {len(kept_attachment_map)} existing attachment(s): {list(kept_attachment_map.keys())}"
        )

    original_author, original_email = extract_starling_comment_author(comment_data)
    original_author = original_author or display_name
    adf_body = ensure_starling_comment_author_header(adf_body, original_author, original_email)
    _validate_adf_size_for_jira(adf_body, allow_file_uploads=bool(upload_files))
    logger.info(
        f"[adf_helper] [_build_update_comment_adf][{ticket_key}] "
        f"Edit ADF payload size: {_adf_serialized_length(adf_body)} chars"
    )
    return adf_body, original_author


def _cleanup_comment_temp_paths(
    temp_paths: List[str],
    *,
    ticket_key: str,
    function_name: str,
) -> None:
    """Delete spool temp files; never raise."""
    for tmp_path in temp_paths or []:
        try:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
        except Exception as cleanup_err:
            logger.warning(
                f"[adf_helper] [{function_name}][{ticket_key}] Could not delete temp file {tmp_path}: {cleanup_err}"
            )
