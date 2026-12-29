"""Versioned questionnaire definitions and the rules that decide visibility and completeness.

The same JSON definitions are served to the frontend, which mirrors these rules for
live feedback. The backend remains authoritative at submission time.
"""

import json
import re
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from features.jira.services.evaluation.routing import FULL_TEMPLATE_ID, US_PERSON_TEMPLATE_ID

TEMPLATE_DIR = Path(__file__).parent / "questionnaires"
TEMPLATE_IDS = (US_PERSON_TEMPLATE_ID, FULL_TEMPLATE_ID)

TEXT_MAX = 255
TEXTAREA_MAX = 5000
FIXED_CHOICES = {
    "yes_no": ("yes", "no"),
    "certification": ("certify", "does_not_certify"),
    "acknowledgement": ("agree", "does_not_agree"),
}
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
COUNTRY_RE = re.compile(r"^[A-Z]{2}$")
PARTY_REQUIRED = ("legalName", "street", "city", "country")
PARTY_OPTIONAL = ("state", "postalCode", "website", "legalNameLocal")


class UnknownTemplateError(KeyError):
    pass


@lru_cache(maxsize=None)
def _load(template_id: str) -> str:
    if template_id not in TEMPLATE_IDS:
        raise UnknownTemplateError(template_id)
    return (TEMPLATE_DIR / f"{template_id}.json").read_text(encoding="utf-8")


def load_template(template_id: str) -> Dict[str, Any]:
    """Return a fresh copy so callers cannot mutate the cached definition."""
    return json.loads(_load(template_id))


def iter_questions(template: Dict[str, Any]):
    for section in template.get("sections", []):
        for question in section.get("questions", []):
            yield section, question


def question_options(template: Dict[str, Any], question: Dict[str, Any]) -> List[str]:
    if question.get("type") in FIXED_CHOICES:
        return list(FIXED_CHOICES[question["type"]])
    options = question.get("options")
    if options is None and question.get("optionSet"):
        options = (template.get("optionSets") or {}).get(question["optionSet"], [])
    return [str(option.get("value")) for option in options or []]


def _matches(condition: Dict[str, Any], answers: Dict[str, Any], visible: Set[str]) -> bool:
    if "all" in condition:
        return all(_matches(c, answers, visible) for c in condition["all"])
    if "any" in condition:
        return any(_matches(c, answers, visible) for c in condition["any"])
    target = condition.get("question")
    # A hidden question's stale answer must never reveal follow-ups.
    if not target or target not in visible:
        return False
    value = answers.get(target)
    if "equals" in condition:
        return value == condition["equals"]
    if "includes" in condition:
        return isinstance(value, list) and condition["includes"] in value
    return False


def visible_question_ids(template: Dict[str, Any], answers: Dict[str, Any]) -> List[str]:
    """Question ids in document order whose section and own conditions are met."""
    visible: Set[str] = set()
    ordered: List[str] = []
    for section in template.get("sections", []):
        section_condition = section.get("showIf")
        if section_condition and not _matches(section_condition, answers, visible):
            continue
        for question in section.get("questions", []):
            condition = question.get("showIf")
            if condition and not _matches(condition, answers, visible):
                continue
            visible.add(question["id"])
            ordered.append(question["id"])
    return ordered


def _text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _party_issue(party: Any, question: Dict[str, Any]) -> Optional[str]:
    if not isinstance(party, dict):
        return "is required"
    for key in PARTY_REQUIRED:
        if not _text(party.get(key)):
            return "requires legal name, street address, city and country"
    if not COUNTRY_RE.match(_text(party.get("country"))):
        return "has an invalid country"
    if question.get("includeRole") and not _text(party.get("role")):
        return "requires a role for every entry"
    for key in (*PARTY_REQUIRED, *PARTY_OPTIONAL, "role"):
        if len(_text(party.get(key))) > TEXT_MAX:
            return f"exceeds {TEXT_MAX} characters"
    return None


def value_issue(template: Dict[str, Any], question: Dict[str, Any], value: Any) -> Optional[str]:
    """Return a short problem description, or None when the visible answer is complete."""
    qtype = question.get("type")
    if qtype in ("text", "textarea", "email", "phone", "date", "number"):
        text = _text(value)
        if not text:
            return "is required"
        limit = TEXTAREA_MAX if qtype == "textarea" else TEXT_MAX
        if len(text) > limit:
            return f"exceeds {limit} characters"
        if qtype == "email" and not EMAIL_RE.match(text):
            return "must be a valid email address"
        if qtype == "phone" and len(re.sub(r"\D", "", text)) < 7:
            return "must be a valid phone number"
        if qtype == "date":
            if not DATE_RE.match(text):
                return "must be a valid date"
            try:
                date.fromisoformat(text)
            except ValueError:
                return "must be a valid date"
        if qtype == "number":
            try:
                if float(text) < 0:
                    return "must be zero or greater"
            except ValueError:
                return "must be a number"
        return None
    if qtype in ("yes_no", "certification", "acknowledgement", "single_choice"):
        return None if value in question_options(template, question) else "is required"
    if qtype == "multi_choice":
        options = set(question_options(template, question))
        if not isinstance(value, list) or not value:
            return "requires at least one selection"
        return None if all(item in options for item in value) else "has an invalid selection"
    if qtype == "confirm":
        return None if value is True else "must be confirmed"
    if qtype == "party":
        return _party_issue(value, question)
    if qtype == "party_list":
        if not isinstance(value, list) or not value:
            return "requires at least one entry"
        for item in value:
            problem = _party_issue(item, question)
            if problem:
                return problem
        return None
    return "has an unsupported question type"


def validate_answers(template: Dict[str, Any], answers: Dict[str, Any]) -> List[Dict[str, str]]:
    """Every visible question is required; hidden follow-ups are ignored."""
    answers = answers if isinstance(answers, dict) else {}
    visible = set(visible_question_ids(template, answers))
    issues: List[Dict[str, str]] = []
    for section, question in iter_questions(template):
        if question["id"] not in visible:
            continue
        problem = value_issue(template, question, answers.get(question["id"]))
        if problem:
            issues.append({
                "sectionId": section["id"],
                "questionId": question["id"],
                "message": f"{section['title']}: \"{_short(question['label'])}\" {problem}.",
            })
    return issues


def visible_answers(template: Dict[str, Any], answers: Dict[str, Any]) -> Dict[str, Any]:
    """Drop answers to hidden questions so stale branches are never submitted to GTC."""
    answers = answers if isinstance(answers, dict) else {}
    return {qid: answers[qid] for qid in visible_question_ids(template, answers) if qid in answers}


def attention_items(template: Dict[str, Any], answers: Dict[str, Any]) -> List[Tuple[str, str]]:
    """Answers GTC should notice first: "Yes" to restricted activities and any non-certification."""
    visible = set(visible_question_ids(template, answers))
    flagged: List[Tuple[str, str]] = []
    for section, question in iter_questions(template):
        if question["id"] not in visible:
            continue
        value = answers.get(question["id"])
        if value in ("does_not_certify", "does_not_agree"):
            flagged.append((section["title"], _short(question["label"], 140)))
        elif value == "yes" and section["id"] == "restricted_activities":
            flagged.append((section["title"], _short(question["label"], 140)))
    return flagged


def _short(label: str, limit: int = 90) -> str:
    label = " ".join((label or "").split())
    return label if len(label) <= limit else label[: limit - 1].rstrip() + "…"
