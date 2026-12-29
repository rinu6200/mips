"""Visibility, validation and Jira answer mapping for normalized Jira Form questionnaires.

Mirrors starling/src/utils/evaluation/jiraFormEngine.ts. The frontend uses these rules for
live feedback; the backend re-evaluates every condition and answer at submission and never
trusts the client's view of which questions were visible.

Answers are keyed by field key (`s1.q8`, or `jira:<id>` when Jira has no key). Choice answers
hold Jira choice ids; multi-select answers hold lists of choice ids.
"""

import math
import re
from datetime import date
from typing import Any, Dict, List, Optional, Set, Tuple

import pycountry

from features.jira.services.evaluation.jira_forms import CHOICE_TYPES, MULTI_CHOICE_TYPES
from features.jira.services.evaluation.routing import FULL_TEMPLATE_ID, US_PERSON_TEMPLATE_ID

# Short-text "Country" questions of both forms, answered with a country picker. The Jira templates
# keep plain `ts` questions; Atlas validates the value against ISO 3166-1 and sends Jira the country
# name. The keys are distinct across the two forms.
COUNTRY_QUESTION_KEYS = frozenset({
    "s1.q1avi", "s1.q2avi", "s2.q3f", "s2.q9f", "s2.q10f", "s2.q11g", "s2.q12g", "s2.q15f", "s2.q16f",
})
_KOSOVO = {"name": "Kosovo", "code": "XK"}  # user-assigned code, offered by the Atlas country list


def is_country_field(field: Dict[str, Any]) -> bool:
    # Historical snapshots typed as a dropdown keep their choice behaviour.
    return field.get("key") in COUNTRY_QUESTION_KEYS and field.get("type") == "text"


def resolve_country(value: Any) -> Optional[Dict[str, str]]:
    """{name, code} for an ISO 3166-1 alpha-2 code or a country name, else None."""
    text = _text(value)
    if not text:
        return None
    if text.upper() == "XK" or text.casefold() == "kosovo":
        return dict(_KOSOVO)
    country = pycountry.countries.get(alpha_2=text.upper()) if len(text) == 2 else None
    if country is None:
        folded = text.casefold()
        country = next(
            (c for c in pycountry.countries
             if folded in {str(getattr(c, a, "")).casefold() for a in ("name", "common_name", "official_name")}),
            None,
        )
    if country is None:
        return None
    return {"name": getattr(country, "common_name", None) or country.name, "code": country.alpha_2}


TEXT_MAX = 255
TEXTAREA_MAX = 5000
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
URL_RE = re.compile(r"^https?://\S+$", re.I)
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def fields_by_key(schema: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    return {f["key"]: f for f in schema.get("fields", {}).values()}


def _text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _selected(value: Any) -> Set[str]:
    if isinstance(value, list):
        return {str(v) for v in value if isinstance(v, str) and v}
    if isinstance(value, str) and value:
        return {value}
    return set()


def is_empty(field: Dict[str, Any], value: Any) -> bool:
    if field["type"] in CHOICE_TYPES:
        return not _selected(value)
    return not _text(value)


_NUMBER_RE = re.compile(r"^-?\d+(\.\d+)?([eE][+-]?\d+)?$", re.ASCII)


def _number(value: Any) -> Optional[float]:
    # Strict ASCII decimals only: float() would also accept "nan", "inf", "1_000" and non-ASCII digits.
    text = _text(value)
    if not _NUMBER_RE.match(text):
        return None
    number = float(text)
    return number if math.isfinite(number) else None


def _ordered(field: Dict[str, Any], value: Any) -> Optional[Any]:
    if field["type"] == "number":
        return _number(value)
    text = _text(value)
    return text if DATE_RE.match(text) else None


def _check(check: Dict[str, Any], field: Dict[str, Any], value: Any) -> bool:
    kind, values = check["type"], check.get("values") or []
    if kind == "EMPTY":
        return is_empty(field, value)
    if kind == "NOT_EMPTY":
        return not is_empty(field, value)
    if field["type"] in CHOICE_TYPES:
        selected, wanted = _selected(value), set(values)
        if kind == "SOME_OF":
            return bool(selected & wanted)
        if kind == "ALL_OF":
            return bool(wanted) and wanted <= selected
        if kind == "NONE_OF":
            return not (selected & wanted)
        if kind == "EQUAL_TO":
            return selected == wanted
        if kind == "DOES_NOT_EQUAL":
            return selected != wanted
        return False
    if field["type"] in ("number", "date"):
        current = _ordered(field, value)
        bounds = [_ordered(field, v) for v in values]
        if kind == "DOES_NOT_EQUAL":
            return current is None or not bounds or current != bounds[0]
        if current is None or not bounds or bounds[0] is None:
            return False
        first = bounds[0]
        if kind == "EQUAL_TO":
            return current == first
        if kind == "GREATER_THAN":
            return current > first
        if kind == "GREATER_THAN_OR_EQUAL_TO":
            return current >= first
        if kind == "LESS_THAN":
            return current < first
        if kind == "LESS_THAN_OR_EQUAL_TO":
            return current <= first
        if kind == "BETWEEN":
            return len(bounds) > 1 and bounds[1] is not None and first <= current <= bounds[1]
        return False
    text, target = _text(value).lower(), (values[0] if values else "").strip().lower()
    if kind == "EQUAL_TO":
        return text == target
    if kind == "DOES_NOT_EQUAL":
        return text != target
    if kind == "CONTAINS":
        return bool(target) and target in text
    if kind == "DOES_NOT_CONTAIN":
        return not target or target not in text
    return False


def _satisfied(condition: Dict[str, Any], schema: Dict[str, Any], answers: Dict[str, Any], visible: Set[str]) -> bool:
    if not condition.get("supported"):
        return False
    fields = schema["fields"]

    def check_ok(check: Dict[str, Any]) -> bool:
        field = fields.get(check["fieldId"])
        if not field:
            return False
        # A hidden question's stale answer must never reveal follow-ups.
        value = answers.get(field["key"]) if field["id"] in visible else None
        return _check(check, field, value)

    def group_ok(group: Dict[str, Any]) -> bool:
        results = [check_ok(c) for c in group["checks"]]
        return all(results) if group["operator"] == "AND" else any(results)

    results = [group_ok(g) for g in condition["groups"]]
    return all(results) if condition["operator"] == "AND" else any(results)


def visible_sections(schema: Dict[str, Any], answers: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Sections in document order whose show/hide conditions currently allow them."""
    answers = answers if isinstance(answers, dict) else {}
    conditions = schema.get("conditions", {})
    visible_fields: Set[str] = set()
    result = []
    for section in schema.get("sections", []):
        applicable = [conditions[c] for c in section.get("conditionIds", []) if c in conditions]
        shows = [c for c in applicable if c["effect"] == "show"]
        hides = [c for c in applicable if c["effect"] == "hide"]
        shown = not shows or any(_satisfied(c, schema, answers, visible_fields) for c in shows)
        if shown and hides:
            shown = not any(_satisfied(c, schema, answers, visible_fields) for c in hides)
        if shown:
            visible_fields.update(section["fieldIds"])
            result.append(section)
    return result


def visible_field_ids(schema: Dict[str, Any], answers: Dict[str, Any]) -> List[str]:
    return [fid for section in visible_sections(schema, answers) for fid in section["fieldIds"]]


def display_number(field: Dict[str, Any]) -> str:
    return f"{field['number']}." if field.get("number") else ""


def _short(label: str, limit: int = 90) -> str:
    label = " ".join((label or "").split())
    return label if len(label) <= limit else label[: limit - 1].rstrip() + "…"


def value_issue(field: Dict[str, Any], value: Any) -> Optional[str]:
    """Short problem description, or None when the answer is acceptable."""
    ftype = field["type"]
    rules = field.get("validation") or {}
    required = bool(field.get("required"))

    if ftype == "unsupported":
        if required:
            return f"can't be answered in Atlas Portal (unsupported Jira field type '{field.get('jiraType')}'). Contact Atlas Portal support"
        return "can't be answered in Atlas Portal" if value not in (None, "", []) else None

    if ftype in CHOICE_TYPES:
        if value is not None and not isinstance(value, (str, list)):
            return "has an invalid answer"
        if isinstance(value, list) and ftype not in MULTI_CHOICE_TYPES:
            return "has an invalid answer"
        selected = _selected(value)
        if not selected:
            if required and not field.get("choices"):
                return "has no answer options configured in Jira. Contact Atlas Portal support"
            return "is required" if required else None
        allowed = {c["id"] for c in field.get("choices", [])}
        if not selected <= allowed:
            return "has an invalid selection"
        if ftype not in MULTI_CHOICE_TYPES and len(selected) > 1:
            return "accepts only one selection"
        if rules.get("minSelections") and len(selected) < int(rules["minSelections"]):
            return f"requires at least {int(rules['minSelections'])} selections"
        if rules.get("maxSelections") and len(selected) > int(rules["maxSelections"]):
            return f"allows at most {int(rules['maxSelections'])} selections"
        if rules.get("requiredChoice") and str(rules["requiredChoice"]) not in selected:
            label = next((c["label"] for c in field.get("choices", []) if c["id"] == str(rules["requiredChoice"])), "the required option")
            return f"must include \"{label}\""
        return None

    if value is not None and not isinstance(value, str):
        return "has an invalid answer"
    text = _text(value)
    if not text:
        return "is required" if required else None
    if is_country_field(field):
        return None if resolve_country(text) else "must be a valid country"

    max_length = int(rules.get("maxLength") or (TEXTAREA_MAX if ftype == "textarea" else TEXT_MAX))
    if len(text) > max_length:
        return f"exceeds {max_length} characters"
    if rules.get("minLength") and len(text) < int(rules["minLength"]):
        return f"requires at least {int(rules['minLength'])} characters"
    words = len(text.split())
    if rules.get("minWords") and words < int(rules["minWords"]):
        return f"requires at least {int(rules['minWords'])} words"
    if rules.get("maxWords") and words > int(rules["maxWords"]):
        return f"allows at most {int(rules['maxWords'])} words"
    if ftype == "email" and not EMAIL_RE.match(text):
        return "must be a valid email address"
    if ftype == "url" and not URL_RE.match(text):
        return "must be a valid web address (https://…)"
    if ftype == "number":
        number = _number(text)
        if number is None:
            return "must be a number"
        if rules.get("wholeNumber") and not number.is_integer():
            return "must be a whole number"
        if rules.get("min") is not None and number < float(rules["min"]):
            return f"must be at least {rules['min']}"
        if rules.get("max") is not None and number > float(rules["max"]):
            return f"must be at most {rules['max']}"
    if ftype == "date":
        try:
            date.fromisoformat(text)
        except ValueError:
            return "must be a valid date"
        if not DATE_RE.match(text):
            return "must be a valid date"
        if rules.get("minDate") and text < str(rules["minDate"])[:10]:
            return f"must be on or after {str(rules['minDate'])[:10]}"
        if rules.get("maxDate") and text > str(rules["maxDate"])[:10]:
            return f"must be on or before {str(rules['maxDate'])[:10]}"
    pattern = rules.get("pattern")
    if pattern:
        try:
            if not re.fullmatch(pattern, text):
                return rules.get("patternMessage") or "is not in the expected format"
        except re.error:
            pass
    return None


def _group_titles(schema: Dict[str, Any]) -> Dict[str, Tuple[str, str]]:
    titles = {}
    for group in schema.get("groups", []):
        for sid in group["sectionIds"]:
            titles[sid] = (group["id"], group["title"])
    return titles


# ─── Repeatable groups ───────────────────────────────────────────────────────
# Jira Forms has no repeating questions: each template defines one set of questions per group.
# Entry #1 is answered in those questions; further entries are kept under `repeat:<key>` and
# written to the group's optional overflow question (e.g. "Additional consignees") as text.
# Mirrors REPEATABLE_GROUPS in starling/src/utils/evaluation/jiraFormEngine.ts.

REPEAT_PREFIX = "repeat:"
MAX_GROUP_ENTRIES = 50  # entry #1 plus additional entries
_REPEATABLE_TYPES = {"text", "textarea", "email", "url", "number", "date"}

REPEATABLE_GROUPS: Dict[str, Tuple[Dict[str, Any], ...]] = {
    US_PERSON_TEMPLATE_ID: (
        {
            "key": "s1.q1a",
            "itemLabel": "Parent company",
            "pluralLabel": "parent companies",
            "fieldKeys": ("s1.q1ai", "s1.q1aii", "s1.q1aiii", "s1.q1aiv", "s1.q1av", "s1.q1avi", "s1.q1avii"),
            "overflowKey": "s1.q1aviii",
        },
        {
            "key": "s2.q12",
            "itemLabel": "Consignee",
            "pluralLabel": "consignees",
            "fieldKeys": ("s2.q12a", "s2.q12b", "s2.q12c", "s2.q12d", "s2.q12e", "s2.q12f", "s2.q12g"),
            "overflowKey": "s2.q12h",
        },
    ),
    FULL_TEMPLATE_ID: (
        {
            "key": "s2.q11",
            "itemLabel": "Consignee",
            "pluralLabel": "consignees",
            # "s2.qde" is the State / province key as defined in the Jira template.
            "fieldKeys": ("s2.q11a", "s2.q11b", "s2.q11c", "s2.q11d", "s2.qde", "s2.q11f", "s2.q11g"),
            "overflowKey": "s2.q11h",
        },
    ),
}


def repeatable_groups(schema: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Groups of this questionnaire whose questions all exist, in one section, with supported types."""
    by_key = fields_by_key(schema)
    groups = []
    for config in REPEATABLE_GROUPS.get(schema.get("templateId"), ()):
        fields = [by_key.get(k) for k in config["fieldKeys"]]
        if any(not f or not f.get("sectionId") or f["type"] not in _REPEATABLE_TYPES for f in fields):
            continue
        section_id = fields[0]["sectionId"]
        if any(f["sectionId"] != section_id for f in fields):
            continue
        overflow = by_key.get(config["overflowKey"])
        usable = overflow if overflow and overflow.get("sectionId") == section_id and overflow["type"] in ("textarea", "text") else None
        groups.append({**config, "answerKey": REPEAT_PREFIX + config["key"], "sectionId": section_id, "fields": fields, "overflowField": usable})
    return groups


def overflow_field_ids(schema: Dict[str, Any]) -> Set[str]:
    """Field ids Atlas fills itself (never answered or validated directly)."""
    return {g["overflowField"]["id"] for g in repeatable_groups(schema) if g["overflowField"]}


def entry_title(group: Dict[str, Any], number: int) -> str:
    return f"{group['itemLabel']} #{number}"


def repeat_field_id(group: Dict[str, Any], index: int, field_key: str) -> str:
    """Validation id of a field in additional entry `index` (0 = entry #2)."""
    return f"{group['answerKey']}.{index}.{field_key}"


def repeat_entries(group: Dict[str, Any], answers: Dict[str, Any]) -> List[Dict[str, str]]:
    """Entries #2…n as strings; malformed items become empty entries."""
    value = answers.get(group["answerKey"]) if isinstance(answers, dict) else None
    if not isinstance(value, list):
        return []
    entries = []
    for entry in value:
        record = entry if isinstance(entry, dict) else {}
        entries.append({f["key"]: record[f["key"]] if isinstance(record.get(f["key"]), str) else "" for f in group["fields"]})
    return entries


def _entry_value(field: Dict[str, Any], value: Any) -> str:
    text = _text(value)
    if not text:
        return "—"
    if is_country_field(field):
        country = resolve_country(text)
        return country["name"] if country else text
    return text


def overflow_text(group: Dict[str, Any], entries: List[Dict[str, Any]]) -> str:
    """Structured text for the overflow question: one block per additional entry."""
    blocks = []
    for i, entry in enumerate(entries):
        lines = [entry_title(group, i + 2)] + [f"{f['label']}: {_entry_value(f, entry.get(f['key']))}" for f in group["fields"]]
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks)


def _group_issues(group: Dict[str, Any], answers: Dict[str, Any], group_id: str, group_title: str) -> List[Dict[str, str]]:
    issues: List[Dict[str, str]] = []

    def add(question_id: str, message: str) -> None:
        issues.append({"sectionId": group_id, "questionId": question_id, "message": f"{group_title}: {message}."})

    value = answers.get(group["answerKey"])
    if value is None:
        return issues
    if not isinstance(value, list):
        add(group["answerKey"], f"the {group['pluralLabel']} have an invalid answer")
        return issues
    if len(value) + 1 > MAX_GROUP_ENTRIES:
        add(group["answerKey"], f"at most {MAX_GROUP_ENTRIES} {group['pluralLabel']} can be entered")
    for i, entry in enumerate(value):
        title = entry_title(group, i + 2)
        if not isinstance(entry, dict):
            add(f"{group['answerKey']}.{i}", f"\"{title}\" has an invalid answer")
            continue
        for field in group["fields"]:
            problem = value_issue(field, entry.get(field["key"]))
            if problem:
                add(repeat_field_id(group, i, field["key"]), f"\"{title} – {_short(field['label'])}\" {problem}")
    overflow = group["overflowField"]
    if overflow and not issues:
        limit = int((overflow.get("validation") or {}).get("maxLength") or (TEXTAREA_MAX if overflow["type"] == "textarea" else TEXT_MAX))
        length = len(overflow_text(group, repeat_entries(group, answers)))
        if length > limit:
            add(group["answerKey"], f"the additional {group['pluralLabel']} need {length} characters, but the Jira form holds {limit}. Shorten the entries or contact Atlas Portal support")
    return issues


def validate_answers(schema: Dict[str, Any], answers: Dict[str, Any]) -> List[Dict[str, str]]:
    """Visible required questions must be answered; every visible answer must be valid."""
    answers = answers if isinstance(answers, dict) else {}
    titles = _group_titles(schema)
    issues: List[Dict[str, str]] = []
    for error in schema.get("errors", []):
        issues.append({
            "sectionId": "questionnaire",
            "questionId": "questionnaireId",
            "message": "The questionnaire is not configured correctly in Jira and can't be submitted. Contact Atlas Portal support.",
        })
        break
    skipped = overflow_field_ids(schema)
    groups = repeatable_groups(schema)
    for section in visible_sections(schema, answers):
        group_id, group_title = titles.get(section["id"], ("questionnaire", schema.get("name", "")))
        for fid in section["fieldIds"]:
            if fid in skipped:
                continue
            field = schema["fields"][fid]
            problem = value_issue(field, answers.get(field["key"]))
            if problem:
                label = " ".join(p for p in (display_number(field), _short(field["label"])) if p)
                issues.append({"sectionId": group_id, "questionId": field["key"], "message": f"{group_title}: \"{label}\" {problem}."})
        for group in groups:
            if group["sectionId"] == section["id"]:
                issues += _group_issues(group, answers, group_id, group_title)
    return issues


def _clean_entry_value(field: Dict[str, Any], value: Any) -> str:
    if is_country_field(field):
        country = resolve_country(value)
        return country["name"] if country else _text(value)
    return _text(value)


def visible_answers(schema: Dict[str, Any], answers: Dict[str, Any]) -> Dict[str, Any]:
    """Answers to visible questions only, so hidden branches are never stored or sent to Jira."""
    answers = answers if isinstance(answers, dict) else {}
    kept: Dict[str, Any] = {}
    skipped = overflow_field_ids(schema)
    shown = {s["id"] for s in visible_sections(schema, answers)}
    for fid in visible_field_ids(schema, answers):
        field = schema["fields"][fid]
        value = answers.get(field["key"])
        if field["type"] == "unsupported" or fid in skipped or is_empty(field, value):
            continue
        if field["type"] in MULTI_CHOICE_TYPES:
            order = [c["id"] for c in field.get("choices", [])]
            kept[field["key"]] = [c for c in order if c in _selected(value)]
        elif field["type"] in CHOICE_TYPES:
            kept[field["key"]] = next(iter(_selected(value)))
        else:
            kept[field["key"]] = _clean_entry_value(field, value)
    for group in repeatable_groups(schema):
        entries = repeat_entries(group, answers)
        if group["sectionId"] not in shown or not entries:
            continue
        kept[group["answerKey"]] = [
            {f["key"]: _clean_entry_value(f, entry[f["key"]]) for f in group["fields"] if _text(entry[f["key"]])}
            for entry in entries
        ]
    return kept


def country_answers(schema: Dict[str, Any], answers: Dict[str, Any]) -> Dict[str, Dict[str, str]]:
    """{key: {name, code}} for visible country answers, stored beside the answers in the snapshot.

    Additional group entries use their validation id (`repeat:s2.q12.0.s2.q12g`) as the key.
    """
    answers = answers if isinstance(answers, dict) else {}
    derived: Dict[str, Dict[str, str]] = {}
    for fid in visible_field_ids(schema, answers):
        field = schema["fields"][fid]
        country = resolve_country(answers.get(field["key"])) if is_country_field(field) else None
        if country:
            derived[field["key"]] = country
    kept = visible_answers(schema, answers)
    for group in repeatable_groups(schema):
        for i, entry in enumerate(kept.get(group["answerKey"]) or []):
            for field in group["fields"]:
                country = resolve_country(entry.get(field["key"])) if is_country_field(field) else None
                if country:
                    derived[repeat_field_id(group, i, field["key"])] = country
    return derived


def entries_not_in_form(schema: Dict[str, Any], answers: Dict[str, Any]) -> List[str]:
    """Titles of submitted additional entries whose group has no overflow question in the Jira form."""
    kept = visible_answers(schema, answers)
    missing = []
    for group in repeatable_groups(schema):
        if not group["overflowField"]:
            missing += [entry_title(group, i + 2) for i in range(len(kept.get(group["answerKey"]) or []))]
    return missing


def jira_answers(schema: Dict[str, Any], answers: Dict[str, Any], clear_hidden: bool = False) -> Dict[str, Dict[str, Any]]:
    """Jira Forms `answers` payload ({questionId: FormAnswer}) for the visible answers.

    Additional repeatable-group entries are written to the group's overflow question, if the form
    has one. clear_hidden blanks every other supported question, for re-saving a reopened form
    whose previous answers may belong to branches that are now hidden.
    """
    kept = visible_answers(schema, answers)
    for group in repeatable_groups(schema):
        entries = kept.get(group["answerKey"])
        if group["overflowField"] and entries:
            kept[group["overflowField"]["key"]] = overflow_text(group, entries)
    payload: Dict[str, Dict[str, Any]] = {}
    for fid, field in schema.get("fields", {}).items():
        if field["type"] == "unsupported" or not field.get("sectionId"):
            continue
        value = kept.get(field["key"])
        if value is None:
            if clear_hidden:
                payload[fid] = {"choices": []} if field["type"] in CHOICE_TYPES else {"text": ""}
            continue
        if field["type"] in CHOICE_TYPES:
            payload[fid] = {"choices": value if isinstance(value, list) else [value]}
        elif field["type"] == "date":
            payload[fid] = {"date": value}
        else:
            payload[fid] = {"text": value}
    return payload


def format_answer(field: Dict[str, Any], value: Any) -> str:
    if value in (None, "", []):
        return "—"
    if field["type"] in CHOICE_TYPES:
        labels = {c["id"]: c["label"] for c in field.get("choices", [])}
        return "; ".join(labels.get(v, v) for v in (value if isinstance(value, list) else [value]))
    return str(value)


def spans_text(spans: Any) -> str:
    return " ".join("".join(s.get("text") or "" for s in spans or [] if isinstance(s, dict)).split())


def _same_text(a: str, b: str) -> bool:
    return " ".join((a or "").split()).casefold() == " ".join((b or "").split()).casefold()


def answered_content(schema: Dict[str, Any], answers: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Visible answered questions with their Jira Form headings and Normal text, in form order.

    Returns [{id, title, items}] per navigation group. Items are
    {"kind": "heading", "level", "content"} and {"kind": "text", "content"} (Jira content, `content`
    holds rich-text spans), {"kind": "entry", "title"} (repeatable group entry) and
    {"kind": "field", "key", "label", "answer"}. Only visible sections are walked, so content of hidden
    conditional sections is never included. Groups without answers are omitted, and a heading that
    repeats the group title is not listed twice. Mirrors jiraReviewGroups() in jiraFormEngine.ts.
    """
    kept = visible_answers(schema, answers)
    fields = schema.get("fields", {})
    skipped = overflow_field_ids(schema)
    groups = repeatable_groups(schema)
    group_of_field = {f["id"]: g for g in groups for f in g["fields"]}
    seen: Dict[str, int] = {}

    def field_item(field: Dict[str, Any], value: Any, key: str) -> Dict[str, Any]:
        label = " ".join(p for p in (display_number(field), field["label"]) if p)
        return {"kind": "field", "key": key, "label": label, "answer": format_answer(field, value)}

    def walk(blocks: List[Dict[str, Any]], items: List[Dict[str, Any]]) -> None:
        for block in blocks or []:
            kind = block.get("type")
            if kind == "field":
                field = fields.get(block.get("fieldId"))
                if not field or field["id"] in skipped:
                    continue
                group = group_of_field.get(field["id"])
                if group and not seen.get(group["key"]):
                    items.append({"kind": "entry", "title": entry_title(group, 1)})
                if field["key"] in kept:
                    items.append(field_item(field, kept[field["key"]], field["key"]))
                if not group:
                    continue
                seen[group["key"]] = seen.get(group["key"], 0) + 1
                if seen[group["key"]] != len(group["fields"]):
                    continue
                for i, entry in enumerate(kept.get(group["answerKey"]) or []):
                    items.append({"kind": "entry", "title": entry_title(group, i + 2)})
                    items += [field_item(f, entry[f["key"]], repeat_field_id(group, i, f["key"])) for f in group["fields"] if f["key"] in entry]
            elif kind == "heading":
                if spans_text(block.get("content")):
                    items.append({"kind": "heading", "level": int(block.get("level") or 3), "content": block["content"]})
            elif kind == "paragraph":
                if spans_text(block.get("content")):
                    items.append({"kind": "text", "content": block["content"]})
            elif kind == "list":
                for i, item in enumerate(block.get("items") or []):
                    marker = f"{int(block.get('start') or 1) + i}. " if block.get("ordered") else "• "
                    lead = next((b for b in item if b.get("type") == "paragraph" and spans_text(b.get("content"))), None)
                    if lead is not None:
                        items.append({"kind": "text", "content": [{"text": marker}, *lead["content"]]})
                    walk([b for b in item if b is not lead], items)
            elif kind == "columns":
                for column in block.get("columns") or []:
                    walk(column.get("content"), items)
            elif kind == "table":
                for row in block.get("rows") or []:
                    for cell in row:
                        walk(cell.get("content"), items)
            elif kind in ("panel", "quote"):
                walk(block.get("content"), items)
            elif kind in ("code", "unsupported") and _text(block.get("text")):
                items.append({"kind": "text", "content": [{"text": block["text"]}]})

    by_section = {s["id"]: s for s in visible_sections(schema, answers)}
    result = []
    for group in schema.get("groups", []):
        items: List[Dict[str, Any]] = []
        for sid in group["sectionIds"]:
            if sid in by_section:
                walk(by_section[sid].get("elements"), items)
        # An entry title whose questions are all unanswered has nothing under it.
        items = [it for i, it in enumerate(items) if it["kind"] != "entry" or (i + 1 < len(items) and items[i + 1]["kind"] == "field")]
        if not any(it["kind"] == "field" for it in items):
            continue
        duplicate = next((i for i, it in enumerate(items) if it["kind"] == "heading" and _same_text(spans_text(it["content"]), group["title"])), None)
        if duplicate is not None:
            items.pop(duplicate)
        result.append({"id": group["id"], "title": group["title"], "items": items})
    return result
