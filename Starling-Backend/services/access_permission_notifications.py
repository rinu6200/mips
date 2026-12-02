"""
Email notifications for internal access-permission requests.

- Approvers: ONE email per approver per requesting user, listing every permission
  of that user that is waiting on the approver (an approver in several approver
  groups still receives a single email).
- Requester: ONE email when their whole request has been processed, listing the
  outcome of every permission.

Sending never blocks or breaks the request flow; failures are only logged.

Safety switches (mirrors the existing activity-email behaviour):
- Emails are sent only when SES_SEND_ACTIVITY_EMAIL is "1"/"true" and SES_VERIFIED_EMAIL is set.
- ACCESS_PERMISSION_EMAIL_REDIRECT_TO (comma separated) sends every email to those
  addresses instead of the real recipients (subject prefixed with [TEST]); useful for
  testing without mailing real approvers. When set, it also enables sending.
"""

from __future__ import annotations

import asyncio
import html
import os
from typing import Any, Dict, List

import httpx

from config.settings import settings
from services.access_permissions import (
    PERMISSIONS,
    STATUS_DECLINED,
    STATUS_EXECUTED,
    STATUS_PENDING,
    normalize_email,
)
from services.ses_service import send_email_async
from utils.graph_client import external_graph_client
from utils.logger import logger

_background_tasks: set = set()


def fire_and_forget(coro) -> None:
    """Run a notification coroutine in the background; never raise into the caller."""

    async def _runner():
        try:
            await coro
        except Exception as exc:  # pragma: no cover - defensive
            logger.error(f"[AccessPermissionEmail] Notification failed: {exc}")

    task = asyncio.create_task(_runner())
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)


def _redirect_recipients() -> List[str]:
    raw = os.getenv("ACCESS_PERMISSION_EMAIL_REDIRECT_TO", "")
    return [e.strip() for e in raw.split(",") if e.strip()]


def emails_enabled() -> bool:
    if not os.getenv("SES_VERIFIED_EMAIL"):
        return False
    if _redirect_recipients():
        return True
    return os.getenv("SES_SEND_ACTIVITY_EMAIL", "0").strip() in ("1", "true", "True")


def _graph_user_email(user: Dict[str, Any]) -> str:
    mail = normalize_email(str(user.get("mail") or ""))
    if mail:
        return mail
    for identity in user.get("identities") or []:
        candidate = normalize_email(str((identity or {}).get("issuerAssignedId") or ""))
        if "@" in candidate:
            return candidate
    for other in user.get("otherMails") or []:
        candidate = normalize_email(str(other or ""))
        if "@" in candidate:
            return candidate
    upn = normalize_email(str(user.get("userPrincipalName") or ""))
    return upn if "@" in upn and "#ext#" not in upn else ""


async def get_group_member_emails(group_id: str) -> List[str]:
    """Email addresses of the user members of an Entra group."""
    if not external_graph_client:
        return []
    token = await external_graph_client.get_app_token()
    url = (
        f"{external_graph_client.base_url}/groups/{group_id}/members/microsoft.graph.user"
        "?$select=id,mail,userPrincipalName,otherMails,identities&$top=100"
    )
    emails: List[str] = []
    async with httpx.AsyncClient(timeout=20.0) as http:
        while url:
            response = await http.get(url, headers={"Authorization": f"Bearer {token}"})
            if response.status_code != 200:
                logger.warning(
                    f"[AccessPermissionEmail] Could not list members of {group_id}: HTTP {response.status_code}"
                )
                break
            data = response.json()
            for user in data.get("value", []):
                email = _graph_user_email(user)
                if email:
                    emails.append(email)
            url = data.get("@odata.nextLink")
    return emails


def group_recipients(
    pending_items: List[Dict[str, Any]],
    members_by_group: Dict[str, List[str]],
    requester_email: str,
) -> Dict[str, List[str]]:
    """
    Map approver email -> permission labels awaiting them (de-duplicated, so an
    approver in several groups gets one entry). The requester is never an approver.
    """
    requester = normalize_email(requester_email)
    recipients: Dict[str, List[str]] = {}
    for item in pending_items:
        group_id = item.get("currentApproverGroupId")
        label = PERMISSIONS.get(item.get("permissionKey", ""), {}).get("label", item.get("permissionKey", ""))
        for email in members_by_group.get(group_id or "", []):
            email = normalize_email(email)
            if not email or email == requester:
                continue
            labels = recipients.setdefault(email, [])
            if label not in labels:
                labels.append(label)
    return recipients


def _page(title: str, intro: str, rows_html: str, link: str, link_text: str) -> str:
    return f"""
<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#111827;">
  <h2 style="margin:0 0 12px 0;font-size:18px;">{html.escape(title)}</h2>
  <p style="font-size:14px;line-height:1.5;margin:0 0 12px 0;">{intro}</p>
  <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px 0;">{rows_html}</table>
  <p style="margin:0 0 16px 0;">
    <a href="{html.escape(link, quote=True)}"
       style="background:#FF6012;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-size:14px;display:inline-block;">
      {html.escape(link_text)}
    </a>
  </p>
  <p style="font-size:12px;color:#6b7280;margin:0;">This is an automated message from Atlas Portal.</p>
</div>
"""


def render_approver_email(requester_name: str, requester_email: str, labels: List[str]) -> str:
    who = html.escape(requester_name or requester_email)
    rows = "".join(
        f'<tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;">{html.escape(label)}</td></tr>'
        for label in labels
    )
    intro = (
        f"<strong>{who}</strong> ({html.escape(requester_email)}) has requested access that needs your approval. "
        "Please review the following permissions:"
    )
    return _page(
        "Access approval needed",
        intro,
        rows,
        f"{settings.FRONTEND_URL.rstrip('/')}/admin/access-approvals",
        "Review requests",
    )


def render_requester_email(permission_items: List[Dict[str, Any]]) -> str:
    rows = ""
    for item in permission_items:
        label = PERMISSIONS.get(item.get("permissionKey", ""), {}).get("label", item.get("permissionKey", ""))
        status = item.get("status")
        if status == STATUS_EXECUTED:
            outcome = '<span style="color:#15803d;font-weight:600;">Approved</span>'
        elif status == STATUS_DECLINED:
            reason = next(
                (a.get("reason") for a in item.get("approvals", []) if a.get("decision") == "declined" and a.get("reason")),
                "",
            )
            outcome = '<span style="color:#b91c1c;font-weight:600;">Declined</span>'
            if reason:
                outcome += f'<br><span style="font-size:12px;color:#6b7280;">Reason: {html.escape(reason)}</span>'
        else:
            outcome = html.escape(str(status))
        rows += (
            f'<tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;">{html.escape(label)}</td>'
            f'<td style="padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:right;">{outcome}</td></tr>'
        )
    granted = any(i.get("status") == STATUS_EXECUTED for i in permission_items)
    intro = (
        "Your access request has been processed. "
        + ("Sign out and sign back in to start using your new access." if granted else "")
    ).strip()
    return _page("Your access request has been processed", intro, rows, f"{settings.FRONTEND_URL.rstrip('/')}/dashboard", "Log-in to Atlas Portal")


async def _send(to_email: str, subject: str, body: str) -> None:
    redirect = _redirect_recipients()
    if redirect:
        subject = f"[TEST to {to_email}] {subject}"
        recipients = redirect
    else:
        recipients = [to_email]
    await send_email_async(recipients, subject, body)


async def notify_approvers(pending_items: List[Dict[str, Any]]) -> None:
    """Send one email per approver covering all of this user's permissions awaiting them."""
    pending = [i for i in pending_items if i.get("status") == STATUS_PENDING and i.get("currentApproverGroupId")]
    if not pending:
        return
    if not emails_enabled():
        logger.info("[AccessPermissionEmail] Email sending disabled; skipping approver notification")
        return

    requester_email = pending[0].get("requesterEmail", "")
    requester_name = pending[0].get("requesterName", "")

    group_ids = sorted({i["currentApproverGroupId"] for i in pending})
    member_lists = await asyncio.gather(*[get_group_member_emails(g) for g in group_ids])
    members_by_group = dict(zip(group_ids, member_lists))

    recipients = group_recipients(pending, members_by_group, requester_email)
    if not recipients:
        logger.warning("[AccessPermissionEmail] No approver email addresses found")
        return

    subject = f"Access approval needed: {requester_name or requester_email}"
    await asyncio.gather(
        *[
            _send(email, subject, render_approver_email(requester_name, requester_email, labels))
            for email, labels in recipients.items()
        ],
        return_exceptions=True,
    )
    logger.info(f"[AccessPermissionEmail] Approver emails sent: {len(recipients)}")


async def notify_requester(permission_items: List[Dict[str, Any]]) -> None:
    """Send the requester one email with the outcome of every permission."""
    if not permission_items:
        return
    if not emails_enabled():
        logger.info("[AccessPermissionEmail] Email sending disabled; skipping requester notification")
        return
    requester_email = permission_items[0].get("requesterEmail", "")
    if not requester_email:
        return
    await _send(requester_email, "Your access request has been processed", render_requester_email(permission_items))
    logger.info(f"[AccessPermissionEmail] Requester email sent to {requester_email}")
