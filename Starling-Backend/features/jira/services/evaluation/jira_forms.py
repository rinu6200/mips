"""Jira Forms as the source of truth for the APINTAKE-49 online questionnaires.

The configured form templates are fetched server-side (credentials never reach the
browser) and converted into a normalized questionnaire schema. React renders that
schema and the backend validates submissions against it, so neither depends on the
raw Jira Forms response shape.

Jira Forms API facts this adapter relies on (verified against UAT and
https://developer.atlassian.com/cloud/forms/swagger.v3.json):
- GET /project/{projectKey}/form/{formId} returns {id, updated, design}.
- design.layout is an array of ADF documents. layout[0] holds the content before the
  first section; layout[i] holds section i in ascending section-id order. The index to
  section mapping is not documented by Atlassian, so a mismatch is reported as a warning.
- Questions are ADF "extension" nodes (extensionKey "question") referencing
  design.questions by id. Two-column layouts are layoutSection/layoutColumn nodes.
- Conditions show or hide whole sections: {i: {operator, groups[{operator, checks}]}, o: {sIds, t}}.
"""

import asyncio
import base64
import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx

from config.settings import settings
from features.jira.services.evaluation.routing import FULL_TEMPLATE_ID, US_PERSON_TEMPLATE_ID
from utils.logger import logger

SCHEMA_VERSION = 1
SOURCE = "jira_forms"
FEATURE_FLAG = "EVAL_JIRA_QUESTIONNAIRE"
MODE_JSON = "json"
MODE_JIRA = "jira"
REQUEST_TIMEOUT_SECONDS = 15.0
FLAG_CACHE_SECONDS = 60

FORM_ID_SETTINGS = {
    FULL_TEMPLATE_ID: "EVAL_JIRA_FORM_FULL_EPCI_ID",
    US_PERSON_TEMPLATE_ID: "EVAL_JIRA_FORM_US_PERSON_ID",
}

FIELD_TYPES = {
    "ts": "text",
    "tl": "textarea",
    "te": "email",
    "tu": "url",
    "no": "number",
    "da": "date",
    "cs": "radio",
    "cd": "dropdown",
    "cm": "checkbox",
    "cl": "multiselect",
}
CHOICE_TYPES = {"radio", "dropdown", "checkbox", "multiselect"}
MULTI_CHOICE_TYPES = {"checkbox", "multiselect"}
TEXT_TYPES = {"text", "textarea", "email", "url"}

CHOICE_CHECKS = {"SOME_OF", "ALL_OF", "NONE_OF", "EQUAL_TO", "DOES_NOT_EQUAL", "EMPTY", "NOT_EMPTY"}
TEXT_CHECKS = {"EQUAL_TO", "DOES_NOT_EQUAL", "CONTAINS", "DOES_NOT_CONTAIN", "EMPTY", "NOT_EMPTY"}
ORDERED_CHECKS = {
    "EQUAL_TO", "DOES_NOT_EQUAL", "EMPTY", "NOT_EMPTY", "GREATER_THAN", "GREATER_THAN_OR_EQUAL_TO",
    "LESS_THAN", "LESS_THAN_OR_EQUAL_TO", "BETWEEN",
}
CONDITION_EFFECTS = {"sh": "show", "hide": "hide"}

VALIDATION_KEYS = {
    "mnc": "minLength",
    "mxc": "maxLength",
    "mnw": "minWords",
    "mxw": "maxWords",
    "mnn": "min",
    "mxn": "max",
    "wh": "wholeNumber",
    "mnd": "minDate",
    "mxd": "maxDate",
    "mns": "minSelections",
    "mxs": "maxSelections",
    "ch": "requiredChoice",
}

_UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
_NUMBER_LABEL_RE = re.compile(r"^\s*(\d{1,3}[A-Za-z]{0,2})\s*[.)]?\s*$")
_GROUP_PREFIX_RE = re.compile(r"^(s\d+)\.", re.I)
_SMALL_RE = re.compile(r"<small>(.*?)</small>", re.I | re.S)
_TAG_RE = re.compile(r"</?[A-Za-z][^<>]*>")
_SAFE_HREF_RE = re.compile(r"^(https?://|mailto:)", re.I)
_TEXT_MARKS = {"strong", "em", "underline", "strike", "code", "subsup"}


class JiraFormError(Exception):
    """A questionnaire could not be served or persisted. `code` is safe to show to users."""

    def __init__(self, message: str, status_code: int = 502, code: str = "jira_forms_error", question_ids: Optional[List[str]] = None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        # Jira question ids named in the error context (e.g. "Field is required"), for troubleshooting.
        self.question_ids = question_ids or []


# ─── Configuration & rollout ─────────────────────────────────────────────────

def configured_form_id(template_id: str) -> str:
    setting = FORM_ID_SETTINGS.get(template_id)
    if not setting:
        raise JiraFormError("Unknown questionnaire.", 404, "unknown_questionnaire")
    value = (getattr(settings, setting, None) or "").strip()
    if not value:
        raise JiraFormError(
            f"The questionnaire is not configured ({setting} is missing). Contact Atlas Portal support.",
            503,
            "config_missing",
        )
    if not _UUID_RE.match(value):
        raise JiraFormError(
            f"The questionnaire is misconfigured ({setting} is not a Jira Form ID). Contact Atlas Portal support.",
            503,
            "config_invalid",
        )
    return value


def validate_configuration() -> None:
    for template_id in FORM_ID_SETTINGS:
        configured_form_id(template_id)


_flag_cache: Dict[str, Tuple[float, bool]] = {}


def _flag_env() -> str:
    return (settings.FEATURE_FLAG_ENV or settings.ENVIRONMENT or "development").strip()


def _read_flag(env: str) -> bool:
    from services.feature_flag_service import FeatureFlagService

    item = FeatureFlagService().get_flag(FEATURE_FLAG, env).get("result") or {}
    try:
        return int(item.get("status") or 0) == 1
    except (TypeError, ValueError):
        return False


def questionnaire_mode() -> str:
    """"jira" when EVAL_JIRA_QUESTIONNAIRE is on for this environment, otherwise "json".

    The flag is authoritative: when it is on, missing or invalid form IDs raise instead of
    silently falling back to the JSON templates.
    """
    env = _flag_env()
    cached = _flag_cache.get(env)
    if cached and cached[0] > time.monotonic():
        enabled = cached[1]
    else:
        try:
            enabled = _read_flag(env)
        except Exception as exc:
            logger.error(f"[jira_forms] [questionnaire_mode] flag read failed env={env}: {exc}")
            raise JiraFormError("The questionnaire configuration could not be loaded. Try again shortly.", 503, "flag_unavailable")
        _flag_cache[env] = (time.monotonic() + FLAG_CACHE_SECONDS, enabled)
    if not enabled:
        return MODE_JSON
    validate_configuration()
    return MODE_JIRA


# ─── Jira Forms HTTP ─────────────────────────────────────────────────────────

def _connection() -> Tuple[Any, str, Dict[str, str]]:
    from utils.jira_client import get_jira_client

    client = get_jira_client()
    base_template = (settings.JIRA_FORMS_API_URL or "").strip()
    if not client or not base_template:
        raise JiraFormError("Jira Forms is not configured. Contact Atlas Portal support.", 503, "config_missing")
    cloud_id = client.get_cloud_id()
    if "{cloud_id}" in base_template and not cloud_id:
        raise JiraFormError("Jira Forms is not configured. Contact Atlas Portal support.", 503, "config_missing")
    base = base_template.format(cloud_id=cloud_id).rstrip("/")
    token = base64.b64encode(f"{client.api_email}:{client.api_token}".encode("utf-8")).decode("utf-8")
    headers = {"Authorization": f"Basic {token}", "Accept": "application/json", "Content-Type": "application/json"}
    return client, base, headers


def _error_for(status: int, operation: str) -> JiraFormError:
    if status in (401, 403):
        return JiraFormError("Atlas Portal is not authorised to use the Jira questionnaire. Contact Atlas Portal support.", 502, "jira_unauthorized")
    if status == 404:
        return JiraFormError("The questionnaire was not found in Jira. Contact Atlas Portal support.", 502, "jira_not_found")
    if status == 429:
        return JiraFormError("Jira is busy. Please try again in a moment.", 503, "jira_rate_limited")
    if status in (400, 412, 422):
        return JiraFormError(f"Jira rejected the questionnaire {operation}.", 502, "jira_rejected")
    return JiraFormError("Jira is temporarily unavailable. Please try again shortly.", 502, "jira_unavailable")


def _error_entries(response: httpx.Response) -> List[Dict[str, Any]]:
    try:
        body = response.json()
    except ValueError:
        return []
    errors = body.get("errors") if isinstance(body, dict) else None
    return [e for e in errors if isinstance(e, dict)] if isinstance(errors, list) else []


def _error_question_ids(response: httpx.Response) -> List[str]:
    ids = []
    for entry in _error_entries(response):
        for ctx in entry.get("context") or []:
            if isinstance(ctx, dict) and ctx.get("type") == "question" and ctx.get("id") is not None:
                ids.append(str(ctx["id"]))
    return ids


async def forms_request(method: str, path: str, *, json_body: Any = None, operation: str = "request") -> Any:
    """Call the Jira Forms API. Raises JiraFormError for timeouts and non-2xx responses."""
    client, base, headers = _connection()
    url = f"{base}{path}"
    try:
        async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS) as http:
            kwargs: Dict[str, Any] = {"headers": headers}
            if json_body is not None:
                kwargs["json"] = json_body
            response = await client._execute_with_retry(client=http, method=method, url=url, **kwargs)
    except httpx.TimeoutException:
        logger.error(f"[jira_forms] [{operation}] timeout {method} {path}")
        raise JiraFormError("Jira did not respond in time. Please try again.", 504, "jira_timeout")
    except httpx.HTTPError as exc:
        logger.error(f"[jira_forms] [{operation}] transport error {method} {path}: {exc}")
        raise JiraFormError("Jira is temporarily unavailable. Please try again shortly.", 502, "jira_unavailable")

    if response.status_code >= 300:
        # Jira error bodies describe the form/answers; they do not echo credentials.
        logger.error(f"[jira_forms] [{operation}] {method} {path} status={response.status_code} body={response.text[:500]}")
        error = _error_for(response.status_code, operation)
        error.question_ids = _error_question_ids(response)
        if error.question_ids:
            details = sorted({str(e.get("detail")) for e in _error_entries(response) if e.get("detail")})
            error.message = f"{error.message} {' '.join(details)}".strip()
        raise error
    if response.status_code == 204 or not response.content:
        return None
    try:
        return response.json()
    except ValueError:
        raise JiraFormError("Jira returned an unreadable response.", 502, "jira_invalid_response")


# ─── Schema cache ────────────────────────────────────────────────────────────

_schema_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_schema_locks: Dict[str, asyncio.Lock] = {}


def invalidate_cache() -> None:
    _schema_cache.clear()


async def get_questionnaire(template_id: str) -> Dict[str, Any]:
    """Normalized schema for a routed questionnaire (cached; never served after expiry on errors)."""
    form_id = configured_form_id(template_id)
    ttl = max(0, int(settings.EVAL_JIRA_FORM_CACHE_SECONDS or 0))
    cached = _schema_cache.get(form_id)
    if cached and cached[0] > time.monotonic():
        return cached[1]
    lock = _schema_locks.setdefault(form_id, asyncio.Lock())
    async with lock:
        cached = _schema_cache.get(form_id)
        if cached and cached[0] > time.monotonic():
            return cached[1]
        project = settings.JIRA_PROJECT_KEY or "UN"
        raw = await forms_request("GET", f"/project/{project}/form/{form_id}", operation="fetch_template")
        schema = normalize_form(raw, template_id)
        if schema["formId"] != form_id:
            raise JiraFormError("Jira returned a different questionnaire than configured.", 502, "jira_invalid_response")
        for warning in schema["warnings"]:
            logger.warning(f"[jira_forms] [normalize] form={form_id} code={warning['code']} ref={warning.get('ref')} {warning['message']}")
        for error in schema["errors"]:
            logger.error(f"[jira_forms] [normalize] form={form_id} code={error['code']} ref={error.get('ref')} {error['message']}")
        _schema_cache[form_id] = (time.monotonic() + ttl, schema)
        return schema


# ─── Normalization ───────────────────────────────────────────────────────────

class _Collector:
    def __init__(self):
        self.warnings: List[Dict[str, str]] = []
        self.errors: List[Dict[str, str]] = []

    def warn(self, code: str, message: str, ref: str = "") -> None:
        self.warnings.append({"code": code, "message": message, "ref": ref})

    def error(self, code: str, message: str, ref: str = "") -> None:
        self.errors.append({"code": code, "message": message, "ref": ref})


def _plain(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def split_rich_text(value: Any) -> Tuple[str, str]:
    """Split Jira plain text into (main, note). `<small>` marks a note; other tags are dropped."""
    text = value if isinstance(value, str) else ""
    notes = [" ".join(_TAG_RE.sub("", n).split()) for n in _SMALL_RE.findall(text)]
    main = _TAG_RE.sub("", _SMALL_RE.sub(" ", text))
    return " ".join(main.split()), " ".join(n for n in notes if n)


def adf_text(node: Any) -> str:
    if isinstance(node, list):
        return " ".join(t for t in (adf_text(n) for n in node) if t)
    if not isinstance(node, dict):
        return ""
    if node.get("type") == "text":
        return node.get("text") or ""
    return adf_text(node.get("content") or [])


def _inline(nodes: Any, out: _Collector, ref: str) -> List[Dict[str, Any]]:
    spans: List[Dict[str, Any]] = []
    for node in nodes or []:
        kind = node.get("type") if isinstance(node, dict) else None
        if kind == "text":
            span: Dict[str, Any] = {"text": node.get("text") or ""}
            marks = []
            for mark in node.get("marks") or []:
                mtype = mark.get("type")
                if mtype == "link":
                    href = _plain((mark.get("attrs") or {}).get("href"))
                    if _SAFE_HREF_RE.match(href):
                        span["href"] = href
                elif mtype in _TEXT_MARKS:
                    marks.append(mtype)
            if marks:
                span["marks"] = marks
            spans.append(span)
        elif kind == "hardBreak":
            spans.append({"text": "\n"})
        elif kind in ("mention", "emoji", "status", "date", "inlineCard"):
            attrs = node.get("attrs") or {}
            text = attrs.get("text") or attrs.get("shortName") or attrs.get("url") or ""
            if text:
                spans.append({"text": str(text)})
        else:
            out.warn("unsupported_inline", f"Unsupported inline content '{kind}' was rendered as plain text.", ref)
            text = adf_text(node)
            if text:
                spans.append({"text": text})
    return spans


def _blocks(nodes: Any, out: _Collector, ref: str, field_ids: List[str], questions: Dict[str, Any]) -> List[Dict[str, Any]]:
    blocks: List[Dict[str, Any]] = []
    for node in nodes or []:
        if not isinstance(node, dict):
            continue
        kind = node.get("type")
        attrs = node.get("attrs") or {}
        if kind == "extension" and attrs.get("extensionKey") == "question":
            qid = str((attrs.get("parameters") or {}).get("id", ""))
            if qid not in questions:
                out.error("unknown_field", f"The layout references question {qid}, which is not defined in the form.", qid)
                continue
            if qid in field_ids:
                out.warn("duplicate_field_placement", f"Question {qid} is placed more than once; only the first placement is used.", qid)
                continue
            field_ids.append(qid)
            blocks.append({"type": "field", "fieldId": qid})
        elif kind == "paragraph":
            spans = _inline(node.get("content"), out, ref)
            if any(s["text"].strip() for s in spans):
                blocks.append({"type": "paragraph", "content": spans})
        elif kind == "heading":
            blocks.append({"type": "heading", "level": int(attrs.get("level") or 3), "content": _inline(node.get("content"), out, ref)})
        elif kind in ("bulletList", "orderedList"):
            items = [
                _blocks(item.get("content"), out, ref, field_ids, questions)
                for item in node.get("content") or []
                if isinstance(item, dict) and item.get("type") == "listItem"
            ]
            block: Dict[str, Any] = {"type": "list", "ordered": kind == "orderedList", "items": items}
            if kind == "orderedList":
                block["start"] = int(attrs.get("order") or 1)
            blocks.append(block)
        elif kind == "rule":
            blocks.append({"type": "divider"})
        elif kind == "layoutSection":
            columns = [
                {
                    "width": float((col.get("attrs") or {}).get("width") or 0) or None,
                    "content": _blocks(col.get("content"), out, ref, field_ids, questions),
                }
                for col in node.get("content") or []
                if isinstance(col, dict) and col.get("type") == "layoutColumn"
            ]
            blocks.append({"type": "columns", "columns": columns})
        elif kind == "table":
            rows = []
            for row in node.get("content") or []:
                if not isinstance(row, dict) or row.get("type") != "tableRow":
                    continue
                rows.append([
                    {"header": cell.get("type") == "tableHeader", "content": _blocks(cell.get("content"), out, ref, field_ids, questions)}
                    for cell in row.get("content") or []
                    if isinstance(cell, dict)
                ])
            blocks.append({"type": "table", "rows": rows})
        elif kind == "panel":
            blocks.append({"type": "panel", "panelType": attrs.get("panelType") or "info", "content": _blocks(node.get("content"), out, ref, field_ids, questions)})
        elif kind == "blockquote":
            blocks.append({"type": "quote", "content": _blocks(node.get("content"), out, ref, field_ids, questions)})
        elif kind == "codeBlock":
            blocks.append({"type": "code", "text": adf_text(node)})
        else:
            out.warn("unsupported_content", f"Unsupported form content '{kind}' is shown as plain text.", ref)
            blocks.append({"type": "unsupported", "adfType": str(kind), "text": adf_text(node)})
    return blocks


def _field(qid: str, question: Dict[str, Any], out: _Collector) -> Dict[str, Any]:
    jira_type = _plain(question.get("type"))
    ftype = FIELD_TYPES.get(jira_type, "unsupported")
    label_raw = _plain(question.get("label"))
    description, note = split_rich_text(question.get("description"))
    number_match = _NUMBER_LABEL_RE.match(label_raw)
    if number_match:
        number = number_match.group(1)
        label, help_text = description or f"Question {number}", ""
    else:
        number = None
        label, help_text = split_rich_text(label_raw)[0], description

    validation_raw = question.get("validation") if isinstance(question.get("validation"), dict) else {}
    validation: Dict[str, Any] = {}
    for key, name in VALIDATION_KEYS.items():
        if validation_raw.get(key) not in (None, ""):
            validation[name] = validation_raw[key]
    regex = validation_raw.get("rgx")
    if isinstance(regex, dict) and _plain(regex.get("p")):
        try:
            re.compile(regex["p"])
            validation["pattern"] = regex["p"]
            if _plain(regex.get("m")):
                validation["patternMessage"] = regex["m"].strip()
        except re.error:
            out.warn("invalid_pattern", f"Question {qid} has a validation pattern that cannot be applied.", qid)

    choices = [
        {"id": str(c.get("id")), "label": _plain(c.get("label")) or str(c.get("id")), "other": bool(c.get("other"))}
        for c in question.get("choices") or []
        if isinstance(c, dict) and c.get("id") is not None
    ]
    if ftype == "unsupported":
        out.warn("unsupported_field_type", f"Question {qid} uses Jira field type '{jira_type}', which Atlas Portal cannot render yet.", qid)
    if ftype in CHOICE_TYPES and not choices:
        out.warn("choices_missing", f"Question {qid} ({jira_type}) has no answer options in Jira" + (" (linked data source)." if question.get("dcId") or question.get("jiraField") else "."), qid)
    if any(c["other"] for c in choices):
        out.warn("other_choice", f"Question {qid} has an 'Other' option; Atlas Portal records the selection without free text.", qid)

    return {
        "id": qid,
        "key": _plain(question.get("questionKey")),
        "jiraType": jira_type,
        "type": ftype,
        "number": number,
        "label": label,
        "help": help_text,
        "note": note,
        "required": bool(validation_raw.get("rq")),
        "choices": choices,
        "validation": validation,
    }


def _condition(cid: str, raw: Dict[str, Any], fields: Dict[str, Dict[str, Any]], out: _Collector) -> Dict[str, Any]:
    source = raw.get("i") if isinstance(raw.get("i"), dict) else {}
    target = raw.get("o") if isinstance(raw.get("o"), dict) else {}
    effect = CONDITION_EFFECTS.get(_plain(target.get("t")))
    groups_raw = source.get("groups")
    if isinstance(groups_raw, list) and groups_raw:
        operator = _plain(source.get("operator")).upper() or "OR"
        groups = [
            {
                "operator": _plain(g.get("operator")).upper() or "AND",
                "checks": [
                    {"fieldId": str(c.get("fieldId")), "type": _plain(c.get("type")).upper(), "values": [str(v) for v in c.get("constraint") or []]}
                    for c in g.get("checks") or []
                    if isinstance(c, dict)
                ],
            }
            for g in groups_raw
            if isinstance(g, dict)
        ]
    else:
        # Older designs only carry `co.cIds`: "fulfilled when the answer includes any one of the choices".
        cids = ((source.get("co") or {}).get("cIds") or {}) if isinstance(source.get("co"), dict) else {}
        operator = "OR"
        groups = [
            {"operator": "AND", "checks": [{"fieldId": str(fid), "type": "SOME_OF", "values": [str(v) for v in ids or []]}]}
            for fid, ids in cids.items()
        ]

    supported = effect is not None and bool(groups) and operator in ("AND", "OR")
    if effect is None:
        out.error("unsupported_condition", f"Condition {cid} uses an unsupported effect '{target.get('t')}'.", cid)
    if not groups:
        out.error("unsupported_condition", f"Condition {cid} has no checks.", cid)
    for group in groups:
        if group["operator"] not in ("AND", "OR") or not group["checks"]:
            supported = False
            out.error("unsupported_condition", f"Condition {cid} has an unsupported group.", cid)
        for check in group["checks"]:
            field = fields.get(check["fieldId"])
            if not field:
                supported = False
                out.error("unsupported_condition", f"Condition {cid} references unknown question {check['fieldId']}.", cid)
                continue
            allowed = CHOICE_CHECKS if field["type"] in CHOICE_TYPES else TEXT_CHECKS if field["type"] in TEXT_TYPES else ORDERED_CHECKS if field["type"] in ("number", "date") else set()
            if check["type"] not in allowed:
                supported = False
                out.error("unsupported_condition", f"Condition {cid} uses check '{check['type']}' on a {field['type']} question, which Atlas Portal does not support.", cid)
            check["fieldKey"] = field["key"]
    return {
        "id": cid,
        "effect": effect or "show",
        "sectionIds": [str(s) for s in target.get("sIds") or []],
        "operator": operator,
        "groups": groups,
        "supported": supported,
    }


def _section_order(section_ids: List[str]) -> List[str]:
    return sorted(section_ids, key=lambda s: (0, int(s)) if s.isdigit() else (1, s))


def _first_heading(blocks: List[Dict[str, Any]]) -> str:
    for block in blocks:
        if block["type"] == "heading":
            return "".join(s["text"] for s in block["content"]).strip()
    return ""


def normalize_form(raw: Dict[str, Any], template_id: str) -> Dict[str, Any]:
    out = _Collector()
    if not isinstance(raw, dict) or not isinstance(raw.get("design"), dict):
        raise JiraFormError("Jira returned an unreadable questionnaire.", 502, "jira_invalid_response")
    design = raw["design"]
    questions = {str(k): v for k, v in (design.get("questions") or {}).items() if isinstance(v, dict)}
    sections_raw = {str(k): v for k, v in (design.get("sections") or {}).items() if isinstance(v, dict)}
    layout = [doc for doc in design.get("layout") or [] if isinstance(doc, dict)]
    settings_raw = design.get("settings") if isinstance(design.get("settings"), dict) else {}
    name = _plain(settings_raw.get("name")) or "Questionnaire"

    fields = {qid: _field(qid, q, out) for qid, q in questions.items()}

    # Field keys are the stable answer mapping; a missing or duplicate key falls back to the Jira id.
    seen: Dict[str, str] = {}
    for qid in sorted(fields, key=lambda q: (0, int(q)) if q.isdigit() else (1, q)):
        field = fields[qid]
        key = field["key"]
        if key and key.lower() in seen:
            out.warn("duplicate_key", f"Field key '{key}' is used by questions {seen[key.lower()]} and {qid}; question {qid} uses its Jira id.", qid)
            key = ""
        if not key:
            if not field["key"]:
                out.warn("missing_key", f"Question {qid} has no field key; its Jira id is used instead.", qid)
            field["key"] = f"jira:{qid}"
            field["keySource"] = "jiraId"
        else:
            seen[key.lower()] = qid
            field["keySource"] = "questionKey"

    ordered_ids = _section_order(list(sections_raw))
    if layout and len(layout) - 1 != len(ordered_ids):
        out.warn("layout_section_mismatch", f"The form has {len(ordered_ids)} sections but {max(len(layout) - 1, 0)} section layouts.")

    placed: List[str] = []
    sections: List[Dict[str, Any]] = []
    for index, doc in enumerate(layout):
        if index == 0:
            sid, meta = "0", {}
        elif index - 1 < len(ordered_ids):
            sid = ordered_ids[index - 1]
            meta = sections_raw[sid]
        else:
            out.error("orphan_layout", f"Layout block {index} has no matching section.", str(index))
            continue
        before = len(placed)
        blocks = _blocks(doc.get("content"), out, f"section:{sid}", placed, questions)
        sections.append({
            "id": sid,
            "name": _plain(meta.get("name")),
            "elements": blocks,
            "fieldIds": placed[before:],
            "conditionIds": [str(c) for c in meta.get("conditions") or []],
        })
    for qid in fields:
        if qid not in placed:
            out.warn("field_not_in_layout", f"Question {qid} is defined but not placed in the form; it is ignored.", qid)
    for sid in ordered_ids[max(len(layout) - 1, 0):]:
        out.warn("section_without_layout", f"Section {sid} has no layout and is ignored.", sid)

    section_of = {qid: s["id"] for s in sections for qid in s["fieldIds"]}
    for field in fields.values():
        field["sectionId"] = section_of.get(field["id"])

    conditions = {str(cid): _condition(str(cid), c, fields, out) for cid, c in (design.get("conditions") or {}).items() if isinstance(c, dict)}
    order = {s["id"]: i for i, s in enumerate(sections)}
    for cid, condition in conditions.items():
        for sid in condition["sectionIds"]:
            section = next((s for s in sections if s["id"] == sid), None)
            if not section:
                out.error("unsupported_condition", f"Condition {cid} targets unknown section {sid}.", cid)
                condition["supported"] = False
                continue
            if cid not in section["conditionIds"]:
                section["conditionIds"].append(cid)
            for group in condition["groups"]:
                for check in group["checks"]:
                    source_section = section_of.get(check["fieldId"])
                    if source_section is not None and order.get(source_section, -1) >= order[sid]:
                        out.warn("forward_reference", f"Condition {cid} on section {sid} depends on a later or same-section question; it is evaluated as unanswered.", cid)
    for section in sections:
        section["conditionIds"] = [c for c in section["conditionIds"] if c in conditions]
        section["conditional"] = bool(section["conditionIds"])

    # Intro content: section 0 without questions renders above the section navigation.
    intro: List[Dict[str, Any]] = []
    if sections and sections[0]["id"] == "0" and not sections[0]["fieldIds"] and not sections[0]["conditional"]:
        intro = sections.pop(0)["elements"]

    groups = _navigation_groups(sections, fields, name)
    group_of = {sid: g["id"] for g in groups for sid in g["sectionIds"]}
    for section in sections:
        section["groupId"] = group_of.get(section["id"])

    return {
        "schemaVersion": SCHEMA_VERSION,
        "source": SOURCE,
        "templateId": template_id,
        "formId": _plain(raw.get("id")),
        "name": name,
        "updated": _plain(raw.get("updated")),
        "fetchedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "settings": {"submit": settings_raw.get("submit") or {}, "locale": _plain(settings_raw.get("primaryLocale"))},
        "intro": intro,
        "sections": sections,
        "groups": groups,
        "fields": fields,
        "conditions": conditions,
        "warnings": out.warnings,
        "errors": out.errors,
    }


def _navigation_groups(sections: List[Dict[str, Any]], fields: Dict[str, Dict[str, Any]], form_name: str) -> List[Dict[str, Any]]:
    """Group Jira sections into questionnaire sections for navigation.

    Jira models conditional follow-ups (e.g. 8a) as their own sections, so navigation follows the
    field-key convention instead: a new group starts where the `sN.` prefix changes. Sections
    without keyed questions stay with the preceding group.
    """
    groups: List[Dict[str, Any]] = []
    for section in sections:
        prefix = None
        for qid in section["fieldIds"]:
            match = _GROUP_PREFIX_RE.match(fields[qid]["key"])
            if match:
                prefix = match.group(1).lower()
                break
        if groups and (prefix is None or prefix == groups[-1]["prefix"]):
            groups[-1]["sectionIds"].append(section["id"])
            continue
        title = section["name"] or _first_heading(section["elements"]) or (form_name if not groups else f"Part {len(groups) + 1}")
        groups.append({
            "id": prefix or f"section-{section['id']}",
            "prefix": prefix,
            "title": title,
            "sectionIds": [section["id"]],
        })
    seen: Dict[str, int] = {}
    for group in groups:
        count = seen.get(group["id"], 0)
        seen[group["id"]] = count + 1
        if count:
            group["id"] = f"{group['id']}-{count + 1}"
    return groups
