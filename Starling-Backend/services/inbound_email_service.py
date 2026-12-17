"""
Inbound Email-Reply Consumer Service for Starling-Backend (Atlas Portal).

Turns customer email replies into comments on originating JIRA tickets.

Pipeline:
1. Parses SQS / SNS message to get S3 bucket + object key and SES receipt metadata.
2. Deduplicates on inbound SES Message-ID before processing (idempotency).
3. Fetches raw RFC 2822 MIME object from S3.
4. Parses MIME message (email stdlib).
5. Verifies sender domain authentication: requires dkim=pass AND spf=pass AND dmarc=pass.
6. Reverse-lookups ticket_key from starling-email-threads using In-Reply-To / References headers.
7. Verifies sender was an actual outbound email recipient for this ticket (thread table lookup).
8. Extracts reply text and bounded MIME attachments; uploads authorized attachments before commenting.
9. Creates a public portal-visible comment with the uploaded attachment media references.
10. Writes audit state and a COMMENT_TICKET activity without sending another email.
"""

from __future__ import annotations

import email
import asyncio
from email.policy import default as default_email_policy
from email.parser import BytesParser
from email.utils import parseaddr
import hashlib
import html
import json
import os
import re
import tempfile
from typing import Any, Dict, List, Optional, Tuple

import boto3
from fastapi import HTTPException
from email_reply_parser import EmailReplyParser

from features.jira.helpers.adf_helper import (
    _build_add_comment_adf,
    _upload_comment_attachment_map,
    _validate_comment_file,
)
from services.activity_logger import ActivityLogger, log_comment_activity
from services.email_thread_service import EmailThreadService
from services.inbound_email_logs_repo import InboundEmailLogsRepo
from utils.email_formatter import is_image_attachment
from utils.jira_client import (
    build_starling_comment_author_paragraph,
    get_jira_client,
)
from utils.logger import logger
from utils.graph_client import resolve_graph_client_and_user_for_email


MAX_RAW_MIME_SIZE_BYTES = 40_000_000
MAX_ATTACHMENT_SIZE_BYTES = 10_000_000
MAX_TOTAL_ATTACHMENT_SIZE_BYTES = 25_000_000
MAX_ATTACHMENT_COUNT = 10
MIME_READ_CHUNK_SIZE_BYTES = 1024 * 1024


class MimeDecodeError(Exception):
    """Raised when all body parts of a MIME message fail to decode."""


class MimeValidationError(Exception):
    """Raised when an inbound MIME message exceeds limits or is malformed."""


class InboundEmailService:
    """Service for processing inbound email replies and converting them into Jira comments."""

    def __init__(
        self,
        thread_service: Optional[EmailThreadService] = None,
        logs_repo: Optional[InboundEmailLogsRepo] = None,
        s3_client: Any = None,
        activity_logger: Optional[ActivityLogger] = None,
    ):
        self.thread_service = thread_service or EmailThreadService()
        self.logs_repo = logs_repo or InboundEmailLogsRepo()
        self.activity_logger = activity_logger
        region = os.environ.get("AWS_REGION", "us-west-2")

        if s3_client:
            self.s3_client = s3_client
        else:
            access_key = os.environ.get("AWS_ACCESS_KEY_ID")
            secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")
            kwargs: Dict[str, Any] = {"region_name": region}
            if access_key and secret_key:
                kwargs["aws_access_key_id"] = access_key
                kwargs["aws_secret_access_key"] = secret_key
            self.s3_client = boto3.client("s3", **kwargs)

    async def process_sqs_message(self, sqs_message_body: str | Dict[str, Any]) -> bool:
        """
        Process a single SQS message (which wraps an SNS notification containing SES receipt info).
        Returns True if message was successfully processed or handled (should be deleted from queue).
        """
        s3_bucket, s3_key, ses_receipt, inbound_msg_id_sns = self._parse_sqs_sns_payload(sqs_message_body)

        if not s3_bucket or not s3_key:
            logger.error("[INBOUND] Cannot process message — missing S3 bucket or key. bucket=%s key=%s sns_msg_id=%s", s3_bucket, s3_key, inbound_msg_id_sns)
            self.logs_repo.create_log(
                inbound_message_id=inbound_msg_id_sns or "UNKNOWN",
                sender_email="unknown",
                status="REJECTED",
                reason="Missing S3 bucket or key in SQS/SNS payload",
                s3_bucket=s3_bucket,
                s3_key=s3_key,
            )
            return True

        # 1. Atomic idempotency claim — only one worker proceeds for this message ID.
        # claim_processing uses a DynamoDB conditional write (attribute_not_exists)
        # so concurrent retries cannot both win the claim.
        # Unexpected DynamoDB errors from claim_processing intentionally propagate
        # uncaught so the poller leaves the SQS message visible for retry.
        candidate_msg_id = inbound_msg_id_sns or s3_key
        if candidate_msg_id:
            if not self.logs_repo.claim_processing(
                inbound_message_id=candidate_msg_id,
                sender_email="unknown",
                s3_bucket=s3_bucket,
                s3_key=s3_key,
            ):
                logger.info("[INBOUND] Duplicate message, already being processed — skipping. msg_id=%s", candidate_msg_id)
                return True

        message_ids = [candidate_msg_id]
        try:
            return await self._process_claimed_message(
                s3_bucket, s3_key, ses_receipt, candidate_msg_id, message_ids,
            )
        except (Exception, asyncio.CancelledError) as ex:
            for message_id in message_ids:
                try:
                    self.logs_repo.mark_retryable(message_id)
                except Exception as retry_error:
                    logger.error(
                        "[INBOUND] Could not release processing claim. msg_id=%s error_type=%s",
                        message_id, type(retry_error).__name__,
                    )
            logger.error(
                "[INBOUND] Processing failed; retaining SQS message. msg_id=%s error_type=%s",
                candidate_msg_id, type(ex).__name__,
            )
            raise

    async def _process_claimed_message(
        self,
        s3_bucket: str,
        s3_key: str,
        ses_receipt: Optional[Dict[str, Any]],
        candidate_msg_id: str,
        message_ids: List[str],
    ) -> bool:
        # 2. Fetch raw MIME bytes from S3
        try:
            logger.info(
                "[INBOUND][ATTACHMENTS] S3 raw MIME retrieval started. bucket=%s key=%s",
                s3_bucket,
                s3_key,
            )
            s3_obj = self.s3_client.get_object(Bucket=s3_bucket, Key=s3_key)
            body = s3_obj["Body"]
            content_length = s3_obj.get("ContentLength")
            logger.debug(
                "[INBOUND][ATTACHMENTS] Raw MIME fetch started. "
                "bucket=%s key=%s content_length=%s max_bytes=%s",
                s3_bucket,
                s3_key,
                content_length,
                MAX_RAW_MIME_SIZE_BYTES,
            )
            if isinstance(content_length, bool) or not isinstance(content_length, int) or content_length < 0:
                self._close_s3_body(body)
                raise MimeValidationError("S3 object is missing a valid ContentLength")
            if content_length > MAX_RAW_MIME_SIZE_BYTES:
                self._close_s3_body(body)
                raise MimeValidationError(
                    f"Raw MIME size {content_length} bytes exceeds the "
                    f"{MAX_RAW_MIME_SIZE_BYTES}-byte limit"
                )
            raw_mime_file = self._read_s3_body_limited(body, content_length)
            logger.info(
                "[INBOUND][ATTACHMENTS] S3 raw MIME download completed. "
                "bucket=%s key=%s size=%s",
                s3_bucket,
                s3_key,
                content_length,
            )
        except MimeValidationError as ex:
            self._reject_message(candidate_msg_id, str(ex))
            return True
        except Exception as ex:
            logger.error(
                "[INBOUND][ATTACHMENTS] S3 raw MIME retrieval failed. bucket=%s key=%s error_type=%s",
                s3_bucket,
                s3_key,
                type(ex).__name__,
            )
            raise

        # 3. Parse MIME message
        try:
            mime_msg = BytesParser(policy=default_email_policy).parse(raw_mime_file)
            logger.info(
                "[INBOUND][ATTACHMENTS] MIME parsing completed. key=%s total_parts=%s",
                s3_key,
                sum(1 for _ in mime_msg.walk()),
            )
        except Exception as ex:
            logger.error(
                "[INBOUND][ATTACHMENTS] MIME parsing failed. bucket=%s key=%s error_type=%s",
                s3_bucket,
                s3_key,
                type(ex).__name__,
            )
            self.logs_repo.create_log(
                inbound_message_id=candidate_msg_id,
                sender_email="unknown",
                status="REJECTED",
                reason=f"MIME parse failure ({type(ex).__name__})",
                s3_bucket=s3_bucket,
                s3_key=s3_key,
            )
            return True
        finally:
            raw_mime_file.close()

        sender_name, sender_email = self._extract_sender_email(mime_msg)
        subject = str(mime_msg.get("Subject") or "")
        inbound_msg_id = (
            self._clean_header(mime_msg.get("Message-ID"))
            or candidate_msg_id
        )

        # 4. Secondary idempotency claim on MIME Message-ID if it differs from the SNS/S3 key.
        if inbound_msg_id != candidate_msg_id:
            if not self.logs_repo.claim_processing(
                inbound_message_id=inbound_msg_id,
                sender_email=sender_email,
                subject=subject,
                s3_bucket=s3_bucket,
                s3_key=s3_key,
            ):
                logger.info("[INBOUND] Duplicate message by MIME Message-ID, already being processed — skipping. msg_id=%s sender=%s", inbound_msg_id, sender_email)
                return True
            message_ids.append(inbound_msg_id)

        logger.info("[INBOUND] Processing email reply. sender=%s msg_id=%s", sender_email, inbound_msg_id)

        # 4. Access Control Step 1: Authentication Verification (DKIM & SPF/DMARC)
        is_authenticated, auth_reason = self._verify_authentication(mime_msg, ses_receipt)
        if not is_authenticated:
            logger.warning("[AUTH] Rejected — email failed authentication checks. sender=%s msg_id=%s failed_checks=%s", sender_email, inbound_msg_id, auth_reason)
            self.logs_repo.create_log(
                inbound_message_id=inbound_msg_id,
                sender_email=sender_email,
                status="UNAUTHENTICATED",
                reason=f"Authentication failure: {auth_reason}",
                subject=subject,
                s3_bucket=s3_bucket,
                s3_key=s3_key,
            )
            return True

        logger.info("[AUTH] Passed — DKIM, SPF, and DMARC all verified. sender=%s msg_id=%s", sender_email, inbound_msg_id)

        # 5. Case Matching via In-Reply-To / References headers
        matched_ticket_key, original_recipient = self._match_case_from_headers(mime_msg)
        if not matched_ticket_key:
            logger.warning("[MATCH] Rejected — could not match email to any ticket. In-Reply-To/References headers did not match any known Message-ID in the thread table. sender=%s msg_id=%s", sender_email, inbound_msg_id)
            self.logs_repo.create_log(
                inbound_message_id=inbound_msg_id,
                sender_email=sender_email,
                status="NO_MATCH",
                reason="No matching ticket key found in email thread repository for In-Reply-To / References headers",
                subject=subject,
                s3_bucket=s3_bucket,
                s3_key=s3_key,
            )
            return True

        # 6. Access Control Step 2: Verify sender received an outbound email for this ticket
        try:
            is_authorized, authz_reason = self._verify_ticket_authorization(
                matched_ticket_key, sender_email
            )
        except Exception as ex:
            logger.error("[AUTHZ] Authorization check failed; retaining message. ticket=%s sender=%s msg_id=%s error_type=%s",
                         matched_ticket_key, sender_email, inbound_msg_id, type(ex).__name__)
            raise
        if not is_authorized:
            logger.warning("[AUTHZ] Rejected — sender is not a known recipient for this ticket. sender=%s ticket=%s msg_id=%s", sender_email, matched_ticket_key, inbound_msg_id)
            self.logs_repo.create_log(
                inbound_message_id=inbound_msg_id,
                sender_email=sender_email,
                ticket_key=matched_ticket_key,
                status="FORBIDDEN",
                reason=f"Access control failure: {authz_reason}",
                subject=subject,
                s3_bucket=s3_bucket,
                s3_key=s3_key,
            )
            return True

        try:
            files_meta, temp_paths = self._validate_and_spool_attachments(mime_msg)
        except MimeValidationError as ex:
            self._reject_message(
                inbound_msg_id,
                str(ex),
                ticket_key=matched_ticket_key,
                sender_email=sender_email,
                additional_message_ids=[candidate_msg_id],
            )
            return True

        try:
            return await self._post_inbound_comment(
                mime_msg=mime_msg,
                files_meta=files_meta,
                message_ids=message_ids,
                ticket_key=matched_ticket_key,
                sender_name=sender_name,
                sender_email=sender_email,
                inbound_msg_id=inbound_msg_id,
            )
        finally:
            self._cleanup_inbound_temp_paths(temp_paths)

    @staticmethod
    def _close_s3_body(body: Any) -> None:
        close = getattr(body, "close", None)
        if callable(close):
            try:
                close()
            except Exception as ex:
                logger.warning("[INBOUND] Could not close S3 email body. error_type=%s", type(ex).__name__)

    @staticmethod
    def _read_s3_body_limited(body: Any, content_length: int) -> Any:
        raw_mime_file = tempfile.SpooledTemporaryFile(
            max_size=MIME_READ_CHUNK_SIZE_BYTES,
            mode="w+b",
        )
        total_bytes = 0
        try:
            while True:
                read_size = min(
                    MIME_READ_CHUNK_SIZE_BYTES,
                    MAX_RAW_MIME_SIZE_BYTES + 1 - total_bytes,
                )
                chunk = body.read(read_size)
                if not chunk:
                    break
                if not isinstance(chunk, bytes):
                    raise MimeValidationError("S3 object body did not return bytes")
                total_bytes += len(chunk)
                if total_bytes > MAX_RAW_MIME_SIZE_BYTES:
                    raise MimeValidationError(
                        f"Raw MIME size exceeds the {MAX_RAW_MIME_SIZE_BYTES}-byte limit"
                    )
                raw_mime_file.write(chunk)

            if total_bytes != content_length:
                raise MimeValidationError(
                    f"S3 ContentLength mismatch: expected {content_length} bytes, "
                    f"read {total_bytes}"
                )
            raw_mime_file.seek(0)
            return raw_mime_file
        except Exception:
            raw_mime_file.close()
            raise
        finally:
            InboundEmailService._close_s3_body(body)

    def _validate_and_spool_attachments(
        self,
        mime_msg: email.message.EmailMessage,
    ) -> Tuple[List[Dict[str, Any]], List[str]]:
        def log_attachment_rejection(
            part: email.message.EmailMessage,
            reason: str,
            *,
            encoded_size: Optional[int] = None,
            decoded_size: Optional[int] = None,
        ) -> None:
            filename = part.get_filename() or "<unnamed>"
            extension = os.path.splitext(filename)[1].lower()
            logger.warning(
                "[INBOUND][ATTACHMENTS] Attachment rejected. filename=%s extension=%s "
                "content_type=%s content_disposition=%s encoded_bytes=%s decoded_bytes=%s "
                "reason=%s",
                filename,
                extension or "<none>",
                part.get_content_type() or "application/octet-stream",
                part.get_content_disposition() or "<none>",
                encoded_size if encoded_size is not None else "unknown",
                decoded_size if decoded_size is not None else "unknown",
                reason,
            )

        if mime_msg.defects:
            logger.warning(
                "[INBOUND][ATTACHMENTS] MIME message rejected. reason=%s",
                ", ".join(type(defect).__name__ for defect in mime_msg.defects),
            )
            raise MimeValidationError(
                "Malformed MIME message: " + ", ".join(type(defect).__name__ for defect in mime_msg.defects)
            )

        attachment_parts = []
        pending_parts = [mime_msg]
        while pending_parts:
            part = pending_parts.pop()
            if part.defects:
                log_attachment_rejection(
                    part,
                    "Malformed MIME part: " + ", ".join(type(defect).__name__ for defect in part.defects),
                )
                raise MimeValidationError(
                    "Malformed MIME part: " + ", ".join(type(defect).__name__ for defect in part.defects)
                )
            is_attachment = (
                part.get_content_disposition() == "attachment"
                or part.get_filename() is not None
                or part.get_content_maintype() == "message"
                or (
                    not part.is_multipart()
                    and part.get_content_type() not in {"text/plain", "text/html"}
                )
            )
            if is_attachment:
                attachment_parts.append(part)
                continue
            if part.is_multipart():
                payload_parts = part.get_payload()
                if not isinstance(payload_parts, list):
                    raise MimeValidationError("Malformed MIME multipart payload")
                pending_parts.extend(reversed(payload_parts))

        if len(attachment_parts) > MAX_ATTACHMENT_COUNT:
            logger.warning(
                "[INBOUND][ATTACHMENTS] Attachments rejected. count=%s max=%s "
                "reason=attachment_count_limit",
                len(attachment_parts),
                MAX_ATTACHMENT_COUNT,
            )
            raise MimeValidationError(
                f"Email has {len(attachment_parts)} attachments; maximum is {MAX_ATTACHMENT_COUNT}"
            )

        preflight = []
        total_decoded_bytes = 0
        for part in attachment_parts:
            filename = part.get_filename() or "<unnamed>"
            extension = os.path.splitext(filename)[1].lower()
            content_type = part.get_content_type() or "application/octet-stream"
            content_disposition = part.get_content_disposition() or "<none>"
            try:
                _validate_comment_file(filename)
            except HTTPException as ex:
                log_attachment_rejection(part, str(ex.detail))
                raise MimeValidationError(str(ex.detail)) from ex
            try:
                encoded_payload = part.get_payload(decode=False)
            except Exception as ex:
                logger.error(
                    "[INBOUND][ATTACHMENTS] Failed reading encoded MIME payload. "
                    "filename=%s extension=%s content_type=%s content_disposition=%s error_type=%s",
                    filename,
                    extension or "<none>",
                    content_type,
                    content_disposition,
                    type(ex).__name__,
                )
                raise
            if isinstance(encoded_payload, str):
                encoded_size = len(encoded_payload)
            elif isinstance(encoded_payload, bytes):
                encoded_size = len(encoded_payload)
            elif isinstance(encoded_payload, list):
                try:
                    encoded_size = sum(len(payload_part.as_bytes()) for payload_part in encoded_payload)
                except Exception as ex:
                    logger.error(
                        "[INBOUND][ATTACHMENTS] Failed measuring encoded MIME payload. "
                        "filename=%s extension=%s content_type=%s content_disposition=%s error_type=%s",
                        filename,
                        extension or "<none>",
                        content_type,
                        content_disposition,
                        type(ex).__name__,
                    )
                    raise MimeValidationError("Malformed MIME attachment payload") from ex
            else:
                log_attachment_rejection(part, "Malformed MIME attachment payload")
                raise MimeValidationError("Malformed MIME attachment payload")

            if encoded_size > MAX_RAW_MIME_SIZE_BYTES:
                log_attachment_rejection(
                    part,
                    f"Encoded MIME attachment size {encoded_size} exceeds raw email limit {MAX_RAW_MIME_SIZE_BYTES}",
                    encoded_size=encoded_size,
                )
                raise MimeValidationError("Encoded MIME attachment exceeds the raw email limit")

            try:
                decoded_payload = self._decode_mime_attachment(part)
            except Exception as ex:
                logger.error(
                    "[INBOUND][ATTACHMENTS] Failed decoding MIME attachment. "
                    "filename=%s extension=%s content_type=%s content_disposition=%s "
                    "encoded_bytes=%s error_type=%s",
                    filename,
                    extension or "<none>",
                    content_type,
                    content_disposition,
                    encoded_size,
                    type(ex).__name__,
                )
                raise
            decoded_size = len(decoded_payload)
            try:
                _validate_comment_file(filename, decoded_size)
            except HTTPException as ex:
                log_attachment_rejection(part, str(ex.detail), decoded_size=decoded_size)
                raise MimeValidationError(str(ex.detail)) from ex
            if decoded_size > MAX_ATTACHMENT_SIZE_BYTES:
                log_attachment_rejection(
                    part,
                    f"Decoded attachment size {decoded_size} exceeds individual limit {MAX_ATTACHMENT_SIZE_BYTES}",
                    encoded_size=encoded_size,
                    decoded_size=decoded_size,
                )
                raise MimeValidationError(
                    f"Attachment exceeds the {MAX_ATTACHMENT_SIZE_BYTES}-byte individual limit"
                )
            total_decoded_bytes += decoded_size
            if total_decoded_bytes > MAX_TOTAL_ATTACHMENT_SIZE_BYTES:
                log_attachment_rejection(
                    part,
                    f"Combined decoded attachment size {total_decoded_bytes} exceeds limit {MAX_TOTAL_ATTACHMENT_SIZE_BYTES}",
                    encoded_size=encoded_size,
                    decoded_size=decoded_size,
                )
                raise MimeValidationError(
                    f"Combined attachments exceed the {MAX_TOTAL_ATTACHMENT_SIZE_BYTES}-byte limit"
                )
            preflight.append((part, decoded_size))
            logger.info(
                "[INBOUND][ATTACHMENTS] Attachment accepted. filename=%s extension=%s "
                "content_type=%s content_disposition=%s encoded_bytes=%s decoded_bytes=%s",
                filename if filename != "<unnamed>" else f"attachment-{len(preflight)}",
                extension or "<none>",
                content_type,
                content_disposition,
                encoded_size,
                decoded_size,
            )

        temp_paths = []
        files_meta = []
        try:
            spooled_total_bytes = 0
            for index, (part, expected_size) in enumerate(preflight):
                filename = part.get_filename() or f"attachment-{index + 1}"
                filename = os.path.basename(filename.replace("\\", "/"))
                if not filename:
                    filename = f"attachment-{index + 1}"
                extension = re.sub(r"[^A-Za-z0-9._-]", "", os.path.splitext(filename)[1])
                content_type = part.get_content_type() or "application/octet-stream"
                logger.debug(
                    "[INBOUND][ATTACHMENTS] Temporary attachment spooling started. "
                    "filename=%s content_type=%s size=%s",
                    filename,
                    content_type,
                    expected_size,
                )
                try:
                    payload = self._decode_mime_attachment(part)
                    file_descriptor, temp_path = tempfile.mkstemp(
                        prefix="inbound-email-",
                        suffix=extension,
                    )
                    temp_paths.append(temp_path)
                    file_total_bytes = 0
                    with os.fdopen(file_descriptor, "wb") as temp_file:
                        if len(payload) != expected_size:
                            raise MimeValidationError("MIME attachment changed during validation")
                        for offset in range(0, len(payload), MIME_READ_CHUNK_SIZE_BYTES):
                            chunk = payload[offset:offset + MIME_READ_CHUNK_SIZE_BYTES]
                            file_total_bytes += len(chunk)
                            spooled_total_bytes += len(chunk)
                            if file_total_bytes > MAX_ATTACHMENT_SIZE_BYTES:
                                raise MimeValidationError(
                                    f"Attachment exceeds the {MAX_ATTACHMENT_SIZE_BYTES}-byte individual limit"
                                )
                            if spooled_total_bytes > MAX_TOTAL_ATTACHMENT_SIZE_BYTES:
                                raise MimeValidationError(
                                    f"Combined attachments exceed the {MAX_TOTAL_ATTACHMENT_SIZE_BYTES}-byte limit"
                                )
                            temp_file.write(chunk)
                except Exception as ex:
                    logger.error(
                        "[INBOUND][ATTACHMENTS] Temporary attachment spooling failed. "
                        "filename=%s extension=%s content_type=%s size=%s error_type=%s",
                        filename,
                        extension or "<none>",
                        content_type,
                        expected_size,
                        type(ex).__name__,
                    )
                    raise
                files_meta.append({
                    "filename": filename,
                    "tmp_path": temp_path,
                    "content_type": content_type,
                    "size_bytes": file_total_bytes,
                    "checkpoint_key": f"{index}-{hashlib.sha256(payload).hexdigest()}",
                })
                logger.info(
                    "[INBOUND][ATTACHMENTS] Temporary attachment spooling completed. "
                    "filename=%s content_type=%s size=%s",
                    filename,
                    content_type,
                    file_total_bytes,
                )
        except Exception:
            self._cleanup_inbound_temp_paths(temp_paths)
            raise
        return files_meta, temp_paths

    def _get_attachment_progress(self, message_ids: List[str]) -> Dict[str, Any]:
        progress: Dict[str, Any] = {}
        for message_id in dict.fromkeys(message_id for message_id in message_ids if message_id):
            current = self.logs_repo.get_attachment_progress(message_id)
            if isinstance(current, dict):
                progress.update(current)
        return progress

    def _save_attachment_progress(
        self,
        message_ids: List[str],
        attachment_key: str,
        checkpoint: Dict[str, Any],
    ) -> None:
        for message_id in dict.fromkeys(message_id for message_id in message_ids if message_id):
            self.logs_repo.update_attachment_progress(message_id, attachment_key, checkpoint)

    def _set_inbound_claim_status(
        self,
        message_ids: List[str],
        *,
        status: str,
        reason: str,
        ticket_key: str,
    ) -> None:
        for message_id in dict.fromkeys(message_id for message_id in message_ids if message_id):
            self.logs_repo.update_claim_status(
                inbound_message_id=message_id,
                status=status,
                reason=reason,
                ticket_key=ticket_key,
                raise_on_error=True,
            )

    async def _upload_inbound_attachments(
        self,
        jira_client: Any,
        ticket_key: str,
        files_meta: List[Dict[str, Any]],
        message_ids: List[str],
    ) -> Tuple[Dict[str, str], bool]:
        if not files_meta:
            logger.info(
                "[INBOUND][ATTACHMENTS] No attachments detected; posting text-only comment. "
                "ticket=%s",
                ticket_key,
            )
            return {}, False

        progress = self._get_attachment_progress(message_ids)
        attachment_map: Dict[str, str] = {}
        for meta in files_meta:
            checkpoint_key = meta["checkpoint_key"]
            checkpoint = progress.get(checkpoint_key)
            if isinstance(checkpoint, dict) and checkpoint.get("status") == "uploaded":
                saved_map = checkpoint.get("attachment_map")
                if not isinstance(saved_map, dict) or not saved_map:
                    self._set_inbound_claim_status(
                        message_ids,
                        status="COMMENT_AMBIGUOUS",
                        reason=f"Uploaded attachment checkpoint is incomplete for {meta['filename']}",
                        ticket_key=ticket_key,
                    )
                    return {}, True
                attachment_map.update(saved_map)
                logger.info(
                    "[INBOUND][ATTACHMENTS] Checkpoint reused; skipping Jira upload. "
                    "ticket=%s filename=%s checkpoint_key=%s",
                    ticket_key,
                    meta["filename"],
                    checkpoint_key,
                )
                continue
            if isinstance(checkpoint, dict) and checkpoint.get("status") == "uploading":
                self._set_inbound_claim_status(
                    message_ids,
                    status="COMMENT_AMBIGUOUS",
                    reason=f"Jira attachment upload outcome is unknown for {meta['filename']}; retry blocked",
                    ticket_key=ticket_key,
                )
                return {}, True

            self._save_attachment_progress(
                message_ids,
                checkpoint_key,
                {"status": "uploading", "filename": meta["filename"]},
            )
            logger.debug(
                "[INBOUND][ATTACHMENTS] Attachment upload checkpoint saved. "
                "ticket=%s filename=%s checkpoint_key=%s",
                ticket_key,
                meta["filename"],
                checkpoint_key,
            )
            try:
                uploaded_map = await _upload_comment_attachment_map(
                    jira_client,
                    ticket_key,
                    [meta],
                    retry_transient=False,
                    log_prefix="[INBOUND][ATTACHMENTS]",
                )
            except HTTPException as ex:
                logger.warning(
                    "[INBOUND][ATTACHMENTS] Jira attachment upload failed. "
                    "ticket=%s filename=%s content_type=%s size=%s status=%s",
                    ticket_key,
                    meta["filename"],
                    meta["content_type"],
                    meta["size_bytes"],
                    ex.status_code,
                )
                if ex.status_code == 429:
                    self._save_attachment_progress(
                        message_ids,
                        checkpoint_key,
                        {"status": "pending", "filename": meta["filename"]},
                    )
                    self._set_inbound_claim_status(
                        message_ids,
                        status="RETRYABLE",
                        reason=f"Jira rate limited attachment upload for {meta['filename']}",
                        ticket_key=ticket_key,
                    )
                    raise RuntimeError("Transient Jira attachment upload failure (429)") from ex
                if 400 <= ex.status_code < 500:
                    self._set_inbound_claim_status(
                        message_ids,
                        status="REJECTED",
                        reason=f"Jira rejected attachment {meta['filename']} (HTTP {ex.status_code})",
                        ticket_key=ticket_key,
                    )
                    return {}, True
                self._set_inbound_claim_status(
                    message_ids,
                    status="COMMENT_AMBIGUOUS",
                    reason=f"Jira attachment upload outcome is unknown for {meta['filename']} (HTTP {ex.status_code})",
                    ticket_key=ticket_key,
                )
                return {}, True
            except Exception as ex:
                logger.error(
                    "[INBOUND][ATTACHMENTS] Jira attachment upload raised an exception. "
                    "ticket=%s filename=%s content_type=%s size=%s error_type=%s",
                    ticket_key,
                    meta["filename"],
                    meta["content_type"],
                    meta["size_bytes"],
                    type(ex).__name__,
                )
                self._set_inbound_claim_status(
                    message_ids,
                    status="COMMENT_AMBIGUOUS",
                    reason=f"Jira attachment upload outcome is unknown for {meta['filename']} ({type(ex).__name__})",
                    ticket_key=ticket_key,
                )
                return {}, True

            filename_key = meta["filename"]
            if not uploaded_map.get(filename_key) and not uploaded_map.get(filename_key.lower()):
                logger.warning(
                    "[INBOUND][ATTACHMENTS] Jira upload returned no media reference. "
                    "ticket=%s filename=%s content_type=%s size=%s",
                    ticket_key,
                    meta["filename"],
                    meta["content_type"],
                    meta["size_bytes"],
                )
                self._set_inbound_claim_status(
                    message_ids,
                    status="COMMENT_AMBIGUOUS",
                    reason=f"Jira uploaded {meta['filename']} but returned no media reference",
                    ticket_key=ticket_key,
                )
                return {}, True
            self._save_attachment_progress(
                message_ids,
                checkpoint_key,
                {"status": "uploaded", "filename": meta["filename"], "attachment_map": uploaded_map},
            )
            logger.info(
                "[INBOUND][ATTACHMENTS] Attachment upload checkpoint completed. "
                "ticket=%s filename=%s checkpoint_key=%s",
                ticket_key,
                meta["filename"],
                checkpoint_key,
            )
            attachment_map.update(uploaded_map)
        return attachment_map, False

    async def _post_inbound_comment(
        self,
        *,
        mime_msg: email.message.EmailMessage,
        files_meta: List[Dict[str, Any]],
        message_ids: List[str],
        ticket_key: str,
        sender_name: str,
        sender_email: str,
        inbound_msg_id: str,
    ) -> bool:
        try:
            raw_body_text = self._extract_body_text(mime_msg)
        except MimeDecodeError as ex:
            logger.error("[BODY] Rejected — could not decode email body. sender=%s ticket=%s msg_id=%s error_type=%s",
                         sender_email, ticket_key, inbound_msg_id, type(ex).__name__)
            self._set_inbound_claim_status(
                message_ids,
                status="REJECTED",
                reason=f"MIME body decode failure ({type(ex).__name__})",
                ticket_key=ticket_key,
            )
            return True
        cleaned_reply_text, parser_warning = self._extract_reply_text(raw_body_text)

        jira_client = get_jira_client()
        if not jira_client:
            logger.error("[JIRA] Cannot post comment — Jira client is not configured. ticket=%s sender=%s msg_id=%s", ticket_key, sender_email, inbound_msg_id)
            raise RuntimeError("Jira API client unavailable")

        attachment_map, stop = await self._upload_inbound_attachments(
            jira_client,
            ticket_key,
            files_meta,
            message_ids,
        )
        if stop:
            return True

        resolved = await resolve_graph_client_and_user_for_email(sender_email)
        if resolved:
            _, graph_user, _tenant_type = resolved
            display_author = graph_user.get("displayName") or sender_name or sender_email
        else:
            logger.warning("[ENTRA] Could not find Entra profile for sender — comment will show raw email address as author. sender=%s ticket=%s msg_id=%s", sender_email, ticket_key, inbound_msg_id)
            display_author = sender_name or sender_email

        if attachment_map:
            inline_image_attachments = {
                meta["filename"]: (
                    attachment_map.get(meta["filename"])
                    or attachment_map.get(meta["filename"].lower())
                )
                for meta in files_meta
                if is_image_attachment({
                    "filename": meta["filename"],
                    "mime_type": meta["content_type"],
                })
            }
            adf_body = await _build_add_comment_adf(
                cleaned_reply_text,
                has_file_uploads=True,
                jira_client=jira_client,
                attachment_map=attachment_map,
                this_comment_attachment_map=attachment_map,
                inline_image_attachments=inline_image_attachments,
                log_prefix="[INBOUND][ATTACHMENTS]",
                user_name=display_author,
                user_email=sender_email,
                ticket_key=ticket_key,
            )
            for meta in files_meta:
                filename = meta["filename"]
                media_id = (
                    attachment_map.get(filename)
                    or attachment_map.get(filename.lower())
                )
                final_node_type = None
                included = False
                if media_id:
                    for node in adf_body.get("content", []):
                        if node.get("type") == "mediaGroup":
                            if any(
                                str(media.get("attrs", {}).get("id")) == str(media_id)
                                for media in node.get("content", [])
                                if isinstance(media, dict)
                            ):
                                final_node_type = "mediaGroup"
                                included = True
                                break
                        elif node.get("type") == "mediaSingle":
                            if any(
                                str(media.get("attrs", {}).get("id")) == str(media_id)
                                for media in node.get("content", [])
                                if isinstance(media, dict)
                            ):
                                final_node_type = "mediaSingle"
                                included = True
                                break
                logger.info(
                    "[INBOUND][ATTACHMENTS] ADF attachment reference. ticket=%s "
                    "filename=%s media_id=%s included=%s node_type=%s",
                    ticket_key,
                    filename,
                    media_id or "<missing>",
                    included,
                    final_node_type or "<none>",
                )
            logger.info(
                "[INBOUND][ATTACHMENTS] ADF construction completed. ticket=%s "
                "attachment_count=%s inline_image_count=%s",
                ticket_key,
                len(files_meta),
                len(inline_image_attachments),
            )
        else:
            adf_body = self._build_adf_body(display_author, sender_email, cleaned_reply_text)

        # Persist the no-repost guard before the non-idempotent Jira POST.
        self._set_inbound_claim_status(
            message_ids,
            status="COMMENT_AMBIGUOUS",
            reason="Comment submission started; do not repost without verifying Jira outcome",
            ticket_key=ticket_key,
        )
        try:
            logger.info(
                "[INBOUND][ATTACHMENTS] Jira comment creation started. "
                "ticket=%s attachment_count=%s",
                ticket_key,
                len(files_meta),
            )
            comment_res = await jira_client.add_platform_comment(
                issue_key=ticket_key,
                body_adf=adf_body,
                public=True,
            )
            if not comment_res.get("success"):
                http_status = comment_res.get("status_code") or 0
                logger.error(
                    "[INBOUND][ATTACHMENTS] Jira comment creation failed. "
                    "ticket=%s attachment_count=%s status=%s",
                    ticket_key,
                    len(files_meta),
                    http_status,
                )
                if http_status == 429:
                    self._set_inbound_claim_status(
                        message_ids, status="RETRYABLE",
                        reason="Jira rate limited comment submission", ticket_key=ticket_key,
                    )
                    raise RuntimeError("Jira comment submission rate limited; retry permitted")
                if 400 <= http_status < 500:
                    self._set_inbound_claim_status(
                        message_ids,
                        status="REJECTED",
                        reason=f"Jira comment submission failed (permanent {http_status})",
                        ticket_key=ticket_key,
                    )
                    return True
                logger.warning(
                    "[INBOUND] Jira comment outcome unknown; manual review required. ticket=%s msg_id=%s status=%s",
                    ticket_key, inbound_msg_id, http_status,
                )
                return True

            status_flag = "ACCEPTED" if not parser_warning else "ACCEPTED_PARSER_WARN"
            log_reason = "Comment posted successfully"
            if parser_warning:
                log_reason = f"Comment posted successfully (Notice: {parser_warning})"
            self._set_inbound_claim_status(
                message_ids,
                status=status_flag,
                reason=log_reason,
                ticket_key=ticket_key,
            )
            try:
                activity_logger = self.activity_logger or ActivityLogger()
                await log_comment_activity(
                    activity_logger,
                    ticket_id=ticket_key,
                    session_data={"displayName": display_author, "email": sender_email},
                    adf_body=adf_body,
                    public=True,
                    mentions=[],
                    filenames=", ".join(meta["filename"] for meta in files_meta),
                    extra_metadata={"inbound_message_id": inbound_msg_id},
                    skip_email=True,
                )
            except Exception as ex:
                logger.error(
                    "[INBOUND] Failed to record comment activity; manual recovery required. ticket=%s msg_id=%s comment_id=%s error_type=%s",
                    ticket_key,
                    inbound_msg_id,
                    comment_res.get("data", {}).get("id"),
                    type(ex).__name__,
                )
            else:
                logger.info("[INBOUND] Comment activity recorded. ticket=%s msg_id=%s",
                            ticket_key, inbound_msg_id)
            logger.info(
                "[INBOUND][ATTACHMENTS] Jira comment creation completed. "
                "ticket=%s attachment_count=%s comment_id=%s",
                ticket_key,
                len(files_meta),
                comment_res.get("data", {}).get("id"),
            )
            return True
        except RuntimeError:
            raise
        except Exception as ex:
            logger.error(
                "[INBOUND] Jira comment outcome unknown; manual review required. "
                "ticket=%s msg_id=%s error_type=%s",
                ticket_key,
                inbound_msg_id,
                type(ex).__name__,
            )
            self._set_inbound_claim_status(
                message_ids,
                status="COMMENT_AMBIGUOUS",
                reason=f"Exception after comment POST; retry blocked ({type(ex).__name__})",
                ticket_key=ticket_key,
            )
            return True

    @staticmethod
    def _cleanup_inbound_temp_paths(temp_paths: List[str]) -> None:
        errors = []
        for path in temp_paths:
            try:
                os.unlink(path)
            except FileNotFoundError:
                continue
            except OSError as ex:
                errors.append((path, ex))
        if errors:
            for path, ex in errors:
                logger.error("[INBOUND] Could not clean up temporary attachment file %s. error_type=%s",
                             path, type(ex).__name__)
            raise RuntimeError(
                f"Failed to clean up {len(errors)} inbound attachment temporary file(s)"
            ) from errors[0][1]
        if temp_paths:
            logger.info(
                "[INBOUND][ATTACHMENTS] Temporary attachment files cleaned up. count=%s",
                len(temp_paths),
            )

    @staticmethod
    def _decode_mime_attachment(part: email.message.EmailMessage) -> bytes:
        try:
            raw_payload = part.get_payload(decode=False)
            if isinstance(raw_payload, list):
                payload = b"".join(payload_part.as_bytes() for payload_part in raw_payload)
            else:
                payload = part.get_payload(decode=True)
        except Exception as ex:
            raise MimeValidationError(f"Malformed MIME attachment encoding ({type(ex).__name__})") from ex

        if not isinstance(payload, bytes):
            raise MimeValidationError("Malformed MIME attachment payload")
        if part.defects:
            raise MimeValidationError(
                "Malformed MIME attachment: " + ", ".join(type(defect).__name__ for defect in part.defects)
            )
        return payload

    def _reject_message(
        self,
        inbound_message_id: Optional[str],
        reason: str,
        *,
        ticket_key: Optional[str] = None,
        sender_email: str = "unknown",
        additional_message_ids: Optional[List[str]] = None,
    ) -> None:
        logger.warning(
            "[INBOUND][ATTACHMENTS] Rejected malformed or oversized email. "
            "ticket=%s msg_id=%s reason=%s",
            ticket_key,
            inbound_message_id,
            reason,
        )
        message_ids = list(dict.fromkeys(
            message_id
            for message_id in [inbound_message_id, *(additional_message_ids or [])]
            if message_id
        ))
        failures = []
        for message_id in message_ids:
            try:
                self.logs_repo.update_claim_status(
                    inbound_message_id=message_id,
                    status="REJECTED",
                    reason=reason,
                    ticket_key=ticket_key,
                    raise_on_error=True,
                )
            except Exception as ex:
                failures.append((message_id, ex))
        if failures:
            failed_ids = ", ".join(message_id for message_id, _ in failures)
            raise RuntimeError(
                f"Failed to record REJECTED status for inbound message ID(s): {failed_ids}"
            ) from failures[0][1]

    def _parse_sqs_sns_payload(self, sqs_body: str | Dict[str, Any]) -> Tuple[Optional[str], Optional[str], Optional[Dict[str, Any]], Optional[str]]:
        """
        Parse SQS message body (which may contain an SNS notification).
        Returns (s3_bucket, s3_key, ses_receipt_dict, sns_message_id).
        """
        try:
            if isinstance(sqs_body, str):
                data = json.loads(sqs_body)
            else:
                data = sqs_body

            # Handle SNS wrapper
            if isinstance(data, dict) and "Message" in data and isinstance(data["Message"], str):
                try:
                    data = json.loads(data["Message"])
                except json.JSONDecodeError as ex:
                    logger.warning("[INBOUND] SNS Message field is not valid JSON; using outer payload. error_type=%s",
                                   type(ex).__name__)

            if not isinstance(data, dict):
                return None, None, None, None

            # S3 bucket + object key extraction
            receipt = data.get("receipt") or {}
            action = receipt.get("action") or data.get("action") or {}
            s3_bucket = action.get("bucketName") or data.get("s3Bucket")
            s3_key = action.get("objectKey") or data.get("s3ObjectKey")
            mail = data.get("mail") or {}
            sns_msg_id = mail.get("messageId") or receipt.get("action", {}).get("messageId")

            return s3_bucket, s3_key, receipt, sns_msg_id
        except Exception as ex:
            logger.error("[INBOUND] Failed to parse SQS/SNS payload JSON. error_type=%s", type(ex).__name__)
            return None, None, None, None

    def _extract_sender_email(self, mime_msg: email.message.EmailMessage) -> Tuple[str, str]:
        """Extract (display_name, email_address) from From header."""
        from_hdr = str(mime_msg.get("From") or "")
        display_name, addr = parseaddr(from_hdr)
        return display_name.strip(), addr.strip().lower()

    def _clean_header(self, raw_header: Optional[str]) -> Optional[str]:
        if not raw_header:
            return None
        return str(raw_header).strip("<> ").strip()

    def _verify_authentication(
        self, mime_msg: email.message.EmailMessage, ses_receipt: Optional[Dict[str, Any]]
    ) -> Tuple[bool, str]:
        """
        Verify sender domain authentication.
        Requires DKIM = pass AND SPF = pass AND DMARC = pass.
        All three must pass: DKIM verifies message integrity, SPF verifies the sending
        server is authorized, and DMARC enforces alignment between the From: domain and
        the authenticated sending infrastructure — preventing From: spoofing attacks.
        Uses trusted SES receipt verdicts, never sender-controlled MIME headers.
        """
        dkim_pass = False
        spf_pass = False
        dmarc_pass = False

        # 1. Check SES Receipt Verdicts
        if ses_receipt:
            dkim_v = (ses_receipt.get("dkimVerdict") or {}).get("status", "").upper()
            spf_v = (ses_receipt.get("spfVerdict") or {}).get("status", "").upper()
            dmarc_v = (ses_receipt.get("dmarcVerdict") or {}).get("status", "").upper()

            if dkim_v == "PASS":
                dkim_pass = True
            if spf_v == "PASS":
                spf_pass = True
            if dmarc_v == "PASS":
                dmarc_pass = True

        if dkim_pass and spf_pass and dmarc_pass:
            return True, "dkim=pass spf=pass dmarc=pass"

        failed = [k for k, v in {"dkim": dkim_pass, "spf": spf_pass, "dmarc": dmarc_pass}.items() if not v]
        return False, f"failed checks: {', '.join(failed)} (dkim={dkim_pass} spf={spf_pass} dmarc={dmarc_pass})"

    @staticmethod
    def _extract_header_ids(mime_msg: email.message.EmailMessage, *header_names: str) -> List[str]:
        """Extract all Message-IDs from the given headers, deduped, order-preserved."""
        seen: set = set()
        result: List[str] = []
        for name in header_names:
            raw = mime_msg.get(name)
            if raw:
                found_ids = re.findall(r"<([^>]+)>", str(raw))
                logger.debug(f"[EXTRACT] Header '{name}' extracted {len(found_ids)} Message-IDs. raw_header={raw[:100] if len(str(raw)) > 100 else raw}")
                for mid in found_ids:
                    if mid not in seen:
                        seen.add(mid)
                        result.append(mid)
                        logger.debug(f"[EXTRACT] Added Message-ID: {mid}")
        logger.debug(f"[EXTRACT] Total unique candidates found: {len(result)}")
        return result

    def _match_case_from_headers(self, mime_msg: email.message.EmailMessage) -> Tuple[Optional[str], Optional[str]]:
        """
        Extract candidate Message-IDs from In-Reply-To and References headers.
        Reverse lookups thread records in starling-email-thread.
        """
        unique_candidates = self._extract_header_ids(mime_msg, "In-Reply-To", "References")

        logger.debug("[MATCH] Looking up ticket from email thread headers. candidate_count=%d candidates=%s", len(unique_candidates), unique_candidates)

        for msg_id in unique_candidates:
            logger.debug(f"[MATCH] Attempting lookup for Message-ID: {msg_id}")
            record = self.thread_service.get_thread_by_message_id(msg_id)
            if record and record.get("ticket_key"):
                ticket_key = record.get("ticket_key")
                recipient_email = record.get("recipient_email")
                logger.info("[MATCH] Found matching ticket. msg_id=%s ticket=%s original_recipient=%s", msg_id, ticket_key, recipient_email)
                return ticket_key, recipient_email
            logger.debug("[MATCH] No thread record for this Message-ID. msg_id=%s", msg_id)

        logger.warning("[MATCH] No matching ticket found in thread table. All candidates exhausted.")
        return None, None

    def _verify_ticket_authorization(
        self,
        ticket_key: str,
        sender_email: str,
    ) -> Tuple[bool, str]:
        """
        Authorize by checking whether the sender was an actual outbound email
        recipient for this ticket. A row in starling-email-threads keyed by
        (ticket_key, sender_email) is written by notification_service every
        time an email is successfully delivered, so this is the authoritative
        "did they receive it" check — no Jira API call required.
        """
        logger.debug(f"[AUTHZ] Verifying sender authorization. ticket={ticket_key} sender={sender_email}")
        received = self.thread_service.was_email_recipient(ticket_key, sender_email)
        if received:
            logger.info("[AUTHZ] Authorized — sender has a confirmed thread record for this ticket. sender=%s ticket=%s", sender_email, ticket_key)
            return True, "Sender is a confirmed email recipient for this ticket"

        logger.warning(f"[AUTHZ] Authorization failed — no thread record found for sender/ticket. ticket={ticket_key} sender={sender_email}")
        return False, f"Sender '{sender_email}' has not received an email about ticket '{ticket_key}'"

    def _extract_body_text(self, mime_msg: email.message.EmailMessage) -> str:
        """
        Extract body text preferring text/plain, falling back to text/html with tag-stripping.
        Raises MimeDecodeError if all body parts fail to decode (corrupt encoding — not retryable).
        Returns "" only when decoding succeeds but the message is genuinely empty.
        """
        plain_text = None
        html_text = None
        decode_errors: list[str] = []

        if mime_msg.is_multipart():
            pending_parts = [mime_msg]
            while pending_parts:
                part = pending_parts.pop()
                if (part.get_content_disposition() == "attachment"
                        or part.get_filename() is not None
                        or part.get_content_maintype() == "message"):
                    continue
                if part.is_multipart():
                    pending_parts.extend(reversed(part.get_payload()))
                    continue
                content_type = part.get_content_type()
                if content_type == "text/plain" and plain_text is None:
                    try:
                        plain_text = part.get_content()
                    except Exception as ex:
                        logger.warning("[BODY] Failed to decode text/plain part. error_type=%s", type(ex).__name__)
                        decode_errors.append(f"text/plain: {type(ex).__name__}")
                elif content_type == "text/html" and html_text is None:
                    try:
                        html_text = part.get_content()
                    except Exception as ex:
                        logger.warning("[BODY] Failed to decode text/html part. error_type=%s", type(ex).__name__)
                        decode_errors.append(f"text/html: {type(ex).__name__}")
        else:
            content_type = mime_msg.get_content_type()
            try:
                if content_type == "text/plain":
                    plain_text = mime_msg.get_content()
                elif content_type == "text/html":
                    html_text = mime_msg.get_content()
            except Exception as ex:
                logger.warning("[BODY] Failed to decode %s body. error_type=%s", content_type, type(ex).__name__)
                decode_errors.append(f"{content_type}: {type(ex).__name__}")

        if plain_text and isinstance(plain_text, str) and plain_text.strip():
            return plain_text

        if html_text and isinstance(html_text, str) and html_text.strip():
            stripped = re.sub(r"<style.*?>.*?</style>", "", html_text, flags=re.DOTALL | re.IGNORECASE)
            stripped = re.sub(r"<script.*?>.*?</script>", "", stripped, flags=re.DOTALL | re.IGNORECASE)
            stripped = re.sub(r"<br\s*/?>", "\n", stripped, flags=re.IGNORECASE)
            stripped = re.sub(r"</p>", "\n\n", stripped, flags=re.IGNORECASE)
            stripped = re.sub(r"<[^>]+>", "", stripped)
            # html.unescape is safe here — all tags are already stripped above
            return html.unescape(stripped).strip()

        if decode_errors:
            raise MimeDecodeError(
                f"All body parts failed to decode ({len(decode_errors)} error(s)): {'; '.join(decode_errors)}"
            )

        # Decoded successfully — message is genuinely empty.
        return ""

    @staticmethod
    def _build_adf_body(display_author: str, sender_email: str, reply_text: str) -> Dict[str, Any]:
        """Build the ADF document body for the Jira comment."""
        author_para = build_starling_comment_author_paragraph(display_author, sender_email)
        return {
            "version": 1,
            "type": "doc",
            "content": [
                author_para,
                {
                    "type": "paragraph",
                    "content": [{"type": "text", "text": reply_text or "(Empty reply)"}],
                },
            ],
        }

    def _extract_reply_text(self, raw_body_text: str) -> Tuple[str, Optional[str]]:
        """
        Strips quoted reply history and signature blocks using email_reply_parser.
        Returns (cleaned_text, warning_message_if_near_empty).
        """
        if not raw_body_text or not raw_body_text.strip():
            return "", "REPLY_PARSER_NEAR_EMPTY: Empty body text"

        try:
            parsed_reply = EmailReplyParser.parse_reply(raw_body_text)
        except Exception as ex:
            logger.warning("[BODY] EmailReplyParser failed, falling back to raw body text. error_type=%s", type(ex).__name__)
            parsed_reply = raw_body_text

        cleaned = (parsed_reply or "").strip()
        warning = None

        if len(re.sub(r"\s+", "", cleaned)) < 5:
            warning = f"REPLY_PARSER_NEAR_EMPTY: Parsed reply text was near-empty ({len(cleaned)} chars)"
            logger.warning("[BODY] Reply text is near-empty after stripping quoted history — will still post comment. cleaned_len=%d raw_len=%d", len(cleaned), len(raw_body_text))

        return cleaned, warning
