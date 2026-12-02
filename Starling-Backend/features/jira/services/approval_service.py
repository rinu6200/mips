import base64
import hashlib
import hmac
import time
import traceback
from typing import Any, Dict, Optional

from fastapi import HTTPException
from fastapi.responses import HTMLResponse

from config.settings import settings
from features.jira.helpers.helper import _eval_form_value, generate_token
from services.activity_logger import ActivityLogger
from utils.jira_client import get_jira_client
from utils.logger import logger

activity_logger = ActivityLogger()


async def build_approval_links(issue_key: str, approver_email: str):
    """Generate tokenized approve/decline URLs and ticket form fields."""
    # Generate tokens for both actions
    approve_token = generate_token(issue_key, approver_email, "approve")
    decline_token = generate_token(issue_key, approver_email, "decline")

    # Base URL for the action endpoint - Points to the /api/jira/eval-approval/action route
    base_url = f"{settings.STARLING_API_BASE_URL}/api/jira/eval-approval/action"

    approve_url = f"{base_url}?token={approve_token}"
    decline_url = f"{base_url}?token={decline_token}"

    # Retrieve the ticket creator's details from DynamoDB
    from boto3.dynamodb.conditions import Key
    user_name = ""
    user_email = ""
    try:
        response = activity_logger.table.query(
            KeyConditionExpression=Key("ticket_id").eq(issue_key),
            ScanIndexForward=True  # Order from oldest to newest (creation is first)
        )
        items = response.get("Items", [])
        creation_log = next((item for item in items if item.get("action") == "EVAL_REQUEST_CREATED"), None)
        if creation_log:
            user_name = creation_log.get("username", "")
            user_email = creation_log.get("email", "")
    except Exception as ddb_err:
        logger.error(f"[approval_service] [build_approval_links][{issue_key}] ✗ creator lookup {ddb_err}")

    # Fetch comprehensive ticket details including forms data
    jira_client = get_jira_client()
    ticket_data = None
    if jira_client:
        ticket_data = await jira_client.get_ticket_full_details(issue_key)

    # Extract required fields from aggregated JSM form data
    form_data = ticket_data.get("formData", {}) if ticket_data else {}

    company_name = form_data.get("Full Legal Name for Company/Institution") or ""
    company_website = form_data.get("Company/Institution Website") or ""
    company_street_address = _eval_form_value(form_data, "Company/Institution Street Address")
    company_city = _eval_form_value(form_data, "Company/Institution City")
    company_state = _eval_form_value(form_data, "Company/Institution State")
    company_zip_code = _eval_form_value(form_data, "Company/Institution Zip Code")
    company_country = _eval_form_value(form_data, "Company/Institution Country")
    legacy_company_address = _eval_form_value(form_data, "Company/Institution Address")
    if legacy_company_address:
        company_address = legacy_company_address
    else:
        company_address = ", ".join(
            part for part in (
                company_street_address,
                company_city,
                company_state,
                company_zip_code,
                company_country,
            ) if part
        )
    company_phone_number = form_data.get("Company/Institution Phone Number") or ""
    license_start_date = form_data.get("License Start Date") or ""
    comments = form_data.get("Comments") or ""
    host_id = form_data.get("Host ID") or ""
    operating_system = form_data.get("Operating System") or ""

    return {
        "approve_url": approve_url,
        "decline_url": decline_url,
        "company_name": company_name,
        "company_website": company_website,
        "company_address": company_address,
        "company_street_address": company_street_address,
        "company_city": company_city,
        "company_state": company_state,
        "company_zip_code": company_zip_code,
        "company_country": company_country,
        "company_phone_number": company_phone_number,
        "license_start_date": license_start_date,
        "comments": comments,
        "host_id": host_id,
        "operating_system": operating_system,
        "requester_name": user_name,
        "requester_email": user_email
    }


async def process_approval_action(token: str):
    """
    Handle the approval or decline action from a tokenized link sent to external approvers.
    Validates signature and expiration (7 days).
    """
    try:
        # 1. Decode token
        try:
            decoded_bytes = base64.urlsafe_b64decode(token.encode('utf-8'))
            decoded = decoded_bytes.decode('utf-8')
        except Exception:
            logger.warning("[approval_service] [process_approval_action] Failed to base64-decode approval token")
            raise HTTPException(status_code=400, detail="Malformed token: invalid base64")

        if '|' not in decoded:
            logger.warning("[approval_service] [process_approval_action] Token missing '|' signature separator")
            raise HTTPException(status_code=400, detail="Malformed token: missing signature separator")
            
        message, signature_hex = decoded.split('|')
        
        # 2. Verify signature
        if not settings.APPROVAL_SECRET:
            logger.error("[approval_service] [process_approval_action] APPROVAL_SECRET is not configured on server")
            raise HTTPException(status_code=500, detail="Internal server error: approval secret missing")

        expected_signature = hmac.new(
            settings.APPROVAL_SECRET.encode('utf-8'),
            message.encode('utf-8'),
            hashlib.sha256
        ).digest()
        
        if not hmac.compare_digest(expected_signature.hex(), signature_hex):
            logger.warning(f"[approval_service] [process_approval_action] Invalid token signature detected for token payload: {message}")
            raise HTTPException(status_code=403, detail="Invalid token signature")

        # 3. Parse and validate message
        parts = message.split(':')
        if len(parts) != 4:
            logger.warning(f"[approval_service] [process_approval_action] Malformed payload structure: {message}")
            raise HTTPException(status_code=400, detail="Malformed token: invalid payload structure")
            
        issue_key, approver_email, decision, timestamp_str = parts
        logger.info(f"[approval_service] [process_approval_action] Valid token signature verified for ticket={issue_key}, approver={approver_email}, decision={decision}, timestamp={timestamp_str}")
        
        try:
            timestamp = int(timestamp_str)
        except ValueError:
            logger.warning(f"[approval_service] [process_approval_action] Invalid timestamp format: {timestamp_str}")
            raise HTTPException(status_code=400, detail="Malformed token: invalid timestamp")
        
        # 4. Check expiration (7 days TTL)
        seven_days_seconds = 7 * 24 * 60 * 60
        if int(time.time()) - timestamp > seven_days_seconds:
            logger.warning(f"[approval_service] [process_approval_action] Expired token used for ticket={issue_key} by {approver_email} (issued {timestamp_str})")
            raise HTTPException(status_code=410, detail="Token has expired (7-day limit)")
            
        # 5. Process the action (Approval or Decline)
        jira_client = get_jira_client()
        if not jira_client:
            logger.error("[approval_service] [process_approval_action] Jira client not available")
            raise HTTPException(status_code=500, detail="Jira client not available for transition")

        # Get transition ID from settings based on decision
        transition_id = settings.JSM_TRANSITION_APPROVE_ID if decision == "approve" else settings.JSM_TRANSITION_DECLINE_ID
        
        if not transition_id:
            logger.error(f"[approval_service] [process_approval_action] Transition ID missing in settings for decision '{decision}'")
            raise HTTPException(status_code=500, detail="System configuration error: transition ID missing")

        logger.info(f"[approval_service] [process_approval_action] Fetching available Jira transitions for {issue_key} (target transition ID: {transition_id})...")

        # Check if the transition is currently available for this ticket
        transitions_res = await jira_client.get_ticket_transitions(issue_key)
        if not isinstance(transitions_res, dict) or not transitions_res.get("success"):
            logger.error(f"[approval_service] [process_approval_action] Failed to fetch transitions for {issue_key} from Jira API: {transitions_res}")
            raise HTTPException(
                status_code=502,
                detail="Unable to verify ticket status with Jira. Please refresh or try again in a moment."
            )

        available_transitions = transitions_res.get("transitions", [])
        available_transition_ids = [str(t.get("id")) for t in available_transitions]
        logger.info(f"[approval_service] [process_approval_action] Available transitions for {issue_key}: {available_transition_ids}")

        # Helper to generate the "Already Processed" HTML response
        def build_already_processed_html(status_text: str) -> str:
            return f"""
            <!DOCTYPE html>
            <html>
            <head>
                <title>Request Already Processed</title>
                <style>
                    body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background-color: #f4f5f7; }}
                    .card {{ background: white; padding: 40px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); text-align: center; max-width: 440px; }}
                    .icon {{ font-size: 48px; margin-bottom: 20px; }}
                    h1 {{ color: #172b4d; margin: 0 0 10px 0; font-size: 24px; }}
                    p {{ color: #5e6c84; margin: 0 0 15px 0; font-size: 15px; }}
                    .status-badge {{ display: inline-block; padding: 6px 12px; border-radius: 3px; font-weight: bold; color: white; background-color: #0052CC; text-transform: uppercase; }}
                </style>
            </head>
            <body>
                <div class="card">
                    <div class="icon">ℹ️</div>
                    <h1>Already Processed</h1>
                    <p>The evaluation license request for <strong>{issue_key}</strong> has already been approved or processed.</p>
                    <div class="status-badge">Current Status: {status_text}</div>
                </div>
            </body>
            </html>
            """

        # Fetch current ticket details for status and logging
        ticket_details = await jira_client.get_ticket_by_key(issue_key)
        raw_status = ticket_details.get("status", "") if ticket_details else ""
        display_status = raw_status or "Processed"

        # If transition ID is not in available transitions, the ticket was already actioned
        if str(transition_id) not in available_transition_ids:
            logger.info(f"[approval_service] [process_approval_action] Ticket {issue_key} was already processed. Transition {transition_id} not available in {available_transition_ids}. Current status: '{display_status}'.")
            return HTMLResponse(content=build_already_processed_html(display_status), status_code=200)

        # Format internal comment
        formatted_timestamp = time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime(timestamp))
        action_verb = "Approved" if decision == "approve" else "Declined"
        comment_text = f"{action_verb} by {approver_email} on {formatted_timestamp} (via email link)."

        from_status = raw_status
        to_status = next((t["to"]["name"] for t in available_transitions if str(t.get("id")) == str(transition_id)), action_verb)

        logger.info(f"[approval_service] [process_approval_action] Executing transition {transition_id} ('{to_status}') on {issue_key}...")

        # Transition the JSM issue FIRST to guard against race conditions and duplicate comments
        res = await jira_client.transition_issue(issue_key, transition_id)
        if not res.get("success"):
            # If transition failed, check if another concurrent request just completed the transition
            updated_ticket = await jira_client.get_ticket_by_key(issue_key)
            if updated_ticket and updated_ticket.get("status"):
                latest_status = updated_ticket.get("status")
                logger.warning(f"[approval_service] [process_approval_action] Transition for {issue_key} returned error ({res.get('error')}), but ticket status is already '{latest_status}'. Handling concurrent race condition and returning already-processed page.")
                return HTMLResponse(content=build_already_processed_html(latest_status), status_code=200)

            logger.error(f"[approval_service] [process_approval_action] Transition failed for {issue_key} to {transition_id}: {res.get('error')}")
            raise HTTPException(status_code=500, detail="Failed to transition Jira issue")

        logger.info(f"[approval_service] [process_approval_action] Transition {transition_id} succeeded for {issue_key}. Posting internal comment...")

        # POST an internal comment (public=False) only after transition succeeds
        await jira_client.add_jsm_comment(issue_key, comment_text, public=False)
        logger.info(f"[approval_service] [process_approval_action] Internal comment posted for {issue_key}")

        # Construct approver session info for ActivityLogger
        approver_session = {
            "displayName": approver_email,
            "email": approver_email,
            "accountType": "Agent"
        }

        # 1. Log internal comment to Activity Log (DynamoDB) and send email notification
        try:
            await activity_logger.log(
                ticket_id=issue_key,
                session_data=approver_session,
                action="COMMENT_TICKET",
                metadata=[{
                    "field": "comment",
                    "from": approver_email,
                    "comment": comment_text,
                    "public": False,
                    "summary": comment_text,
                    "mentions": [],
                }],
                skip_email=False
            )
            logger.info(f"[approval_service] [process_approval_action] Logged comment activity to DynamoDB for {issue_key}")
        except Exception as log_err:
            logger.error(f"[approval_service] [process_approval_action] Failed to log comment activity for {issue_key}: {str(log_err)}")

        # 2. Log status transition to Activity Log (DynamoDB) and send email notification
        try:
            await activity_logger.log(
                ticket_id=issue_key,
                session_data=approver_session,
                action="TRANSITION_ISSUE",
                metadata=[{
                    "field": "status",
                    "from": from_status,
                    "to": to_status,
                    "transition_id": str(transition_id),
                    "summary": f"Status changed from '{from_status}' to '{to_status}'"
                }],
                skip_email=False
            )
            logger.info(f"[approval_service] [process_approval_action] Logged transition activity to DynamoDB for {issue_key}")
        except Exception as log_err:
            logger.error(f"[approval_service] [process_approval_action] Failed to log transition activity for {issue_key}: {str(log_err)}")

        logger.info(f"[approval_service] [process_approval_action] Successfully finished {decision} workflow for {issue_key} by {approver_email}")

        # Return a simple HTML confirmation page
        bg_color = "#00875A" if decision == "approve" else "#DE350B"
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <title>Request {action_verb}</title>
            <style>
                body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background-color: #f4f5f7; }}
                .card {{ background: white; padding: 40px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); text-align: center; max-width: 400px; }}
                .icon {{ font-size: 48px; margin-bottom: 20px; }}
                h1 {{ color: #172b4d; margin: 0 0 10px 0; }}
                p {{ color: #5e6c84; margin: 0; }}
                .status-badge {{ display: inline-block; padding: 6px 12px; border-radius: 3px; font-weight: bold; color: white; background-color: {bg_color}; margin-top: 20px; text-transform: uppercase; }}
            </style>
        </head>
        <body>
            <div class="card">
                <div class="icon">{"✅" if decision == "approve" else "❌"}</div>
                <h1>Request {action_verb}</h1>
                <p>The evaluation license request for <strong>{issue_key}</strong> has been successfully {decision}d.</p>
                <div class="status-badge">{action_verb}</div>
            </div>
        </body>
        </html>
        """
        return HTMLResponse(content=html_content, status_code=200)
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[approval_service] [process_approval_action] ✗ {e}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="An unexpected error occurred while processing the request")
