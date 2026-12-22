import asyncio
import html
import json
import os
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import boto3
from boto3.dynamodb.conditions import Key

from config.constants import (
    ACCOUNT_TYPE_AGENT,
    ACCOUNT_TYPE_CUSTOMER,
    INTERNAL_PRIORITY_CUSTOM_FIELD,
    PRODUCT_L1_CUSTOM_FIELD,
    ORGANIZATIONS_CUSTOM_FIELD,
    INTERNAL_CC_CUSTOM_FIELD,
    PENDING_ONLINE_TRAINING_APPROVAL,
)

from services.dynamo_db_service import DynamoDbService
from services.email_template_service import RemoveImagesParser
from services.notification_service import notify_activity_change_async, notify_comment_mention_async
from features.notifications.services.ticket_publisher import publish_ticket_activity_notifications

from utils.logger import logger
from utils.jira_client import extract_description_text, get_jira_client
from utils.email_formatter import convert_adf_to_html, extract_media_ids_from_adf, is_image_attachment


def normalize_unique_emails(emails: Any) -> List[str]:
    """
    Normalizes (strip, lower) and deduplicates email addresses while preserving order.
    Guards against None, non-string, or empty values.
    """
    if not emails:
        return []
    if isinstance(emails, str):
        emails = [e.strip() for e in emails.split(",") if e and e.strip()]
    seen = set()
    out = []
    for e in emails:
        if not e or not isinstance(e, str):
            continue
        clean = e.strip().lower()
        if clean and clean not in seen:
            seen.add(clean)
            out.append(clean)
    return out


def exclude_user_email(emails: List[str], user_email: Optional[str]) -> List[str]:
    """
    Safely filters out user_email from an email list, guarding against None or invalid strings.
    """
    if not user_email or not isinstance(user_email, str):
        return [e for e in (emails or []) if e and isinstance(e, str)]
    target = user_email.strip().lower()
    return [e for e in (emails or []) if e and isinstance(e, str) and e.strip().lower() != target]


def check_is_assignee(user_email: Optional[str], assignee_emails: List[str]) -> bool:
    """
    Safely checks if user_email matches any email in assignee_emails.
    """
    if not user_email or not isinstance(user_email, str):
        return False
    target = user_email.strip().lower()
    return any(a and isinstance(a, str) and a.strip().lower() == target for a in (assignee_emails or []))


async def log_comment_activity(
    activity_logger: "ActivityLogger",
    *,
    ticket_id: str,
    session_data: Dict[str, Any],
    adf_body: Dict[str, Any],
    public: bool,
    mentions: List[str],
    filenames: Optional[str] = None,
    extra_metadata: Optional[Dict[str, Any]] = None,
    skip_email: bool = False,
):
    summary = extract_description_text(adf_body)
    if filenames:
        summary = f"{summary} with file {filenames}"
    metadata = {
        "field": "comment",
        "from": session_data.get("displayName"),
        "comment": adf_body,
        "public": public,
        "summary": summary,
        "mentions": mentions,
    }
    if extra_metadata:
        metadata.update(extra_metadata)
    return await activity_logger.log(
        ticket_id=ticket_id,
        session_data=session_data,
        action="COMMENT_TICKET",
        metadata=[metadata],
        skip_email=skip_email,
    )


class ActivityLogger:
    def __init__(self):
        self.table_name = os.getenv("DYNAMODB_TICKET_ACTIVITY_TABLE")
        self.starling_jsm_agents = os.getenv("DYNAMODB_STARLING_JSM_AGENTS_TABLE")

        self.dynamodb = boto3.resource(
            "dynamodb",
            region_name=os.getenv("AWS_REGION"),
            aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
            aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY"),
        )

        self.table = self.dynamodb.Table(self.table_name)
        self.table_starling_jsm_agents = self.dynamodb.Table(self.starling_jsm_agents)


    def get_user_by_account_id(self, account_id: str) -> Optional[Dict[str, Any]]:
            """
            Fetch a user row from DynamoDB using accountId.

            Args:
                account_id (str): Jira account ID

            Returns:
                dict | None: User item if found, otherwise None
            """
            try:
                response = self.table_starling_jsm_agents.get_item(
                    Key={
                        "accountId": account_id
                    }
                )

                return response.get("Item")

            except Exception as e:
                print(f"Error fetching user by accountId: {str(e)}")
                return None
        
    # 🔹 Log activity and trigger associated email notifications
    async def log(
        self,
        ticket_id: str,
        session_data: dict,
        action: str,
        metadata: dict = None,
        internal_cc_recipients: list = None,
        email_list_recipients: list = None,
        skip_email: bool = False
    ):
        """
        Logs a ticket activity to DynamoDB and automatically triggers email notifications.
        
        Flow:
          1. Generates a unique activity ID and parses comment HTML metadata to clean image tags.
          2. Constructs the activity log payload containing details of the action and author.
          3. Saves the record to the DynamoDB Ticket Activity table.
          4. Invokes the email notification dispatch flow (send_email_notification).
        """
        try:
            activity_id = str(uuid.uuid4())
            timestamp = datetime.now(timezone.utc).isoformat()
            username = session_data.get("displayName")
            copy_metadata = []
            # Pre-process metadata changes (preserving raw comment body for later email rendering)
            for itm in metadata:
                new_itm = itm.copy()

                if new_itm.get("field") == "comment":
                    comment_val = new_itm.get("comment") or ""
                    new_itm["comment"] = comment_val

                copy_metadata.append(new_itm)

            # Construct DynamoDB ticket activity log record
            item = {
                "ticket_id": ticket_id,      # Partition key
                "timestamp": timestamp,      # Sort key
                "activity_id": activity_id,
                "username": username,
                "action": action,
                "metadata": copy_metadata or {}
            }
            
            # Store author's email if available in active session
            if "email" in session_data:
                item["email"] = session_data.get("email")

            # Save activity log record to DynamoDB
            self.table.put_item(Item=item)

            item["internal_cc_recipients"] = internal_cc_recipients
            item["email_list_recipients"] = email_list_recipients
            
            # Dispatch email notifications to relevant recipients (runs asynchronously under the hood)
            if skip_email:
                logger.info(f"SKIPPING EMAIL: ticket={ticket_id}, action={action}, skip_email={skip_email}")
            else:
                try:
                    logger.info(f"send_email_notification() triggered asynchronously: ticket={ticket_id}, action={action}")
                    asyncio.create_task(
                        self.send_email_notification(
                            ticket_id=ticket_id,
                            item=item,
                            session_data=session_data
                        )
                    )
                except Exception as email_err:
                    logger.error(f"Email notification dispatch failed for {ticket_id}: {str(email_err)}", exc_info=True)
                    # Don't re-raise - ticket already created, email failure shouldn't break response
    
            return {
                "activity_id": activity_id,
                "ticket_id": ticket_id,
                "username": username,
                "action": action,
                "timestamp": timestamp,
                "metadata": metadata or {}
            }

        except Exception as e:
            logger.error(
                "Activity logging failed. ticket=%s action=%s error_type=%s",
                ticket_id, action, type(e).__name__,
            )
            raise Exception("Activity logging failed") from e
    
    

    async def extract_user_emails(self, jira_ticket: Dict, metadata:Dict, internal_cc_recipients:list[Dict], email_list_recipients:list[str] = None) -> List[str]:
        """
        Extract all recipient emails (reporter, assignee, watchers)
        and return as a flat list
        """

        if not jira_ticket:
            return [], [], [], [], [], [], []
        
        jira_client = get_jira_client()
        
        UpdatedWatchersEmails = []
        mentionUserRecipientsList = []
        internalCcRecipientsEmails = []
        emailListRecipientsEmails = []

        if internal_cc_recipients:
            for internal_cc_recipient in internal_cc_recipients:
                accountId = internal_cc_recipient.get("accountId")
                int_cc_user_info = self.get_user_by_account_id(accountId)
                if int_cc_user_info:
                    int_cc_email = int_cc_user_info.get("email");
                    displayName = int_cc_user_info.get("displayName");
                    internalCcRecipientsEmails.append(int_cc_email)
                else:
                    logger.error(f"Activity Notification: Email not exists for internal cc {accountId}")

        internalCcRecipientsEmails = list(set(internalCcRecipientsEmails))

        # Extract email list recipients (comma-separated string to array)
        if email_list_recipients:
            if isinstance(email_list_recipients, str):
                emailListRecipientsEmails = [e.strip().lower() for e in email_list_recipients.split(",") if e and e.strip()]
            elif isinstance(email_list_recipients, list):
                emailListRecipientsEmails = email_list_recipients
            emailListRecipientsEmails = list(set(emailListRecipientsEmails))


        for item in metadata:
            field = item.get("field")
            if field == 'Watchers':
                start_vl = item.get("start_vl")
                end_vl = item.get("end_vl")
                from_vl = item.get("from")
                to_vl = item.get("to")

                if start_vl != None:
                    watchersId = start_vl
                elif end_vl != None:
                    watchersId = end_vl

                possible_values = [from_vl, to_vl]
                
                for value in possible_values:
                    if value and "@" in str(value):
                        UpdatedWatchersEmails.append(value)
                    elif watchersId:
                        updated_watcher_user = await jira_client.get_user_account_type(watchersId)
                    
                        possible_email = updated_watcher_user.get("emailAddress") or updated_watcher_user.get("displayName")
                        email = possible_email if "@" in str(possible_email) else None
                        if email is not None:
                            UpdatedWatchersEmails.append(email)
            elif field == 'comment':
                mention_user_ids = item.get("mentions")
                emailAddress = None
                if mention_user_ids:
                    for mention_user_id in mention_user_ids:
                        #type to fetch form agent dynamodb
                        mention_user_info = self.get_user_by_account_id(mention_user_id)
                        
                        if mention_user_info:
                            emailAddress = mention_user_info.get("email")
                            displayName = mention_user_info.get("displayName")

                            if emailAddress == None:
                                #try to fetch form jira 
                                mention_user_info = await jira_client.get_user_account_type(mention_user_id)
                                emailAddress = mention_user_info.get("emailAddress")
                                displayName = mention_user_info.get("displayName")
                        
                        
                        #if email address exists then store in list
                        if emailAddress != None:
                            mentionUserRecipientsList.append({"displayName": displayName, "email": emailAddress})

        reporterAccountId = jira_ticket.get("reporterAccountId")
        assigneeAccountId = jira_ticket.get("assigneeAccountId")
        watchers = jira_ticket.get("watchers") or []

        watchersEmails = [
            watcher.get("emailAddress") or watcher.get("displayName")
            for watcher in watchers
            if "@" in str(watcher.get("emailAddress") or watcher.get("displayName", ""))
        ]
        
        watcher_account_ids = [
            w.get("accountId")
            for w in watchers
            if w.get("accountId")
        ]

        reportersEmails = []
        assigneeEmails = []
        
        # report can be agent or customer both so check in dynamodb and jira account both
        if reporterAccountId:
            reporter_agent_info = self.get_user_by_account_id(reporterAccountId)
            if reporter_agent_info and reporter_agent_info.get("email"):
                reportersEmails.append(reporter_agent_info.get("email"))
            else:
                reporter_account_info = await jira_client.get_user_account_type(reporterAccountId)
                if reporter_account_info:
                    reporterEmail = reporter_account_info.get("emailAddress") or reporter_account_info.get("displayName")
                    if reporterEmail:
                        reportersEmails.append(reporterEmail)
        
        if assigneeAccountId:
            assignee_account_info = self.get_user_by_account_id(assigneeAccountId)
            if assignee_account_info:
                assigneeEmails.append(assignee_account_info.get("email"))
            else:
                logger.error(f"Activity Notification: Assignee not found for accountId {assigneeAccountId}")
        
        
        for watcherAccountId in watcher_account_ids:
            watcher_account_info = self.get_user_by_account_id(watcherAccountId)
            if watcher_account_info:
                watchersEmails.append(watcher_account_info.get("email"))
            else:
                logger.error(f"Activity Notification: Watcher not found for accountId {watcherAccountId}")

        return reportersEmails, assigneeEmails, watchersEmails, UpdatedWatchersEmails, mentionUserRecipientsList, internalCcRecipientsEmails, emailListRecipientsEmails

    async def send_email_notification(self, ticket_id=str, item=None, session_data=dict, internal_cc_recipients=list[dict], email_list_recipients: list = None):
        """
        Determines recipients and dispatches async email notifications for a ticket activity.

        Recipients are determined based on:
          - The active user's account type (Agent vs Customer).
          - The field that was modified (e.g. comment, status, file, priority).
          - The privacy configuration of the action (public vs private comment).

        Recipients lists:
          - recipients (TO): Primary audience (e.g. reporter or assignee).
          - cc_recipients (CC): Watchers.
          - bcc_recipients (BCC): Assignee, internal CCs, or all agents.
        """
        jira_client = get_jira_client()
        dynamoDbService = DynamoDbService()
        logger.info(f"~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~")
        logger.info(f"item {item}")

        if jira_client:
            # 1. Fetch current ticket details from Jira to resolve roles and participants
            jira_ticket = await jira_client.get_ticket_full_details(ticket_id)
            jiraTicketkey = jira_ticket.get("key") if jira_ticket else ticket_id

            if not jira_ticket:
                logger.warning(f"Could not fetch ticket details for {ticket_id} during notification. Using ID as fallback.")
            else:
                logger.info(f"jira_ticket {jira_ticket}")
                metadata = item.get("metadata", {})
                inline_images = {}
                ticket_attachments = jira_ticket.get("attachments") or []

                # Convert ADF comment metadata to styled HTML and download inline images
                if isinstance(metadata, list):
                    for m in metadata:
                        if m.get("field") in ("comment", "description"):
                            comment_val = m.get("comment") or m.get("description_adf")
                            if comment_val:
                                referenced_media_ids = extract_media_ids_from_adf(comment_val)
                                if referenced_media_ids:
                                    # Real-time fetch directly from /issue/{id} to bypass JQL search delay for new attachments
                                    try:
                                        realtime_resp = await jira_client._make_request("GET", f"/rest/api/3/issue/{ticket_id}", params={"fields": "attachment"})
                                        if isinstance(realtime_resp, dict) and "fields" in realtime_resp:
                                            raw_atts = realtime_resp["fields"].get("attachment") or []
                                            attachment_tasks = [jira_client.get_media_id_from_attachment(a.get("id")) for a in raw_atts]
                                            media_ids = await asyncio.gather(*attachment_tasks, return_exceptions=True)
                                            ticket_attachments = []
                                            for idx, a in enumerate(raw_atts):
                                                m_id = media_ids[idx]
                                                if isinstance(m_id, Exception) or not m_id:
                                                    m_id = None
                                                ticket_attachments.append({
                                                    "id": a.get("id"),
                                                    "mediaId": m_id,
                                                    "filename": a.get("filename"),
                                                    "content": a.get("content"),
                                                    "size": a.get("size"),
                                                    "mimeType": a.get("mimeType")
                                                })
                                    except Exception as ex:
                                        logger.error(f"Failed to fetch real-time attachments for {ticket_id}: {ex}")

                                download_tasks = []
                                attachment_info_list = []
                                for media_id in referenced_media_ids:
                                    for att in ticket_attachments:
                                        att_media_id = att.get("mediaId")
                                        if att_media_id and str(att_media_id).lower() == str(media_id).lower():
                                            if is_image_attachment(att):
                                                att_id = att.get("id")
                                                filename = att.get("filename") or "image.png"
                                                download_tasks.append(jira_client.get_attachment_content(att_id))
                                                attachment_info_list.append((att_id, filename))
                                            break
                                if download_tasks:
                                    download_results = await asyncio.gather(*download_tasks, return_exceptions=True)
                                    for (att_id, filename), result in zip(attachment_info_list, download_results):
                                        if isinstance(result, tuple) and result[0] is not None:
                                            img_data, http_mime_type = result
                                            
                                            # Resolve actual MIME type from ticket_attachments or guess it
                                            actual_mime = http_mime_type
                                            for att in ticket_attachments:
                                                if str(att.get("id")) == str(att_id):
                                                    if att.get("mimeType"):
                                                        actual_mime = att.get("mimeType")
                                                    break
                                            
                                            # Fallback to guessing if generic octet-stream
                                            if not actual_mime or actual_mime == "application/octet-stream":
                                                import mimetypes
                                                guessed_type, _ = mimetypes.guess_type(filename)
                                                if guessed_type:
                                                    actual_mime = guessed_type
                                            
                                            cid = f"inline_img_{att_id}"
                                            inline_images[cid] = (img_data, actual_mime, filename)
                                        else:
                                            logger.error(f"Failed to download inline image attachment {att_id}: {result}")
                                
                                rendered_html = convert_adf_to_html(comment_val, ticket_attachments, inline_images)
                                m["summary"] = rendered_html

                # 2. Build activity summary string from metadata updates
                action = item.get("action")
                if action == "TRAINING_REQUEST_CREATED":
                    product_name = str(jira_ticket.get("trainingProduct") or "").strip()
                    ticket_status = str(jira_ticket.get("status") or "").strip()
                    training_summary_items = [
                        f"<li>Online Training requested for {html.escape(product_name)}</li>"
                        if product_name
                        else "<li>Online Training Request created</li>"
                    ]
                    if ticket_status:
                        training_summary_items.append(f"<li>Status: {html.escape(ticket_status)}</li>")
                    summary = f"<ul>{''.join(training_summary_items)}</ul>"
                elif isinstance(metadata, list):
                    has_comment = any(m.get("field") in ("comment", "description") for m in metadata)
                    if has_comment and len(metadata) == 1:
                        summary = metadata[0].get("summary", "")
                    else:
                        summary_items = [
                            f"<li>{m.get('summary')}</li>"
                            for m in metadata
                            if m.get("summary")
                        ]
                        summary = f"<ul>{''.join(summary_items)}</ul>" if summary_items else "New Activity"
                else:
                    summary = metadata.get("summary", "New Activity")
                
                metadata = item.get("metadata")

                # Resolve internal CC recipients list
                internal_cc_recipients = item.get("internal_cc_recipients")
                if internal_cc_recipients == None:
                    internal_cc_recipients = jira_ticket.get("internalCc")

                # Resolve email list recipients
                email_list_recipients = item.get("email_list_recipients")
                if email_list_recipients == None:
                    email_list_recipients = jira_ticket.get("emailList")
                
                updated_by = item.get("username", "Unknown User")
                timestamp = item.get("timestamp")
                # `item` is rebound by the per-field loop below; keep the activity record.
                activity_record = item
                dt = datetime.fromisoformat(timestamp) if timestamp else datetime.now(timezone.utc)
                formatted_time = dt.strftime("%d %b %Y, %I:%M %p")
                frontend_url = os.environ.get("FRONTEND_URL", "")
                request_link = f"{frontend_url}/tickets/{jiraTicketkey}"
                ticket_summary = jira_ticket.get("summary", "")
                request_title = f"{jiraTicketkey} - {ticket_summary}" if ticket_summary else f"{jiraTicketkey}"

                # 3. Determine active user account type (AGENT vs CUSTOMER) and organization
                action_by_user_id = session_data.get("accountId") or session_data.get("id") or item.get("authorAccountId")
                action_by_email = session_data.get("email")
                user_email = action_by_email

                accountType = session_data.get("accountType")
                account_id = session_data.get("accountId") or action_by_user_id

                if (not accountType or not account_id) and user_email:
                    user_data = await jira_client.get_user_account_type(user_email)
                    accountType = accountType or user_data.get("accountType")
                    account_id = account_id or user_data.get("accountId")

                is_customer_account = accountType == ACCOUNT_TYPE_CUSTOMER
                orgs_result = await jira_client.get_user_organizations(account_id) if account_id else {}
                organizations = orgs_result.get("values", []) if isinstance(orgs_result, dict) else []
                org_name = organizations[0].get("name") if organizations else None
                

                # Resolve org_id (if organizations list exists in ticket details)
                org_id = None
                orgs = jira_ticket.get("organizations")
                if orgs and isinstance(orgs, list):
                    org_id = orgs[0].get("id") or orgs[0].get("name")
                elif isinstance(orgs, dict):
                    org_id = orgs.get("id") or orgs.get("name")

                # 4. Handle initial creation: Notify all JSM agents with the 'CAE' role via BCC
                recipients_all = []
                cc_all = []
                bcc_all = []
                if action == 'CREATED_TICKET':
                    all_agents = await dynamoDbService.get_all_agents()
                    ticket_l1_id = jira_ticket.get("productL1Id")
                    ticket_l2_id = jira_ticket.get("productL2Id")
                    for agent in all_agents:
                        email = agent.get("email")
                        # Only notify users whose Email preference is same as customer query
                        preferences = agent.get("notificationPreferences", [])
                        if not preferences:
                            continue
                        for preference in preferences:
                            pref_l1 = preference.get("l1Id")
                            if pref_l1 != ticket_l1_id:
                                continue
                            # Customer selected only L1
                            if not ticket_l2_id:
                                bcc_all.append(email)
                                break
                            if preference.get("allL2", False):
                                bcc_all.append(email)
                                break
                            selected_l2s = preference.get("l2Ids", [])
                            if ticket_l2_id in selected_l2s:
                                bcc_all.append(email)
                                break

                # 5. Extract specific participant email lists from the ticket
                reportersEmails, assigneeEmails, watchersEmails, UpdatedWatchersEmails, mentionUserRecipientsList, internalCcRecipientsEmails, emailListRecipientsEmails = await self.extract_user_emails(jira_ticket, metadata, internal_cc_recipients, email_list_recipients)
                logger.info(f"reportersEmails {reportersEmails}")
                logger.info(f"assigneeEmails {assigneeEmails}")
                logger.info(f"watchersEmails {watchersEmails}")
                logger.info(f"UpdatedWatchersEmails {UpdatedWatchersEmails}")
                logger.info(f"mentionUserRecipientsList {mentionUserRecipientsList}")
                logger.info(f"internalCcRecipientsEmails {internalCcRecipientsEmails}")
                logger.info(f"emailListRecipientsEmails {emailListRecipientsEmails}")
    


                # Pre-compute assignee state and filtered internal CC list for recipient routing
                is_assignee = check_is_assignee(user_email, assigneeEmails)
                other_internal_ccs = exclude_user_email(internalCcRecipientsEmails, user_email)

                # 6. Apply logic matrix based on field changes to populate recipients
                if action == 'TRAINING_REQUEST_CREATED':
                    from features.jira.services.training_service import get_online_bu_approval_users
                    recipients_all.extend(list(reportersEmails))
                    bcc_all.extend(get_online_bu_approval_users())

                for item in metadata:
                    fieldName = item.get("field") 
                   
                    # Skip per-field recipient logic for CREATED_TICKET / TRAINING_REQUEST_CREATED —
                    # recipients were already populated above.
                    if action in ('CREATED_TICKET', 'TRAINING_REQUEST_CREATED'):
                        continue

                    # Per-field temporary lists (reset per metadata item)
                    recipients = []
                    cc_recipients = []
                    bcc_recipients = []

                    # Case A: File upload / attachments
                    if fieldName == "file":
                        if item.get("source") == "creation_or_comment":
                            # File was uploaded as part of ticket creation or a comment;
                            # the creation/comment activity handles the notification.
                            continue
                        if accountType == ACCOUNT_TYPE_CUSTOMER:
                            # Customer uploaded file: notify reporter, assignee, internal CCs, and watchers (excluding the uploader themselves)
                            recipients = exclude_user_email(reportersEmails + assigneeEmails + internalCcRecipientsEmails + watchersEmails + emailListRecipientsEmails, user_email)
                        else:
                            # Agent uploaded file: notify reporter; CC watchers; BCC assignee, internal CCs, and self
                            bcc_recipients = assigneeEmails + internalCcRecipientsEmails + ([user_email] if user_email else []) + emailListRecipientsEmails
                            cc_recipients = watchersEmails
                            recipients = reportersEmails

                    # Case B: Priority changed
                    elif fieldName == "priority":
                        if accountType == ACCOUNT_TYPE_CUSTOMER:
                            # Customer changes priority: TO Assignee, Internal CC, Watcher, Email List
                            recipients = exclude_user_email(assigneeEmails + internalCcRecipientsEmails + watchersEmails + emailListRecipientsEmails, user_email)
                        elif is_assignee:
                            # Assignee changes priority: TO Reporter, Watcher, Internal CC, Email List
                            recipients = reportersEmails + watchersEmails + internalCcRecipientsEmails + emailListRecipientsEmails
                        else:
                            # Internal CC/Other agent changes priority: TO Reporter, Assignee, Watcher, Other Internal CC, Email List
                            recipients = reportersEmails + assigneeEmails + watchersEmails + other_internal_ccs + emailListRecipientsEmails

                    # Case B2: Internal Priority changed
                    elif fieldName == INTERNAL_PRIORITY_CUSTOM_FIELD or fieldName == "internal_priority":
                        if is_assignee:
                            # Assignee changes Internal priority: TO Internal CC, Email List
                            recipients = internalCcRecipientsEmails + emailListRecipientsEmails
                        else:
                            # Internal CC/Other agent changes Internal priority: TO Assignee, Other Internal CC, Email List
                            recipients = assigneeEmails + other_internal_ccs + emailListRecipientsEmails

                    # Case B3: Product L1 or Product L2 changed
                    elif fieldName == PRODUCT_L1_CUSTOM_FIELD or fieldName in ("Product L1", "Product L2", "productL1", "productL2"):
                        if is_assignee:
                            # Assignee changes Product L1/L2: TO Reporter, Watcher, Internal CC, Email List
                            recipients = reportersEmails + watchersEmails + internalCcRecipientsEmails + emailListRecipientsEmails
                        else:
                            # Internal CC / Other agent changes Product L1/L2: TO Reporter, Assignee, Watcher, Other Internal CC, Email List
                            recipients = exclude_user_email(reportersEmails + assigneeEmails + watchersEmails + other_internal_ccs + emailListRecipientsEmails, user_email)

                    # Case C: Ticket status changed
                    elif fieldName == "status":
                        if accountType == ACCOUNT_TYPE_AGENT:
                            # Agent changed status: TO reporter, CC watchers, BCC assignee & internal CCs (excluding the updating user)
                            cc_recipients = watchersEmails
                            bcc_pool = assigneeEmails + internalCcRecipientsEmails + emailListRecipientsEmails
                            bcc_recipients = exclude_user_email(bcc_pool, user_email)
                        recipients = list(reportersEmails)
                        target_status = (item.get("to") or "").strip().lower()
                        if target_status == PENDING_ONLINE_TRAINING_APPROVAL:
                            from features.jira.services.training_service import get_online_bu_approval_users
                            bcc_recipients = list(bcc_recipients) + exclude_user_email(
                                get_online_bu_approval_users(), user_email
                            )

                    # Case D: Description changed
                    elif fieldName == "description":
                        recipients = reportersEmails + watchersEmails + emailListRecipientsEmails

                    # Case E: Summary changed
                    elif fieldName == "summary":
                        recipients = reportersEmails + watchersEmails + emailListRecipientsEmails

                    # Case F: Assignee changed
                    elif fieldName == "assignee":
                        # Notify only the new assignee, and add internal CCs to CC
                        recipients = assigneeEmails
                        cc_recipients = internalCcRecipientsEmails + emailListRecipientsEmails

                    # Case G: Watchers list updated
                    elif fieldName == "Watchers":
                        # Notify the assignee, email list, and the newly added/removed watchers
                        recipients = UpdatedWatchersEmails + assigneeEmails + emailListRecipientsEmails

                    elif fieldName == "Email List":
                        recipients = normalize_unique_emails(item.get("end_vl"))
                        if is_assignee:
                            recipients = exclude_user_email(recipients, user_email)
                        else:
                            recipients += assigneeEmails

                    # Case H: Comment added or modified
                    elif fieldName == "comment":
                        public = item.get("public")
                        if accountType == ACCOUNT_TYPE_CUSTOMER:
                            # Customer comment: TO Assignee, Reporter, Watchers, Internal CCs, Email List (excluding commenter)
                            recipients = exclude_user_email(assigneeEmails + reportersEmails + watchersEmails + internalCcRecipientsEmails + emailListRecipientsEmails, user_email)
                        else:
                            # Agent comment
                            if public:
                                # Public Agent comment: TO Reporter, CC Watchers, BCC Assignee, Internal CCs, Updater self, Email List
                                recipients = reportersEmails
                                cc_recipients = watchersEmails
                                bcc_recipients = assigneeEmails + internalCcRecipientsEmails + emailListRecipientsEmails + ([user_email] if user_email else [])
                            else:
                                # Private Agent comment (Internal Note): TO Assignee, BCC Internal CCs, Email List
                                recipients = assigneeEmails
                                bcc_recipients = internalCcRecipientsEmails + emailListRecipientsEmails
                    else:
                        # Fallback for any other custom fields or updates (like Product L1, Product L2)
                        # excluding the virtual "Ticket" field used during ticket creation
                        if fieldName != "Ticket":
                            recipients = reportersEmails + watchersEmails + emailListRecipientsEmails

                    # Extend cumulative lists with per-field results
                    recipients_all.extend(recipients)
                    cc_all.extend(cc_recipients)
                    bcc_all.extend(bcc_recipients)

                # Normalize (strip, lower) and deduplicate cumulative recipients, cc, and bcc while preserving order
                recipients = normalize_unique_emails(recipients_all)
                cc_recipients = normalize_unique_emails(cc_all)
                bcc_recipients = normalize_unique_emails(bcc_all)

                # Mirror the event into the in-app "What's New" feed of everyone emailed about it
                await publish_ticket_activity_notifications(
                    item=activity_record,
                    jira_ticket=jira_ticket,
                    ticket_key=jiraTicketkey,
                    recipients=recipients + cc_recipients + bcc_recipients,
                    mention_emails=[m.get("email") for m in mentionUserRecipientsList if isinstance(m, dict)],
                    actor_email=user_email,
                )

                # Guard: AWS SES requires at least one 'To' address. If 'recipients' is empty but BCC exists,
                # shift the first BCC address to the 'To' list.
                if not recipients and bcc_recipients:
                    recipients.append(bcc_recipients[0])
                    bcc_recipients = bcc_recipients[1:]
                
                logger.info(f"Email Notification: Ticket Id={ticket_id}, activity={action}, recipients={recipients}, cc_recipients={cc_recipients}, bcc_recipients={bcc_recipients}")

                subject_prefix = self.determine_activity_title(action, metadata)

                # 7. Asynchronously trigger standard change notifications in the background
                if recipients or bcc_recipients:
                    asyncio.create_task(
                        notify_activity_change_async(
                            recipients,
                            summary,
                            updated_by,
                            is_customer_account,
                            org_name,
                            formatted_time,
                            request_link,
                            request_title,
                            bcc_recipients,
                            cc_recipients,
                            ticket_key=jiraTicketkey,
                            ticket_summary=ticket_summary,
                            inline_images=inline_images,
                            action_by_user_id=action_by_user_id,
                            action_by_email=action_by_email,
                            org_id=org_id,
                            subject_prefix=subject_prefix,
                        )
                    )

                # 8. Asynchronously trigger comment mention notifications to tagged users
                if mentionUserRecipientsList:
                    logger.info(f"Mention Notification: Ticket Id={ticket_id}, mentions={mentionUserRecipientsList}")
                    for mrl in mentionUserRecipientsList:
                        mention_recipients = [mrl.get("email")]
                        displayName = mrl.get("displayName")
                        
                        asyncio.create_task(
                            notify_comment_mention_async(
                                mention_recipients,
                                displayName,
                                ticket_id,
                                updated_by,
                                formatted_time,
                                request_link,
                                request_title,
                                metadata,
                                inline_images=inline_images,
                                ticket_attachments=ticket_attachments,
                                action_by_user_id=action_by_user_id,
                                action_by_email=action_by_email,
                                org_id=org_id,
                            )
                        )


    # 🔹 Fetch by ticket
    def get_by_ticket(self, ticket_id: str):
        response = self.table.query(
            KeyConditionExpression=Key("ticket_id").eq(ticket_id),
            ScanIndexForward=False  # DESC order
        )

        items = response.get("Items", [])
        return [self._row_to_dict(item) for item in items]

    
    # 🔹 Helper
    def _row_to_dict(self, item):
        return {
            "activity_id": item.get("activity_id"),
            "ticket_id": item.get("ticket_id"),
            "username": item.get("username"),
            "email": item.get("email"),
            "action": item.get("action"),
            "timestamp": item.get("timestamp"),
            "metadata": item.get("metadata", {}),
            "last_seen_at": item.get("last_seen_at")
        }
    
    def format_changes(self, changes):
        result = []

        for c in changes:
            field = c['field']
            from_lbl = c.get('from_lbl')
            to_lbl = c.get('to_lbl')
            start_vl = c.get("from")
            end_vl = c.get("to")

            # Field label mapping
            if field == PRODUCT_L1_CUSTOM_FIELD:
                field_lbl = "Product L1"
            elif field == INTERNAL_PRIORITY_CUSTOM_FIELD:
                field_lbl = "Internal Priority"
            elif field == "Watchers":
                field_lbl = "Watchers"
            else:
                field_lbl = field.title()

            # ✅ Watchers handling
            if field == "Watchers":
                # Convert set/list → string
                def format_names(val):
                    if isinstance(val, (set, list)):
                        valid_names = [str(v) for v in val if v is not None]
                        return ", ".join(sorted(valid_names))
                    return val

                from_str = format_names(from_lbl)
                to_str = format_names(to_lbl)

                if from_str and not to_str:
                    summary = f"{field_lbl} removed: {from_str}"
                elif to_str and not from_str:
                    summary = f"{field_lbl} added: {to_str}"
                elif from_str and to_str:
                    summary = f"{field_lbl} updated: added {to_str}, removed {from_str}"
                else:
                    continue  # skip empty

            else:
                to_lbl = to_lbl or 'None'

                if from_lbl and to_lbl and from_lbl != 'Unassigned':
                    if field == 'assignee':
                        summary = f"Request Assigned from '{from_lbl}' to '{to_lbl}'"
                    else:
                        summary = f"{field_lbl} changed from '{from_lbl}' to '{to_lbl}'"
                else:
                    if field == 'assignee':
                        summary = f"Request Assigned to '{to_lbl}'"
                    else:
                        summary = f"{field_lbl} changed to '{to_lbl}'"

            item_dict = {
                "field": field,
                "from": from_lbl,
                "to": to_lbl,
                "start_vl" : start_vl,
                "end_vl": end_vl,
                "summary": summary
            }
            if c.get("description_adf"):
                item_dict["description_adf"] = c.get("description_adf")
            result.append(item_dict)

        return result

    def determine_activity_title(self, action: str, metadata: Any) -> str:
        """
        Determines an informative activity title (subject prefix) based on action and metadata fields.
        """
        if action == "TRAINING_REQUEST_CREATED":
            return "Online Training Request Created"
        elif action in ("CREATED_TICKET", "EVAL_REQUEST_CREATED"):
            return "Ticket Created"
        elif action == "FILE_UPLOAD":
            return "Attachment Uploaded"
        elif action == "GTC_FILE_UPLOAD":
            return "GTC Attachment Uploaded"
        elif action == "GTC_FILE_VIEW":
            return "GTC Attachment Viewed"
        elif action in ("GTC_FILE_DOWNLOAD", "GTC_ATTACHMENT_DOWNLOADED", "GTC_ATTACHMENTS_DOWNLOADED_ALL"):
            return "GTC Attachment Downloaded"
        elif action == "GTC_FILE_DELETE":
            return "GTC Attachment Deleted"
        elif action == "FILE_DELETE":
            return "Attachment Deleted"
        elif action == "TRANSITION_ISSUE":
            return "Status Changed"

        fields = []
        if isinstance(metadata, list):
            fields = [m.get("field") for m in metadata if isinstance(m, dict) and m.get("field")]
        elif isinstance(metadata, dict) and metadata.get("field"):
            fields = [metadata.get("field")]

        if not fields:
            return "Activity Updated"

        if any(f == "file" for f in fields):
            return "Attachment Uploaded"

        if all(f in ("comment", "comment_edit") for f in fields):
            is_internal = False
            if isinstance(metadata, list):
                is_internal = any(m.get("public") is False for m in metadata if isinstance(m, dict) and m.get("field") in ("comment", "comment_edit"))
            elif isinstance(metadata, dict):
                is_internal = metadata.get("public") is False

            is_edit = (
                action in ("COMMENT_EDIT", "EDIT_COMMENT", "UPDATE_COMMENT", "COMMENT_UPDATED", "EDITED_COMMENT") or
                any(f == "comment_edit" for f in fields) or
                (isinstance(metadata, list) and any(isinstance(m, dict) and (m.get("field") == "comment_edit" or m.get("is_edit") or m.get("action") in ("edit", "update")) for m in metadata))
            )

            if is_edit:
                return "Internal Comment Updated" if is_internal else "Comment Updated"
            return "Internal Comment Added" if is_internal else "Comment Added"

        field_map = {
            "comment": "Comment Added",
            "comment_edit": "Comment Updated",
            "status": "Status Changed",
            "file": "Attachment Uploaded",
            "priority": "Priority Changed",
            "internal_priority": "Internal Priority Updated",
            INTERNAL_PRIORITY_CUSTOM_FIELD: "Internal Priority Updated",
            "assignee": "Assignee Changed",
            "Watchers": "Watchers Updated",
            "description": "Description Updated",
            "summary": "Summary Updated",
            PRODUCT_L1_CUSTOM_FIELD: "Product L1 Updated",
            ORGANIZATIONS_CUSTOM_FIELD: "Organization Updated",
            INTERNAL_CC_CUSTOM_FIELD: "Internal CC Updated",
        }

        if len(fields) == 1:
            f = fields[0]
            if f in field_map:
                return field_map[f]
            clean_name = str(f).replace("_", " ").title()
            return f"{clean_name} Updated"

        if "status" in fields:
            return "Status & Activity Updated"

        return "Ticket Updated"

    def close(self):
        # No-op for DynamoDB (kept for compatibility)
        pass



