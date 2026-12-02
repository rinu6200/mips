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
8. Extracts reply text (prefers text/plain, falls back to text/html, strips quotes/signatures via email_reply_parser).
   Flags near-empty content to audit log while still posting.
9. Creates public portal-visible comment using JIRA client (add_platform_comment with Starling author header).
10. Writes audit log to DynamoDB (InboundEmailLogsRepo).
"""

from __future__ import annotations

import email
from email.policy import default as default_email_policy
from email.utils import parseaddr
import html
import json
import os
import re
from typing import Any, Dict, List, Optional, Tuple

import boto3
from email_reply_parser import EmailReplyParser

from services.email_thread_service import EmailThreadService
from services.inbound_email_logs_repo import InboundEmailLogsRepo
from utils.jira_client import (
    build_starling_comment_author_paragraph,
    get_jira_client,
)
from utils.logger import logger
from utils.graph_client import resolve_graph_client_and_user_for_email


class MimeDecodeError(Exception):
    """Raised when all body parts of a MIME message fail to decode."""

class InboundEmailService:
    """Service for processing inbound email replies and converting them into Jira comments."""

    def __init__(
        self,
        thread_service: Optional[EmailThreadService] = None,
        logs_repo: Optional[InboundEmailLogsRepo] = None,
        s3_client: Any = None,
    ):
        self.thread_service = thread_service or EmailThreadService()
        self.logs_repo = logs_repo or InboundEmailLogsRepo()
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

        # 2. Fetch raw MIME bytes from S3
        try:
            s3_obj = self.s3_client.get_object(Bucket=s3_bucket, Key=s3_key)
            raw_bytes = s3_obj["Body"].read()
        except Exception as ex:
            logger.error("[INBOUND] Failed to fetch email from S3. bucket=%s key=%s error=%s", s3_bucket, s3_key, ex)
            raise

        # 3. Parse MIME message
        try:
            mime_msg = email.message_from_bytes(raw_bytes, policy=default_email_policy)
        except Exception as ex:
            logger.error("[INBOUND] Failed to parse email MIME structure. bucket=%s key=%s error=%s", s3_bucket, s3_key, ex)
            self.logs_repo.create_log(
                inbound_message_id=candidate_msg_id,
                sender_email="unknown",
                status="REJECTED",
                reason=f"MIME parse failure: {ex}",
                s3_bucket=s3_bucket,
                s3_key=s3_key,
            )
            return True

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

        logger.info("[INBOUND] Received email reply — starting pipeline. sender=%s msg_id=%s subject=%s", sender_email, inbound_msg_id, subject)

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
            logger.exception("[AUTHZ] Authorization check failed unexpectedly — will retry. ticket=%s sender=%s msg_id=%s error=%s", matched_ticket_key, sender_email, inbound_msg_id, ex)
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

        # 7. Reply Text Extraction & History Stripping
        try:
            raw_body_text = self._extract_body_text(mime_msg)
        except MimeDecodeError as ex:
            logger.error("[BODY] Rejected — could not decode email body. sender=%s ticket=%s msg_id=%s error=%s", sender_email, matched_ticket_key, inbound_msg_id, ex)
            self.logs_repo.update_claim_status(
                inbound_message_id=inbound_msg_id,
                status="REJECTED",
                reason=f"MIME body decode failure: {ex}",
                ticket_key=matched_ticket_key,
            )
            return True
        cleaned_reply_text, parser_warning = self._extract_reply_text(raw_body_text)

        # 8. JIRA Comment Creation
        jira_client = get_jira_client()
        if not jira_client:
            logger.error("[JIRA] Cannot post comment — Jira client is not configured. ticket=%s sender=%s msg_id=%s", matched_ticket_key, sender_email, inbound_msg_id)
            raise RuntimeError("Jira API client unavailable")

        resolved = await resolve_graph_client_and_user_for_email(sender_email)

        if resolved:
            _, graph_user, tenant_type = resolved
            display_author = graph_user.get("displayName") or sender_name or sender_email
        else:
            logger.warning("[ENTRA] Could not find Entra profile for sender — comment will show raw email address as author. sender=%s ticket=%s msg_id=%s", sender_email, matched_ticket_key, inbound_msg_id)
            display_author = sender_name or sender_email

        adf_body = self._build_adf_body(display_author, sender_email, cleaned_reply_text)

        try:
            comment_res = await jira_client.add_platform_comment(
                issue_key=matched_ticket_key,
                body_adf=adf_body,
                public=True,
            )
            if not comment_res.get("success"):
                err_detail = comment_res.get("error", "Unknown Jira API error")
                http_status = comment_res.get("status_code") or 0
                logger.error("[JIRA] Failed to post comment to Jira. ticket=%s sender=%s msg_id=%s http_status=%s error=%s", matched_ticket_key, sender_email, inbound_msg_id, http_status, err_detail)
                # 4xx (except 429) = permanent failure; update claim and delete from queue
                if 400 <= http_status < 500 and http_status != 429:
                    self.logs_repo.update_claim_status(
                        inbound_message_id=inbound_msg_id,
                        status="REJECTED",
                        reason=f"Jira comment submission failed (permanent {http_status}): {err_detail}",
                        ticket_key=matched_ticket_key,
                    )
                    return True
                # 5xx / 429 / unknown = transient; raise to retry (claim stays PROCESSING)
                raise RuntimeError(f"Jira comment submission failed (transient {http_status}): {err_detail}")

            status_flag = "ACCEPTED" if not parser_warning else "ACCEPTED_PARSER_WARN"
            log_reason = "Comment posted successfully"
            if parser_warning:
                log_reason = f"Comment posted successfully (Notice: {parser_warning})"

            self.logs_repo.update_claim_status(
                inbound_message_id=inbound_msg_id,
                status=status_flag,
                reason=log_reason,
                ticket_key=matched_ticket_key,
            )
            logger.info("[INBOUND] Success — email reply posted as Jira comment. sender=%s ticket=%s msg_id=%s comment_id=%s", sender_email, matched_ticket_key, inbound_msg_id, comment_res.get("data", {}).get("id"))
            return True

        except RuntimeError:
            raise
        except Exception as ex:
            # Ambiguous outcome: Jira may have created the comment before the exception
            # (e.g. a network timeout after the POST landed). Mark the claim COMMENT_AMBIGUOUS
            # so any retry is blocked and the record is visible for manual review.
            logger.exception("[JIRA] Unexpected error after posting comment — outcome unknown, manual review required. ticket=%s sender=%s msg_id=%s error=%s", matched_ticket_key, sender_email, inbound_msg_id, ex)
            self.logs_repo.update_claim_status(
                inbound_message_id=inbound_msg_id,
                status="COMMENT_AMBIGUOUS",
                reason=f"Exception after comment POST — outcome unknown, retry blocked: {ex}",
                ticket_key=matched_ticket_key,
            )
            return True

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
                    logger.warning("[INBOUND] SNS Message field is not valid JSON — using outer payload. error=%s", ex)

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
            logger.error("[INBOUND] Failed to parse SQS/SNS payload JSON. error=%s", ex)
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
        Checks both SES receipt verdicts and MIME Authentication-Results headers.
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

            logger.info("[AUTH] SES receipt verdicts. dkim=%s spf=%s dmarc=%s", dkim_v, spf_v, dmarc_v)

        # 2. Inspect Authentication-Results MIME Headers
        auth_headers = mime_msg.get_all("Authentication-Results") or []
        for hdr in auth_headers:
            hdr_str = str(hdr).lower()
            if "dkim=pass" in hdr_str:
                dkim_pass = True
            if "spf=pass" in hdr_str:
                spf_pass = True
            if "dmarc=pass" in hdr_str:
                dmarc_pass = True

        logger.info("[AUTH] Final result after checking both SES verdicts and MIME headers. dkim=%s spf=%s dmarc=%s", dkim_pass, spf_pass, dmarc_pass)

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
                for mid in re.findall(r"<([^>]+)>", str(raw)):
                    if mid not in seen:
                        seen.add(mid)
                        result.append(mid)
        return result

    def _match_case_from_headers(self, mime_msg: email.message.EmailMessage) -> Tuple[Optional[str], Optional[str]]:
        """
        Extract candidate Message-IDs from In-Reply-To and References headers.
        Reverse lookups thread records in starling-email-thread.
        """
        unique_candidates = self._extract_header_ids(mime_msg, "In-Reply-To", "References")

        logger.info("[MATCH] Looking up ticket from email thread headers. candidate_count=%d candidates=%s", len(unique_candidates), unique_candidates)

        for msg_id in unique_candidates:
            record = self.thread_service.get_thread_by_message_id(msg_id)
            if record and record.get("ticket_key"):
                ticket_key = record.get("ticket_key")
                recipient_email = record.get("recipient_email")
                logger.info("[MATCH] Found matching ticket. msg_id=%s ticket=%s original_recipient=%s", msg_id, ticket_key, recipient_email)
                return ticket_key, recipient_email
            logger.info("[MATCH] No thread record for this Message-ID. msg_id=%s", msg_id)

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
        received = self.thread_service.was_email_recipient(ticket_key, sender_email)
        if received:
            logger.info("[AUTHZ] Authorized — sender has a confirmed thread record for this ticket. sender=%s ticket=%s", sender_email, ticket_key)
            return True, "Sender is a confirmed email recipient for this ticket"

        logger.warning("[AUTHZ] Rejected — no thread record found for this sender/ticket combination. sender=%s ticket=%s", sender_email, ticket_key)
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
            for part in mime_msg.walk():
                content_type = part.get_content_type()
                content_disposition = str(part.get("Content-Disposition") or "")
                if "attachment" in content_disposition:
                    continue

                if content_type == "text/plain" and plain_text is None:
                    try:
                        plain_text = part.get_content()
                    except Exception as ex:
                        logger.warning("[BODY] Failed to decode text/plain part. error=%s", ex)
                        decode_errors.append(f"text/plain: {ex}")
                elif content_type == "text/html" and html_text is None:
                    try:
                        html_text = part.get_content()
                    except Exception as ex:
                        logger.warning("[BODY] Failed to decode text/html part. error=%s", ex)
                        decode_errors.append(f"text/html: {ex}")
        else:
            content_type = mime_msg.get_content_type()
            try:
                if content_type == "text/plain":
                    plain_text = mime_msg.get_content()
                elif content_type == "text/html":
                    html_text = mime_msg.get_content()
            except Exception as ex:
                logger.warning("[BODY] Failed to decode %s body. error=%s", content_type, ex)
                decode_errors.append(f"{content_type}: {ex}")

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
            logger.warning("[BODY] EmailReplyParser failed, falling back to raw body text. error=%s", ex)
            parsed_reply = raw_body_text

        cleaned = (parsed_reply or "").strip()
        warning = None

        if len(re.sub(r"\s+", "", cleaned)) < 5:
            warning = f"REPLY_PARSER_NEAR_EMPTY: Parsed reply text was near-empty ({len(cleaned)} chars)"
            logger.warning("[BODY] Reply text is near-empty after stripping quoted history — will still post comment. cleaned_len=%d raw_len=%d", len(cleaned), len(raw_body_text))

        return cleaned, warning
