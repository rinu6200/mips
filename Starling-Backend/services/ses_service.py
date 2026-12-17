# services/ses_service.py

from typing import List, Optional
import boto3
import os
import asyncio
from config.settings import settings
from utils.logger import logger
import traceback
from datetime import datetime
import uuid
import re
from email.utils import parseaddr
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.mime.image import MIMEImage
from email.mime.application import MIMEApplication

# Initialize the AWS SES client. Access keys are retrieved from environment variables.
ses_client = boto3.client("ses", 
                            region_name=os.environ.get("AWS_REGION"),
                            aws_access_key_id=os.environ.get("AWS_ACCESS_KEY_ID"),
                            aws_secret_access_key=os.environ.get("AWS_SECRET_ACCESS_KEY")
                          )

# AWS SES limitation: Max 50 destinations per SendEmail call. We batch at 49 to be safe.
MAX_RECIPIENTS = 49

# Standard email address matching regex pattern
EMAIL_REGEX = re.compile(
    r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$"
)


def is_valid_email(email: str) -> bool:
    """
    Validates an email address.
    Handles standard formats as well as named formats like "John Doe <john@example.com>".
    """
    if not email:
        return False

    # Extract the address portion from RFC 2822 format (e.g. "Name <email>")
    _, parsed_email = parseaddr(email)

    if not parsed_email:
        return False

    return bool(EMAIL_REGEX.match(parsed_email))


def normalize_recipients(to_emails=None, cc_emails=None, bcc_emails=None):
    """
    Cleans up recipient lists by:
      - Removing malformed or invalid email addresses.
      - Removing duplicate emails with priority precedence: TO > CC > BCC.

    Returns:
        tuple: (list of unique TOs, list of unique CCs, list of unique BCCs)
    """
    seen = set()

    def unique(emails):
        result = []
        for email in emails or []:
            if not email:
                continue

            email = email.strip()
            if not is_valid_email(email):
                continue

            normalized = email.lower()
            if normalized in seen:
                continue

            seen.add(normalized)
            result.append(email)

        return result

    # Compute unique lists sequentially to enforce the precedence priority order
    return (
        unique(to_emails),
        unique(cc_emails),
        unique(bcc_emails),
    )


def build_email_batches(to_emails, cc_emails=None, bcc_emails=None):
    """
    Groups recipients into separate batches matching AWS SES limits (max 50).
    
    Each batch dictionary has keys: 'ToAddresses', 'CcAddresses', and 'BccAddresses'.
    If a batch has CC or BCC recipients but no TO recipients, it moves one CC/BCC recipient
    to the TO field (since AWS SES requires at least one TO address per request).
    """
    to = list(to_emails or [])
    cc = list(cc_emails or [])
    bcc = list(bcc_emails or [])

    batches = []

    while to or cc or bcc:
        batch = {
            "ToAddresses": [],
            "CcAddresses": [],
            "BccAddresses": [],
        }

        remaining = MAX_RECIPIENTS

        # Fill TO destinations first
        while to and remaining:
            batch["ToAddresses"].append(to.pop(0))
            remaining -= 1

        # Fill CC destinations
        while cc and remaining:
            batch["CcAddresses"].append(cc.pop(0))
            remaining -= 1

        # Fill BCC destinations
        while bcc and remaining:
            batch["BccAddresses"].append(bcc.pop(0))
            remaining -= 1

        # Guard: Ensure at least one TO recipient is present in the batch
        if not batch["ToAddresses"]:
            if batch["BccAddresses"]:
                batch["ToAddresses"].append(batch["BccAddresses"].pop(0))
            elif batch["CcAddresses"]:
                batch["ToAddresses"].append(batch["CcAddresses"].pop(0))

        batches.append(batch)

    return batches


def send_email_sync(
    to_email: list,
    subject: str,
    html_body: str,
    cc_emails: list = None,
    bcc_emails: list = None,
    inline_images: dict = None,
    references: str = None,
    in_reply_to: str = None,
    thread_topic: str = None,
    message_id: str = None,
):
    """
    Synchronously transmits an email using AWS SES.
    
    Performs normalization to strip duplicate and invalid emails, batches recipients,
    and calls the boto3 SES client's send_email or send_raw_email method for each batch.
    
    Parameters:
        thread_topic: Outlook conversation grouping (e.g., ticket key or subject)
        message_id: Unique message identifier for email threading
    """
    # 1. Clean up, validate, and prioritize recipients
    to_email, cc_emails, bcc_emails = normalize_recipients(
        to_email,
        cc_emails,
        bcc_emails,
    )

    # 2. Split recipients list into safe batches of size <= 49
    batches = build_email_batches(
        to_email,
        cc_emails,
        bcc_emails,
    )

    responses = []
    
    reply_to_email = os.environ.get("SES_REPLY_TO_EMAIL", "case-replies@atlasportal.mips.com")

    # Determine if we should use inline images based on size limits
    use_inline_images = False
    if inline_images:
        total_size = len(html_body.encode('utf-8'))
        for img_data, _, _ in inline_images.values():
            if img_data:
                total_size += len(img_data)
        
        if total_size <= settings.MAX_EMAIL_SIZE_BYTES:
            use_inline_images = True
        else:
            logger.warning(
                "Approximate email size (%d bytes) exceeds limit (%d bytes). "
                "Aborting inline-embedding and falling back to standard email.",
                total_size, settings.MAX_EMAIL_SIZE_BYTES
            )

    # 3. Transmit batches sequentially
    for destination in batches:
        logger.info("Sending SES email")
        logger.info("Destination: %s", destination)

        try:
            if use_inline_images:
                msg = MIMEMultipart('related')
                msg['Subject'] = subject
                msg['From'] = os.getenv("SES_VERIFIED_EMAIL")
                msg['Reply-To'] = reply_to_email
                msg['To'] = ", ".join(destination.get("ToAddresses", []))
                if destination.get("CcAddresses"):
                    msg['Cc'] = ", ".join(destination.get("CcAddresses"))
                if references:
                    msg["References"] = references
                if in_reply_to:
                    msg["In-Reply-To"] = in_reply_to
                if message_id:
                    msg["Message-ID"] = message_id
                if thread_topic:
                    msg["Thread-Topic"] = thread_topic

                # Create HTML part
                msg_html = MIMEText(html_body, 'html', 'utf-8')
                msg.attach(msg_html)

                # Attach inline images
                for cid, (img_data, mime_type, filename) in inline_images.items():
                    if not isinstance(mime_type, str) or not mime_type.strip():
                        mime_type = "application/octet-stream"
                    maintype, subtype = mime_type.split('/', 1) if '/' in mime_type else ('application', mime_type)
                    if maintype == 'image':
                        img_part = MIMEImage(img_data, _subtype=subtype)
                        img_part.add_header('Content-ID', f'<{cid}>')
                        img_part.add_header('Content-Disposition', 'inline', filename=filename)
                        msg.attach(img_part)
                    else:
                        part = MIMEApplication(img_data, _subtype=subtype)
                        part.add_header('Content-ID', f'<{cid}>')
                        part.add_header('Content-Disposition', 'inline', filename=filename)
                        msg.attach(part)

                all_destinations = destination.get("ToAddresses", []) + destination.get("CcAddresses", []) + destination.get("BccAddresses", [])
                try:
                    logger.info(f"[EMAIL_HEADERS] Message-ID={msg.get('Message-ID')} In-Reply-To={msg.get('In-Reply-To')} References={msg.get('References')} Thread-Topic={msg.get('Thread-Topic')}")
                    response = ses_client.send_raw_email(
                        Source=os.getenv("SES_VERIFIED_EMAIL"),
                        Destinations=all_destinations,
                        RawMessage={
                            "Data": msg.as_bytes()
                        }
                    )
                except Exception as ex:
                    logger.exception("send_raw_email failed, falling back to send_email: %s", ex)
                    response = ses_client.send_email(
                        Source=os.getenv("SES_VERIFIED_EMAIL"),
                        ReplyToAddresses=[reply_to_email],
                        Destination=destination,
                        Message={
                            "Subject": {
                                "Data": subject
                            },
                            "Body": {
                                "Html": {
                                    "Data": html_body
                                },
                                "Text": {
                                    "Data": "HTML email"
                                },
                            },
                        },
                    )
            else:
                 msg = MIMEMultipart("alternative")
                 msg["Subject"] = subject
                 msg["From"] = os.getenv("SES_VERIFIED_EMAIL")
                 msg["Reply-To"] = reply_to_email
                 msg["To"] = ", ".join(destination.get("ToAddresses", []))
                 if destination.get("CcAddresses"):
                    msg["Cc"] = ", ".join(destination.get("CcAddresses"))
                 if references:
                     msg["References"] = references
                 if in_reply_to:
                    msg["In-Reply-To"] = in_reply_to
                 if message_id:
                    msg["Message-ID"] = message_id
                 if thread_topic:
                    msg["Thread-Topic"] = thread_topic

                 msg.attach(
                  MIMEText(
                   html_body,
                  "html",
                  "utf-8"
                )
               )
                 all_destinations = (
                     destination.get("ToAddresses", [])
                     + destination.get("CcAddresses", [])
                     + destination.get("BccAddresses", [])
                 )

                 logger.info(f"[EMAIL_HEADERS] Message-ID={msg.get('Message-ID')} In-Reply-To={msg.get('In-Reply-To')} References={msg.get('References')} Thread-Topic={msg.get('Thread-Topic')}")
                 response = ses_client.send_raw_email(
                     Source=os.getenv("SES_VERIFIED_EMAIL"),
                     Destinations=all_destinations,
                     RawMessage={
                        "Data": msg.as_bytes()
                        }
                 )

            logger.info("SES Response: %s", response)
            responses.append(response)

        except Exception:
            logger.exception("Failed to send batch")
            logger.error(traceback.format_exc())

    return responses


async def send_email_async(
    to_email: list, 
    subject: str, 
    html_body: str, 
    cc_emails: Optional[List[str]] = None, 
    bcc_emails: Optional[List[str]] = None,
    inline_images: Optional[dict] = None,
    references: Optional[str] = None,
    in_reply_to: Optional[str] = None,
    thread_topic: Optional[str] = None,
    message_id: Optional[str] = None,
):
    """
    Asynchronously transmits an email.
    
    Uses asyncio.to_thread to delegate the blocking boto3 SES operations to
    a worker thread so that the web application's async event loop is not blocked.
    """
    bcc_emails = bcc_emails or []
    cc_emails = cc_emails or []

    return await asyncio.to_thread(
        send_email_sync,
        to_email,
        subject,
        html_body,
        cc_emails,
        bcc_emails,
        inline_images,
        references,
        in_reply_to,
        thread_topic,
        message_id,
    )
