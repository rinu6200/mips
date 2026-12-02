"""Server-side validation of a complete evaluation intake and its Jira description summary."""

import re
from typing import Any, Dict, List, Optional, Tuple

from features.jira.services.evaluation import questionnaire_engine as engine
from features.jira.services.evaluation.routing import US_PERSON_QUESTION, determine_questionnaire

ORGANIZATION_TYPES = {
    "end_user": "End user (receives and uses the items)",
    "oem_integrator": "OEM / system integrator",
    "design_services": "Design services provider",
    "distributor": "Distributor / reseller",
    "partner_other": "Other partner or agent",
    "academic": "Academic / research institution",
    "government": "Government agency",
    "other": "Other",
}
PATH_ONLINE = "online"
PATH_SECONDARY = "secondary"
OPERATING_SYSTEMS = ("Linux", "Windows")
END_USER_SAME_AS = ("requesting", "receiving", "other")
DESCRIPTION_LIMIT = 30000

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_COUNTRY_RE = re.compile(r"^[A-Z]{2}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_ORG_REQUIRED = {
    "legalName": "legal name",
    "street": "street address",
    "city": "city",
    "country": "country",
    "website": "website",
    "registrationNumber": "business registration number",
}


def _t(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _issue(section: str, message: str, field: str = "") -> Dict[str, str]:
    return {"sectionId": section, "questionId": field, "message": message}


def _check_org(org: Any, label: str, section: str, field: str) -> List[Dict[str, str]]:
    if not isinstance(org, dict):
        return [_issue(section, f"{label} is required.", field)]
    issues = [
        _issue(section, f"{label}: {name} is required.", f"{field}.{key}")
        for key, name in _ORG_REQUIRED.items()
        if not _t(org.get(key))
    ]
    country = _t(org.get("country"))
    if country and not _COUNTRY_RE.match(country):
        issues.append(_issue(section, f"{label}: select a valid country.", f"{field}.country"))
    for key in (*_ORG_REQUIRED, "legalNameLocal", "state", "postalCode"):
        if len(_t(org.get(key))) > engine.TEXT_MAX:
            issues.append(_issue(section, f"{label}: {key} exceeds {engine.TEXT_MAX} characters.", f"{field}.{key}"))
    return issues


def _check_contact(contact: Any, label: str, section: str, field: str, keys: Dict[str, str]) -> List[Dict[str, str]]:
    if not isinstance(contact, dict):
        return [_issue(section, f"{label} is required.", field)]
    issues = [
        _issue(section, f"{label}: {name} is required.", f"{field}.{key}")
        for key, name in keys.items()
        if not _t(contact.get(key))
    ]
    email = _t(contact.get("email"))
    if email and not _EMAIL_RE.match(email):
        issues.append(_issue(section, f"{label}: enter a valid email address.", f"{field}.email"))
    phone = _t(contact.get("phone"))
    if phone and len(re.sub(r"\D", "", phone)) < 7:
        issues.append(_issue(section, f"{label}: enter a valid phone number.", f"{field}.phone"))
    return issues


def resolved_organizations(customer: Dict[str, Any]) -> Dict[str, Optional[Dict[str, Any]]]:
    """Expand the "same as" choices into concrete organizations."""
    requesting = customer.get("requestingOrg") if isinstance(customer.get("requestingOrg"), dict) else None
    receiving = requesting if customer.get("receivingOrgSameAsRequesting") else customer.get("receivingOrg")
    same_as = customer.get("endUserSameAs")
    if same_as == "requesting":
        end_user = requesting
    elif same_as == "receiving":
        end_user = receiving
    else:
        end_user = customer.get("endUser")
    return {"requesting": requesting, "receiving": receiving, "endUser": end_user}


def validate_customer(customer: Any) -> List[Dict[str, str]]:
    section = "customer"
    if not isinstance(customer, dict):
        return [_issue(section, "Customer information is required.")]
    issues = _check_contact(
        customer.get("requestor"), "Requestor", section, "requestor",
        {"firstName": "first name", "lastName": "last name", "email": "email", "phone": "phone number"},
    )
    if customer.get("organizationType") not in ORGANIZATION_TYPES:
        issues.append(_issue(section, "Select your organization type.", "organizationType"))
    receives = customer.get("receivesAndUses")
    if receives not in ("yes", "no"):
        issues.append(_issue(section, "State whether your organization will receive and actually use or incorporate the items.", "receivesAndUses"))
    if customer.get("endUserSameAs") not in END_USER_SAME_AS:
        issues.append(_issue(section, "Identify the ultimate end user.", "endUserSameAs"))

    issues += _check_org(customer.get("requestingOrg"), "Requesting organization", section, "requestingOrg")
    if receives == "no" and customer.get("receivingOrgSameAsRequesting"):
        issues.append(_issue(section, "The receiving organization must be the organization that will receive and use the items.", "receivingOrgSameAsRequesting"))
    if not customer.get("receivingOrgSameAsRequesting"):
        issues += _check_org(customer.get("receivingOrg"), "Receiving organization", section, "receivingOrg")
    if customer.get("endUserSameAs") == "other":
        issues += _check_org(customer.get("endUser"), "Ultimate end user", section, "endUser")

    issues += _check_contact(
        customer.get("tradeComplianceContact"), "Trade Compliance contact", section, "tradeComplianceContact",
        {"name": "name", "title": "title", "phone": "phone number", "email": "email"},
    )
    return issues


def validate_license(license_details: Any, product_label: str = "") -> List[Dict[str, str]]:
    section = "request"
    if not isinstance(license_details, dict):
        return [_issue(section, "License details are required.")]
    issues: List[Dict[str, str]] = []
    os_name = _t(license_details.get("operatingSystem"))
    if os_name not in OPERATING_SYSTEMS:
        issues.append(_issue(section, "Select an operating system.", "operatingSystem"))
    host_id = _t(license_details.get("hostId"))
    if not host_id:
        issues.append(_issue(section, "Host ID is required.", "hostId"))
    elif len(host_id) > engine.TEXT_MAX:
        issues.append(_issue(section, "Host ID can't exceed 255 characters.", "hostId"))
    if not _DATE_RE.match(_t(license_details.get("licenseStartDate"))):
        issues.append(_issue(section, "License start date is required.", "licenseStartDate"))
    if len(_t(license_details.get("comments"))) > engine.TEXTAREA_MAX:
        issues.append(_issue(section, f"Comments can't exceed {engine.TEXTAREA_MAX} characters.", "comments"))
    return issues


def validate_intake(intake: Dict[str, Any], *, draft_prefix: Optional[str] = None, ticket_prefix: Optional[str] = None) -> Tuple[List[Dict[str, str]], Optional[Dict[str, Any]]]:
    """Return (issues, template). template is set only for the online path."""
    issues: List[Dict[str, str]] = []
    customer = intake.get("customer") if isinstance(intake.get("customer"), dict) else {}
    issues += validate_customer(customer)
    issues += validate_license(intake.get("license"))

    geo = intake.get("geolocation") if isinstance(intake.get("geolocation"), dict) else {}
    ip_country = _t(geo.get("countryCode")).upper()
    if geo.get("status") != "success" or not _COUNTRY_RE.match(ip_country):
        issues.append(_issue("questionnaire", "IP geolocation must succeed before the request can be submitted. Retry the lookup or contact Atlas Portal support if it keeps failing.", "geolocation"))

    path = intake.get("path")
    expected_path = PATH_SECONDARY if customer.get("receivesAndUses") == "no" else PATH_ONLINE
    if path != expected_path:
        issues.append(_issue("questionnaire", "The questionnaire path does not match whether your organization will receive and use the items.", "path"))
        return issues, None

    if path == PATH_SECONDARY:
        doc = intake.get("secondaryDocument") if isinstance(intake.get("secondaryDocument"), dict) else {}
        key = _t(doc.get("objectKey"))
        allowed = [p for p in (draft_prefix, ticket_prefix) if p]
        if not key or ".." in key or not any(key.startswith(p) for p in allowed):
            issues.append(_issue("questionnaire", "Upload the completed questionnaire PDF from the receiving organization.", "secondaryDocument"))
        return issues, None

    requesting = customer.get("requestingOrg") if isinstance(customer.get("requestingOrg"), dict) else {}
    route = determine_questionnaire(requesting.get("country"), ip_country, intake.get("usPersonAnswer"))
    if route["requiresUsPersonAnswer"] and intake.get("usPersonAnswer") not in ("yes", "no"):
        issues.append(_issue("questionnaire", f"Answer: {US_PERSON_QUESTION}", "usPersonAnswer"))
    template_id = route["templateId"]
    if not template_id:
        return issues, None
    if intake.get("questionnaireId") != template_id:
        issues.append(_issue("questionnaire", "The questionnaire no longer matches the EAR routing rules. Review the questionnaire and submit again.", "questionnaireId"))
        return issues, None
    template = engine.load_template(template_id)
    issues += engine.validate_answers(template, intake.get("answers") or {})
    return issues, template


# ─── Jira description ─────────────────────────────────────────────────────────

def _p(text: str, bold: bool = False) -> Dict[str, Any]:
    node: Dict[str, Any] = {"type": "text", "text": text or "—"}
    if bold:
        node["marks"] = [{"type": "strong"}]
    return {"type": "paragraph", "content": [node]}


def _heading(text: str) -> Dict[str, Any]:
    return {"type": "heading", "attrs": {"level": 3}, "content": [{"type": "text", "text": text}]}


def _bullets(lines: List[str]) -> Dict[str, Any]:
    return {
        "type": "bulletList",
        "content": [{"type": "listItem", "content": [_p(line)]} for line in lines if line],
    }


def _org_line(label: str, org: Optional[Dict[str, Any]]) -> str:
    if not isinstance(org, dict):
        return f"{label}: —"
    address = ", ".join(_t(org.get(k)) for k in ("street", "city", "state", "postalCode", "country") if _t(org.get(k)))
    extra = ", ".join(x for x in (_t(org.get("website")), f"Reg. {_t(org.get('registrationNumber'))}" if _t(org.get("registrationNumber")) else "") if x)
    return f"{label}: {_t(org.get('legalName'))} — {address}" + (f" ({extra})" if extra else "")


def build_description_adf(intake: Dict[str, Any], template: Optional[Dict[str, Any]], product_label: str = "") -> Dict[str, Any]:
    customer = intake.get("customer") or {}
    requestor = customer.get("requestor") or {}
    contact = customer.get("tradeComplianceContact") or {}
    geo = intake.get("geolocation") or {}
    lic = intake.get("license") or {}
    orgs = resolved_organizations(customer)

    if intake.get("path") == PATH_SECONDARY:
        questionnaire = "Secondary customer – completed GF Combined EPCI and Attestation (v4.0) PDF attached"
    elif template:
        questionnaire = f"{template.get('title')} ({template.get('shortTitle')})"
    else:
        questionnaire = "—"

    content: List[Dict[str, Any]] = [
        _p("Evaluation request submitted through the Atlas Portal evaluation intake (APINTAKE-49). Full questionnaire responses and supporting documents are available in Atlas Portal › Eval Details.", bold=True),
        _heading("Request"),
        _bullets([
            f"Product: {product_label}" if product_label else "",
            f"Operating system: {_t(lic.get('operatingSystem'))}",
            f"Host ID: {_t(lic.get('hostId'))}",
            f"License start date: {_t(lic.get('licenseStartDate'))}",
            f"Comments: {_t(lic.get('comments'))}" if _t(lic.get("comments")) else "",
        ]),
        _heading("Customer"),
        _bullets([
            f"Requestor: {_t(requestor.get('firstName'))} {_t(requestor.get('lastName'))} <{_t(requestor.get('email'))}> {_t(requestor.get('phone'))}",
            f"Organization type: {ORGANIZATION_TYPES.get(customer.get('organizationType'), '—')}",
            f"Receives and uses the items: {'Yes' if customer.get('receivesAndUses') == 'yes' else 'No'}",
            _org_line("Requesting organization", orgs["requesting"]),
            _org_line("Receiving organization", orgs["receiving"]),
            _org_line("Ultimate end user", orgs["endUser"]),
            f"Trade Compliance contact: {_t(contact.get('name'))}, {_t(contact.get('title'))} <{_t(contact.get('email'))}> {_t(contact.get('phone'))}",
        ]),
        _heading("Trade compliance"),
        _bullets([
            f"Questionnaire: {questionnaire}",
            f"IP geolocation: {_t(geo.get('location')) or '—'} ({_t(geo.get('countryCode'))})",
            f"U.S. person answer: {intake.get('usPersonAnswer')}" if intake.get("usPersonAnswer") else "",
        ]),
    ]
    if template:
        flagged = engine.attention_items(template, intake.get("answers") or {})
        content.append(_heading("Responses requiring GTC attention"))
        content.append(
            _bullets([f"{section}: {label}" for section, label in flagged])
            if flagged else _p("None – all certifications given and no restricted activities reported.")
        )

    doc = {"type": "doc", "version": 1, "content": content}
    # Jira rejects oversized descriptions; drop trailing blocks until it fits.
    while len(str(doc)) > DESCRIPTION_LIMIT and len(content) > 1:
        content.pop()
    return doc
