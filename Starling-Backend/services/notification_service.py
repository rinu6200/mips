# services/notification_service.py

import asyncio
import os
import uuid
from typing import List
from services.ses_service import send_email_async
from services.email_template_service import load_template, render_template
from services.email_logs_repo import EmailLogsRepo
from utils.logger import logger
from services.email_thread_service import EmailThreadService

thread_service = EmailThreadService()
email_logs_repo = EmailLogsRepo()
aws_region = os.getenv("AWS_REGION")


def _generate_thread_headers(ticket_key: str):
    """
    Generate message ID and topic headers for email conversation grouping.
    
    Returns:
        tuple: (message_id, thread_topic)
    """
    # Message-ID: unique identifier for this email
    message_id = f"<{ticket_key}-{uuid.uuid4()}@{aws_region}.amazonses.com>"
    
    # Thread-Topic: groups all emails about the same ticket in Outlook
    thread_topic = ticket_key
    
    logger.debug(f"[THREAD_HEADERS] Generated for ticket={ticket_key} msg_id={message_id} thread_topic={thread_topic}")
    return message_id, thread_topic

async def notify_activity_change_async(
    recipients: List[str],
    activity_summery: str,
    updated_by: str,
    is_customer_account : bool,
    org_name: str,
    formatted_time: str,
    request_link: str,
    request_title: str,
    bcc_recipients: List[str],
    cc_recipients: List[str],
    ticket_key: str = "",
    ticket_summary: str = "",
    subject_prefix: str = "Activity Updated",
    inline_images: dict = None,
    action_by_user_id: str = None,
    action_by_email: str = None,
    org_id: str = None,
):
    """
    Renders and dispatches email notifications for general ticket activity changes.

    Flow:
      1. Loads the 'activity_email.html' template.
      2. Renders the template with the provided dynamic context (author, summary, time, links).
      3. Verifies if SES_SEND_ACTIVITY_EMAIL environment variable is set to true/1.
      4. Creates parallel tasks to send the rendered email asynchronously to each recipient.
      5. Gathers results, parsing the message IDs returned from AWS SES for logging.
      6. Writes structured log to DynamoDB (starling-email-logs/starling-email-logs-dev) with 30-day TTL.
    """
    organization_row = ""
    if is_customer_account:
      organization_row = f"""
       <tr>
       <td style="font-size:14px;color:#6b7280;">
      <strong>Organization Name:</strong> {org_name}
      </td>
      </tr>
    """
    subject = request_title

    # Load and render the HTML email body
    template_str = load_template("activity_email.html")
    html_body = render_template(
        template_str,
        {
            "summery": activity_summery,
            "updated_by": updated_by,
            "formatted_time": formatted_time,
            "org_name": org_name,
            "request_link": request_link,
            "request_title": request_title,
            "ticket_key": ticket_key or request_title,
            "ticket_summary": ticket_summary,
            "organization_row": organization_row,
            "activity_title": subject_prefix,
        }
    )

    tasks = []
    ses_send_activity_email = os.getenv("SES_SEND_ACTIVITY_EMAIL", "0").strip()
    final_result = []
    logger.info(f"*******************************************************************************************************")
    logger.info(f"SES_SEND_ACTIVITY_EMAIL {ses_send_activity_email} ")

    # Generate threading headers once for all recipients (same ticket)
    message_id, thread_topic = _generate_thread_headers(ticket_key)

    # Dispatch only if enabled in configuration
    if ses_send_activity_email in ("1", "true", "True"):
        logger.info(f"[EMAIL] Ticket={ticket_key} | TO={recipients} | CC={cc_recipients} | BCC={bcc_recipients}")
        for email in recipients:
            previous_message_id = thread_service.get_last_message_id(
                     ticket_key,
                     email,
            )
            # Format with angle brackets ONLY for SES sending (RFC 2822 format)
            # but log the raw version for debugging
            previous_message_id_for_ses = f"<{previous_message_id}>" if previous_message_id else None
            logger.info(f"[THREADING] Ticket={ticket_key} | Recipient={email} | PreviousMessageId={previous_message_id} | NewMessageId={message_id}")
            tasks.append(
               send_email_async(
                     [email],
                     subject,
                     html_body,
                     cc_recipients,
                     bcc_recipients,
                     inline_images=inline_images,
                     references=previous_message_id_for_ses,
                     in_reply_to=previous_message_id_for_ses,
                     thread_topic=thread_topic,
                     message_id=message_id,
                )
            )
            
            

        # Execute all mail batch tasks concurrently
        results = await asyncio.gather(*tasks, return_exceptions=True)
      
        all_message_ids = []
        errors = []
        recipient_delivery_details = {}

        for email, result in zip(recipients, results):
            if isinstance(result, Exception):
                err_str = str(result)
                errors.append(f"{email}: {err_str}")
                logger.error(f"[EMAIL] FAILED to {email}: {err_str}")
                recipient_delivery_details[email] = {
                    "status": "failed",
                    "error": err_str
                }
                final_result.append({
                    "email": email,
                    "status": "failed",
                    "error": err_str
                })

            elif isinstance(result, list):
                # Handle cases where multiple batches were sent (returning a list of responses)
                message_ids = [
                    r.get("MessageId")
                    for r in result
                    if isinstance(r, dict) and r.get("MessageId")
                ]
                if message_ids:
                    formatted_msg_id = f"<{message_ids[-1]}@{aws_region}.amazonses.com>"
                    logger.debug(f"[THREAD_SAVE] Saving thread record (list case). ticket={ticket_key} email={email} msg_id={formatted_msg_id}")
                    thread_service.save_last_message_id(
                        ticket_key,
                        email,
                        formatted_msg_id
                    )
                    logger.debug(f"[THREAD_SAVE] Thread record saved successfully. ticket={ticket_key} email={email}")
                all_message_ids.extend(message_ids)
                logger.info(f"[EMAIL] SENT to {email} | MessageIds={message_ids}")
                recipient_delivery_details[email] = {
                    "status": "sent",
                    "message_ids": message_ids
                }
                final_result.append({
                    "email": email,
                    "status": "sent",
                    "message_ids": message_ids
                })

            else:
                message_id = result.get("MessageId")
                if message_id:
                    formatted_msg_id = f"<{message_id}@{aws_region}.amazonses.com>"
                    logger.debug(f"[THREAD_SAVE] Saving thread record (single case). ticket={ticket_key} email={email} msg_id={formatted_msg_id}")
                    thread_service.save_last_message_id(
                        ticket_key,
                        email,
                        formatted_msg_id,
                    )
                    logger.debug(f"[THREAD_SAVE] Thread record saved successfully. ticket={ticket_key} email={email}")
                    
                msg_id = result.get("MessageId") if isinstance(result, dict) else None
                if msg_id:
                    all_message_ids.append(msg_id)
                    logger.info(f"[EMAIL] SENT to {email} | MessageId={msg_id}")
                else:
                    logger.warning(f"[EMAIL] SENT to {email} but no MessageId. Result={result}")
                
                recipient_delivery_details[email] = {
                    "status": "sent",
                    "message_id": msg_id
                }
                final_result.append({
                    "email": email,
                    "status": "sent",
                    "message_id": msg_id
                })

        # Record email dispatch log in DynamoDB with 30-day TTL
        status = "failed" if errors and not all_message_ids else "sent"
        logger.info(f"[EMAIL LOG] Writing to '{email_logs_repo.table_name}' | status={status} | ids={all_message_ids} | errors={errors}")
        email_logs_repo.create_log(
            ticket_key=ticket_key or request_title,
            event_type="ACTIVITY_CHANGE",
            subject=subject,
            to_emails=recipients,
            cc_emails=cc_recipients,
            bcc_emails=bcc_recipients,
            status=status,
            message_ids=all_message_ids,
            error="; ".join(errors) if errors else None,
            action_by_user_id=action_by_user_id,
            action_by_email=action_by_email,
            org_id=org_id,
            recipient_delivery_details=recipient_delivery_details,
        )
        logger.info(f"[EMAIL LOG] Done for ticket='{ticket_key}'")

    return final_result



async def notify_comment_mention_async(
    recipients: List[str],
    displayName: str,
    issue_key: str,
    updated_by: str,
    formatted_time: str,
    request_link: str,
    request_title: str,
    metadata: List[dict],
    inline_images: dict = None,
    ticket_attachments: list = None,
    action_by_user_id: str = None,
    action_by_email: str = None,
    org_id: str = None,
):
    """
    Renders and dispatches email notifications for comment mention events (users tagged via @name).

    Flow:
      1. Loads the 'comment_mention.html' template.
      2. Renders the template with comment-specific text and author context.
      3. Verifies if SES_SEND_ACTIVITY_EMAIL is enabled.
      4. Spawns tasks to deliver notifications to all mentioned recipients.
      5. Writes structured log to DynamoDB (starling-email-logs) with 30-day TTL.
    """
    subject = request_title

    # Load template and locate the comment block from metadata changes
    template_str = load_template("comment_mention.html")

    comment_val = ""
    for itm in metadata:
        if itm.get("field") == "comment":
            comment_val = itm.get("comment")

    # Use the convert_adf_to_html formatter to preserve comments structure and support inline images
    from utils.email_formatter import convert_adf_to_html
    comment = convert_adf_to_html(comment_val, ticket_attachments, inline_images)
    
    html_body = render_template(
        template_str,
        {
            "displayName": displayName,
            "userName": updated_by,
            "issue_key": issue_key,
            "comment": comment,
            "request_link": request_link,
            "formatted_time": formatted_time
        }
    )

    tasks = []
    ses_send_activity_email = os.getenv("SES_SEND_ACTIVITY_EMAIL", "0").strip()
    logger.info(f"*******************************************************************************************************")
    logger.info(f"SES_SEND_ACTIVITY_EMAIL {ses_send_activity_email} ")
    
    # Generate threading headers once for all recipients (same issue)
    message_id, thread_topic = _generate_thread_headers(issue_key)
    
    final_result = []
    if ses_send_activity_email in ("1", "true", "True"):
        for email in recipients:
            previous_message_id = thread_service.get_last_message_id(
              issue_key,
              email,
            )
            # Format with angle brackets ONLY for SES sending (RFC 2822 format)
            # but log the raw version for debugging
            previous_message_id_for_ses = f"<{previous_message_id}>" if previous_message_id else None
            logger.info(f"[THREADING] Issue={issue_key} | Recipient={email} | PreviousMessageId={previous_message_id} | NewMessageId={message_id}")
            tasks.append(send_email_async(
                  [email],
                  subject,
                  html_body,
                  inline_images=inline_images,
                  references=previous_message_id_for_ses,
                  in_reply_to=previous_message_id_for_ses,
                  thread_topic=thread_topic,
                  message_id=message_id,
            )
           )

        # Run tasks concurrently in the background
        results = await asyncio.gather(*tasks, return_exceptions=True)
      
        all_message_ids = []
        errors = []
        recipient_delivery_details = {}
        for email, result in zip(recipients, results):
            if isinstance(result, Exception):
                err_str = str(result)
                errors.append(f"{email}: {err_str}")
                recipient_delivery_details[email] = {
                    "status": "failed",
                    "error": err_str
                }
                final_result.append({
                    "email": email,
                    "status": "failed",
                    "error": err_str
                })
            else:
                message_id = result.get("MessageId")
                if message_id:
                    formatted_msg_id = f"<{message_id}@{aws_region}.amazonses.com>"
                    logger.debug(f"[THREAD_SAVE] Saving thread record (issue case). issue={issue_key} email={email} msg_id={formatted_msg_id}")
                    thread_service.save_last_message_id(
                        issue_key,
                        email,
                        formatted_msg_id,
                    )
                    logger.debug(f"[THREAD_SAVE] Thread record saved successfully. issue={issue_key} email={email}")
                msg_id = result.get("MessageId") if isinstance(result, dict) else None
                if msg_id:
                    all_message_ids.append(msg_id)
                recipient_delivery_details[email] = {
                    "status": "sent",
                    "message_id": msg_id
                }
                final_result.append({
                    "email": email,
                    "status": "sent",
                    "message_id": msg_id
                })

        # Record email mention dispatch log in DynamoDB with 30-day TTL
        status = "failed" if errors and not all_message_ids else "sent"
        email_logs_repo.create_log(
            ticket_key=issue_key or request_title,
            event_type="COMMENT_MENTION",
            subject=subject,
            to_emails=recipients,
            cc_emails=[],
            bcc_emails=[],
            status=status,
            message_ids=all_message_ids,
            error="; ".join(errors) if errors else None,
            action_by_user_id=action_by_user_id,
            action_by_email=action_by_email,
            org_id=org_id,
            recipient_delivery_details=recipient_delivery_details,
        )

    return final_result

