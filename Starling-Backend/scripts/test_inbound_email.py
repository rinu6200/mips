"""
Inbound Email Pipeline - Acceptance Test Script

Usage:
    python scripts/test_inbound_email.py --scenario <name> [--ticket UN-XXXX] [--sender you@example.com]

Scenarios:
    authorized        - DKIM+SPF pass, thread record exists  → should be ACCEPTED
    no_thread         - DKIM+SPF pass, no thread record      → should be FORBIDDEN
    bad_auth          - DKIM fails                           → should be UNAUTHENTICATED
    no_match          - DKIM+SPF pass, unknown Message-ID    → should be NO_MATCH
    empty_reply       - DKIM+SPF pass, authorized, empty body → should be ACCEPTED_PARSER_WARN

The script:
  1. Optionally seeds a DynamoDB thread record (for authorized/empty_reply scenarios).
  2. Builds a raw MIME email in memory.
  3. Mocks S3 so the service reads the MIME bytes directly (no real S3 needed).
  4. Calls InboundEmailService.process_sqs_message().
  5. Prints the resulting log entry from DynamoDB.

Requirements:
  - .env.local must be loaded (AWS creds, DYNAMODB_EMAIL_THREAD_TABLE, DYNAMODB_INBOUND_EMAIL_LOGS_TABLE)
  - Jira client must be reachable for the 'authorized' scenario to reach ACCEPTED
    (set JIRA_BASE_URL / JIRA_API_TOKEN in .env.local)
"""

import argparse
import asyncio
import json
import os
import sys
import uuid
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from unittest.mock import MagicMock, patch

# ── Load .env.local before importing anything that reads settings ──────────────
from pathlib import Path

env_path = Path(__file__).resolve().parent.parent / ".env.local"
if env_path.exists():
    from dotenv import load_dotenv
    load_dotenv(env_path)
    print(f"✅ Loaded env from: {env_path}")
else:
    print(f"⚠️  No .env.local found at {env_path}. Using existing environment.")

# ── Now safe to import app modules ─────────────────────────────────────────────
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from services.email_thread_service import EmailThreadService
from services.inbound_email_logs_repo import InboundEmailLogsRepo
from services.inbound_email_service import InboundEmailService


# ── Helpers ────────────────────────────────────────────────────────────────────

def make_message_id() -> str:
    return f"010101test{uuid.uuid4().hex[:16]}@us-west-2.amazonses.com"


def build_mime_email(
    sender: str,
    reply_to_message_id: str,
    body: str,
    dkim_pass: bool = True,
    spf_pass: bool = True,
    dmarc_pass: bool = True,
) -> bytes:
    """Build a raw MIME email with Authentication-Results headers."""
    msg = MIMEMultipart("alternative")
    msg["From"] = sender
    msg["To"] = "case-replies@atlasportal.mips.com"
    msg["Subject"] = "Re: Your support case"
    msg["Message-ID"] = f"<{make_message_id()}>"
    msg["In-Reply-To"] = f"<{reply_to_message_id}>"
    msg["References"] = f"<{reply_to_message_id}>"

    dkim_result = "pass" if dkim_pass else "fail"
    spf_result = "pass" if spf_pass else "fail"
    dmarc_result = "pass" if dmarc_pass else "fail"
    msg["Authentication-Results"] = (
        f"inbound-smtp.us-west-2.amazonaws.com; "
        f"dkim={dkim_result} header.d={sender.split('@')[-1]}; "
        f"spf={spf_result} smtp.mailfrom={sender}; "
        f"dmarc={dmarc_result} header.from={sender.split('@')[-1]}"
    )

    msg.attach(MIMEText(body, "plain", "utf-8"))
    return msg.as_bytes()


def build_sqs_payload(s3_bucket: str, s3_key: str, sender: str, dkim_pass: bool = True, spf_pass: bool = True, dmarc_pass: bool = True) -> dict:
    """Build a minimal SQS/SNS/SES payload dict."""
    verdict = lambda v: "PASS" if v else "FAIL"
    return {
        "receipt": {
            "action": {"bucketName": s3_bucket, "objectKey": s3_key},
            "dkimVerdict": {"status": verdict(dkim_pass)},
            "spfVerdict": {"status": verdict(spf_pass)},
            "dmarcVerdict": {"status": verdict(dmarc_pass)},
        },
        "mail": {"messageId": s3_key},
    }


def seed_thread_record(ticket_key: str, sender: str, message_id: str):
    """Write a thread record so the sender is authorized for the ticket."""
    svc = EmailThreadService()
    svc.table.put_item(
        Item={
            "ticket_key": ticket_key,
            "recipient_email": sender.lower(),
            "last_message_id": message_id,
            "updated_at": "2025-01-01T00:00:00+00:00",
        }
    )
    print(f"  🌱 Seeded thread record: ticket={ticket_key} recipient={sender} msg_id={message_id}")


def get_log_entry(inbound_message_id: str) -> dict:
    repo = InboundEmailLogsRepo()
    try:
        resp = repo.table.get_item(Key={"inbound_message_id": inbound_message_id})
        return resp.get("Item", {})
    except Exception as ex:
        return {"error": str(ex)}


# ── Scenario definitions ───────────────────────────────────────────────────────

SCENARIOS = {
    "authorized": {
        "description": "DKIM+SPF pass, thread record exists → ACCEPTED (posts real Jira comment)",
        "dkim_pass": True,
        "spf_pass": True,
        "seed_thread": True,
        "body": "This is my reply to the support case. Please update the ticket.",
    },
    "no_thread": {
        "description": "DKIM+SPF pass, no thread record → FORBIDDEN",
        "dkim_pass": True,
        "spf_pass": True,
        "seed_thread": False,
        "body": "Trying to comment on a ticket I was never emailed about.",
    },
    "bad_auth": {
        "description": "DKIM fails → UNAUTHENTICATED",
        "dkim_pass": False,
        "spf_pass": True,
        "dmarc_pass": False,
        "seed_thread": False,
        "body": "This email has bad DKIM.",
    },
    "no_match": {
        "description": "DKIM+SPF pass, In-Reply-To points to unknown Message-ID → NO_MATCH",
        "dkim_pass": True,
        "spf_pass": True,
        "seed_thread": False,
        "body": "Replying to a message ID that was never stored.",
        "unknown_message_id": True,
    },
    "empty_reply": {
        "description": "Authorized sender, body stripped to empty → ACCEPTED_PARSER_WARN",
        "dkim_pass": True,
        "spf_pass": True,
        "seed_thread": True,
        "body": "",
    },
}


# ── Main ───────────────────────────────────────────────────────────────────────

async def run(scenario_name: str, ticket_key: str, sender: str):
    scenario = SCENARIOS[scenario_name]
    print(f"\n{'='*60}")
    print(f"Scenario : {scenario_name}")
    print(f"Expected : {scenario['description']}")
    print(f"Ticket   : {ticket_key}")
    print(f"Sender   : {sender}")
    print(f"{'='*60}\n")

    # The Message-ID that was "sent outbound" and stored in the thread table
    stored_message_id = make_message_id()

    # For no_match: use a completely unknown ID so lookup fails
    reply_to_id = make_message_id() if scenario.get("unknown_message_id") else stored_message_id

    if scenario["seed_thread"]:
        seed_thread_record(ticket_key, sender, stored_message_id)

    raw_mime = build_mime_email(
        sender=sender,
        reply_to_message_id=reply_to_id,
        body=scenario["body"],
        dkim_pass=scenario["dkim_pass"],
        spf_pass=scenario["spf_pass"],
        dmarc_pass=scenario.get("dmarc_pass", True),
    )

    s3_bucket = "test-inbound-email-bucket"
    s3_key = f"test/{uuid.uuid4().hex}"
    sqs_payload = build_sqs_payload(
        s3_bucket, s3_key, sender,
        dkim_pass=scenario["dkim_pass"],
        spf_pass=scenario["spf_pass"],
        dmarc_pass=scenario.get("dmarc_pass", True),
    )

    # Mock S3 so the service reads our in-memory MIME bytes
    mock_s3 = MagicMock()
    mock_s3.get_object.return_value = {"Body": MagicMock(read=lambda: raw_mime)}

    service = InboundEmailService(s3_client=mock_s3)

    print("▶ Running pipeline...")
    try:
        result = await service.process_sqs_message(sqs_payload)
        print(f"  Pipeline returned: {result}")
    except Exception as ex:
        print(f"  ⚠️  Pipeline raised exception: {ex}")

    # Pull the log entry — use s3_key as fallback ID (matches claim_processing logic)
    log = get_log_entry(s3_key)
    if not log:
        # Try the MIME Message-ID path
        log = {"note": "Log entry not found by s3_key — check DynamoDB manually"}

    print(f"\n📋 Log entry:")
    for k, v in log.items():
        print(f"   {k}: {v}")

    status = log.get("status", "UNKNOWN")
    print(f"\n{'✅' if status in ('ACCEPTED', 'ACCEPTED_PARSER_WARN') else '🔴'} Final status: {status}\n")


def main():
    parser = argparse.ArgumentParser(description="Test inbound email pipeline scenarios")
    parser.add_argument(
        "--scenario",
        choices=list(SCENARIOS.keys()),
        required=True,
        help="Which scenario to run",
    )
    parser.add_argument(
        "--ticket",
        default="UN-4290",
        help="Jira ticket key (default: UN-4290)",
    )
    parser.add_argument(
        "--sender",
        default="test.user@example.com",
        help="Sender email address (default: test.user@example.com)",
    )
    args = parser.parse_args()

    asyncio.run(run(args.scenario, args.ticket, args.sender))


if __name__ == "__main__":
    main()
