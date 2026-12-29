"""Repeatable question groups and country questions on the live UAT Jira Forms.

Fixtures are trimmed from the live UAT forms (normalized by jira_forms.normalize_form):
U.S. Person v0.0 "Company & Preparer" + "Section I", Full EPCI v4.0 "Section II".
"""

import copy
import json
from pathlib import Path
from unittest.mock import patch

import pytest

from features.jira.services.evaluation import jira_form_submission
from features.jira.services.evaluation import jira_form_engine as engine

FIXTURES = Path(__file__).parent / "fixtures"


def _schema(name):
    return json.loads((FIXTURES / f"jira_schema_{name}_groups.json").read_text(encoding="utf-8"))


@pytest.fixture
def us_person():
    return _schema("us_person")


@pytest.fixture
def epci():
    return _schema("full_epci")


def _field(schema, key):
    return engine.fields_by_key(schema)[key]


def _group(schema, key):
    return next(g for g in engine.repeatable_groups(schema) if g["key"] == key)


def _with_overflow(schema, key, beside, max_length=None):
    schema = copy.deepcopy(schema)
    anchor = _field(schema, beside)
    schema["fields"]["900"] = {
        **anchor, "id": "900", "key": key, "type": "textarea", "jiraType": "tl", "label": "Additional",
        "required": False, "validation": {"maxLength": max_length} if max_length else {},
    }
    next(s for s in schema["sections"] if s["id"] == anchor["sectionId"])["fieldIds"].append("900")
    return schema


def _consignee(name, country="DE"):
    return {"s2.q12a": name, "s2.q12b": "Distributor", "s2.q12c": "1 Main St", "s2.q12d": "Berlin",
            "s2.q12e": "", "s2.q12f": "10115", "s2.q12g": country}


def _repeat_issues(schema, answers):
    return [i for i in engine.validate_answers(schema, answers) if i["questionId"].startswith("repeat:")]


# ─── Country questions ───────────────────────────────────────────────────────

def test_every_country_question_of_both_forms_uses_the_picker(us_person, epci):
    flagged = lambda schema: sorted(f["key"] for f in schema["fields"].values() if engine.is_country_field(f))
    assert flagged(us_person) == sorted(["s1.q1avi", "s1.q2avi", "s2.q3f", "s2.q10f", "s2.q12g", "s2.q16f"])
    assert flagged(epci) == sorted(["s2.q3f", "s2.q9f", "s2.q11g", "s2.q15f"])
    for schema in (us_person, epci):
        assert {f["label"] for f in schema["fields"].values() if engine.is_country_field(f)} == {"Country"}


def test_country_answers_are_sent_to_jira_as_names(us_person):
    answers = {"s2.q3f": "DE", "s2.q12g": "france"}
    assert engine.value_issue(_field(us_person, "s2.q12g"), "Atlantis") == "must be a valid country"
    payload = engine.jira_answers(us_person, answers)
    assert payload[_field(us_person, "s2.q3f")["id"]] == {"text": "Germany"}
    assert payload[_field(us_person, "s2.q12g")["id"]] == {"text": "France"}


# ─── Repeatable groups ───────────────────────────────────────────────────────

def test_groups_resolve_on_both_forms(us_person, epci):
    assert [(g["key"], g["itemLabel"], len(g["fields"])) for g in engine.repeatable_groups(us_person)] == [
        ("s1.q1a", "Parent company", 7), ("s2.q12", "Consignee", 7),
    ]
    consignee = _group(epci, "s2.q11")
    assert "s2.qde" in [f["key"] for f in consignee["fields"]] and consignee["overflowField"] is None


def test_group_with_missing_questions_is_not_repeatable(us_person):
    us_person["fields"].pop(_field(us_person, "s2.q12a")["id"])
    assert [g["key"] for g in engine.repeatable_groups(us_person)] == ["s1.q1a"]


def test_each_entry_is_validated_independently(us_person):
    issues = _repeat_issues(us_person, {"repeat:s2.q12": [_consignee("Beta"), {**_consignee("Gamma"), "s2.q12a": " ", "s2.q12g": "Atlantis"}]})
    assert [i["questionId"] for i in issues] == ["repeat:s2.q12.1.s2.q12a", "repeat:s2.q12.1.s2.q12g"]
    assert '"Consignee #3 – Legal Name" is required' in issues[0]["message"] and issues[0]["sectionId"] == "s2"


@pytest.mark.parametrize("value, question", [("Beta", "repeat:s2.q12"), (["x"], "repeat:s2.q12.0"), ([{"s2.q12a": 5}], "repeat:s2.q12.0.s2.q12a")])
def test_malformed_group_answers_are_rejected(us_person, value, question):
    assert question in [i["questionId"] for i in _repeat_issues(us_person, {"repeat:s2.q12": value})]


def test_too_many_entries_are_rejected(us_person):
    entries = [_consignee(f"C{i}") for i in range(engine.MAX_GROUP_ENTRIES)]
    assert any("at most 50 consignees" in i["message"] for i in _repeat_issues(us_person, {"repeat:s2.q12": entries}))


def test_visible_answers_keep_entries_and_drop_hidden_groups(us_person):
    answers = {"s1.q1": "1", "repeat:s1.q1a": [{"s1.q1ai": " Parent Two ", "s1.q1avi": "jp", "s1.q1aiv": ""}],
               "repeat:s2.q12": [_consignee("Beta")], "s2.q12h": "client supplied"}
    kept = engine.visible_answers(us_person, answers)
    assert kept["repeat:s1.q1a"] == [{"s1.q1ai": "Parent Two", "s1.q1avi": "Japan"}]
    assert kept["repeat:s2.q12"][0]["s2.q12g"] == "Germany" and "s2.q12e" not in kept["repeat:s2.q12"][0]
    assert engine.country_answers(us_person, answers)["repeat:s1.q1a.0.s1.q1avi"] == {"name": "Japan", "code": "JP"}
    hidden = {**answers, "s1.q1": "2", "repeat:s1.q1a": [{}]}
    assert "repeat:s1.q1a" not in engine.visible_answers(us_person, hidden)
    assert not [i for i in _repeat_issues(us_person, hidden) if i["questionId"].startswith("repeat:s1.q1a")]


def test_overflow_question_receives_additional_entries(us_person):
    schema = _with_overflow(us_person, "s2.q12h", "s2.q12a")
    answers = {"s2.q12a": "Alpha", "repeat:s2.q12": [_consignee("Beta")], "s2.q12h": "ignored client value"}
    assert "s2.q12h" not in engine.visible_answers(schema, answers)
    payload = engine.jira_answers(schema, answers)
    # Same text as overflowText() in starling/src/utils/evaluation/jiraFormEngine.ts.
    assert payload["900"] == {"text": "Consignee #2\nLegal Name: Beta\nRole: Distributor\nStreet Address: 1 Main St\nCity: Berlin\n"
                                      "State / province: —\nZIP / postal code: 10115\nCountry: Germany"}
    assert payload[_field(schema, "s2.q12a")["id"]] == {"text": "Alpha"}
    assert engine.entries_not_in_form(schema, answers) == []
    assert engine.jira_answers(schema, {"s2.q12a": "Alpha"}, clear_hidden=True)["900"] == {"text": ""}


def test_overflow_size_is_enforced(us_person):
    schema = _with_overflow(us_person, "s2.q12h", "s2.q12a", max_length=200)
    assert _repeat_issues(schema, {"repeat:s2.q12": [_consignee("Beta")]}) == []
    issues = _repeat_issues(schema, {"repeat:s2.q12": [_consignee("Beta"), _consignee("Gamma")]})
    assert "the Jira form holds 200" in issues[0]["message"]


def test_entries_without_an_overflow_question_are_reported_not_dropped(epci):
    answers = {"s2.q11a": "Alpha", "repeat:s2.q11": [{"s2.q11a": "Beta"}, {"s2.q11a": "Gamma"}]}
    assert engine.entries_not_in_form(epci, answers) == ["Consignee #2", "Consignee #3"]
    (group,) = engine.answered_content(epci, answers)
    rows = [(it["kind"], it.get("title") or it.get("label"), it.get("answer")) for it in group["items"] if it["kind"] in ("entry", "field")]
    assert rows == [
        ("entry", "Consignee #1", None), ("field", "Legal Name", "Alpha"),
        ("entry", "Consignee #2", None), ("field", "Legal Name", "Beta"),
        ("entry", "Consignee #3", None), ("field", "Legal Name", "Gamma"),
    ]


def _description(schema, raw_answers):
    from features.jira.services.evaluation.intake_validation import build_description_adf

    intake = {"path": "online", "customer": {}, "license": {}, "geolocation": {}, "answers": engine.visible_answers(schema, raw_answers)}
    return build_description_adf(intake, schema)["content"]


def _blocks_text(blocks):
    from features.jira.services.evaluation.jira_forms import adf_text

    return [(b["type"], adf_text(b)) for b in blocks]


def test_description_lists_every_entry(us_person):
    blocks = _blocks_text(_description(us_person, {"s1.q1": "1", "s1.q1ai": "Parent One", "repeat:s1.q1a": [{"s1.q1ai": "Parent Two"}]}))
    start = blocks.index(("paragraph", "Parent company #1"))
    assert blocks[start:start + 3] == [
        ("paragraph", "Parent company #1"),
        ("bulletList", "Legal name: Parent One"),
        ("paragraph", "Parent company #2"),
    ]
    assert blocks[start + 3] == ("bulletList", "Legal name: Parent Two")


def test_description_keeps_jira_headings_and_normal_text_in_form_order(us_person):
    answers = {"s1.q1": "1", "s1.q1ai": "Parent One", "s2.q1": "Chips", "s2.q12a": "Alpha", "repeat:s2.q12": [_consignee("Beta")]}
    blocks = [(kind, " ".join(t.split())) for kind, t in _blocks_text(_description(us_person, answers))]
    text = [t for _, t in blocks]
    # Group titles are listed once; Jira headings and Normal text keep their place before the questions.
    assert text.count("Company & Preparer") == 1 and text.count("Section I – Business & End Use") == 1
    order = [
        "Company & Preparer",
        "Parent company, controlling entity and preparer information.",
        "1a. Parent company(s)/organization(s)",
        "Parent company #1",
        "Section I – Business & End Use",
        "General nature of your business and the specific end use of the GF MIPS items.",
    ]
    positions = [next(i for i, t in enumerate(text) if t.startswith(o)) for o in order]
    assert positions == sorted(positions)
    assert ("heading", "Company & Preparer") in blocks
    consignees = next(i for i, t in enumerate(text) if t.startswith("12. Complete list of the legal entity names"))
    assert text[consignees + 1:consignees + 5] == [
        "Consignee #1", "Legal Name: Alpha", "Consignee #2",
        "Legal Name: Beta Role: Distributor Street Address: 1 Main St City: Berlin ZIP / postal code: 10115 Country: Germany",
    ]


def test_description_excludes_hidden_sections_and_their_text(us_person):
    shown = [t for _, t in _blocks_text(_description(us_person, {"s1.q1": "1", "s1.q1ai": "Parent One"}))]
    hidden = [t for _, t in _blocks_text(_description(us_person, {"s1.q1": "2", "s1.q1ai": "Parent One"}))]
    assert any(t.startswith("1a. Parent company") for t in shown)
    assert not any(t.startswith("1a. Parent company") or "Parent One" in t or t == "Parent company #1" for t in hidden)
    assert len(hidden) == len(set(hidden))


def _layout_sizes(schema, raw_answers):
    """Description size with bulleted answers, with answer lines, and with answer lines but no Normal text."""
    from features.jira.services.evaluation import intake_validation

    header = _description(schema, raw_answers)[:7]  # intro + Request, Customer and Trade compliance
    answers = engine.visible_answers(schema, raw_answers)
    layouts = ({}, {"compact": True}, {"compact": True, "with_text": False})
    return [
        intake_validation.adf_size({"type": "doc", "version": 1, "content": header + intake_validation._questionnaire_blocks(schema, answers, **layout)})
        for layout in layouts
    ]


def test_description_compacts_answers_before_dropping_normal_text(us_person):
    from features.jira.services.evaluation import intake_validation
    from features.jira.services.evaluation.jira_forms import adf_text

    answers = {"s1.q1": "2", "s2.q1": "Chips", "s2.q2": "Evaluation"}
    normal_text = "General nature of your business and the specific end use of the GF MIPS items."
    bullets, lines, bare = _layout_sizes(us_person, answers)
    assert bullets > lines > bare

    # Bullets are kept whenever they fit.
    assert any(kind == "bulletList" and "Chips" in t for kind, t in _blocks_text(_description(us_person, answers)))
    with patch.object(intake_validation, "DESCRIPTION_LIMIT", lines):
        blocks = _description(us_person, answers)
    assert intake_validation.adf_size({"type": "doc", "version": 1, "content": blocks}) <= lines
    assert normal_text in [adf_text(b) for b in blocks]
    answer_lines = next(b for b in blocks if "Chips" in adf_text(b))
    assert answer_lines["type"] == "paragraph" and {"type": "hardBreak"} in answer_lines["content"]
    assert "Evaluation" in adf_text(answer_lines)

    with patch.object(intake_validation, "DESCRIPTION_LIMIT", bare):
        text = [adf_text(b) for b in _description(us_person, answers)]
    assert normal_text not in text
    assert "Section I – Business & End Use" in text and any("Chips" in t and "Evaluation" in t for t in text)


def test_description_rich_text_becomes_valid_adf():
    from features.jira.services.evaluation.intake_validation import _adf_inline

    spans = [{"text": "See "}, {"text": "terms", "href": "https://example.com", "marks": ["strong", "code"]}, {"text": "\nline two\n"}]
    assert _adf_inline(spans) == [
        {"type": "text", "text": "See "},
        {"type": "text", "text": "terms", "marks": [{"type": "code"}, {"type": "link", "attrs": {"href": "https://example.com"}}]},
        {"type": "hardBreak"},
        {"type": "text", "text": "line two"},
    ]


# ─── Persistence ─────────────────────────────────────────────────────────────

class FakeForms:
    """In-memory Jira Forms API whose design matches the schema; long text comes back whitespace-normalized."""

    def __init__(self, schema):
        self.schema, self.form, self.calls = schema, None, []
        self.design = {"questions": {f["id"]: {"type": f["jiraType"], "questionKey": f["key"]} for f in schema["fields"].values()}}

    async def __call__(self, method, path, json_body=None, operation=""):
        self.calls.append(operation)
        if method == "GET" and path.endswith("/form"):
            return [{"id": "f1", "formTemplate": {"id": self.schema["formId"]}, "submitted": self.form["status"] == "s"}] if self.form else []
        if method == "POST":
            self.form = {"status": "o", "answers": {}}
            return {"id": "f1"}
        if method == "GET":
            return {"design": self.design, "state": {"status": self.form["status"], "answers": self.form["answers"]}}
        if path.endswith("/action/submit"):
            self.form["status"] = "s"
            return {"status": "submitted"}
        if path.endswith("/action/reopen"):
            self.form["status"] = "o"
            return {}
        stored = {q: ({"text": " ".join(a["text"].split())} if "text" in a else a) for q, a in json_body["answers"].items()}
        self.form["answers"] = {**self.form["answers"], **stored}
        return {}


async def test_all_entries_reach_the_jira_form_overflow_question(us_person):
    schema = _with_overflow(us_person, "s2.q12h", "s2.q12a")
    answers = engine.visible_answers(schema, {"s2.q12a": "Alpha", "repeat:s2.q12": [_consignee("Beta"), _consignee("Gamma", "FR")]})
    fake = FakeForms(schema)
    with patch.object(jira_form_submission, "forms_request", fake):
        state = await jira_form_submission.persist_answers("UN-1", schema, answers)
        assert state["status"] == "submitted" and state["verified"] and "groupEntriesNotInForm" not in state
        stored = fake.form["answers"]["900"]["text"]
        assert "Consignee #2 Legal Name: Beta" in stored and "Consignee #3 Legal Name: Gamma" in stored and "France" in stored
        fake.calls.clear()
        retry = await jira_form_submission.persist_answers("UN-1", schema, answers)
    assert retry["status"] == "submitted" and fake.calls == ["list_issue_forms", "read_form"]


async def test_missing_overflow_question_is_recorded_on_the_state(us_person):
    answers = engine.visible_answers(us_person, {"s2.q12a": "Alpha", "repeat:s2.q12": [_consignee("Beta")]})
    fake = FakeForms(us_person)
    with patch.object(jira_form_submission, "forms_request", fake):
        state = await jira_form_submission.persist_answers("UN-1", us_person, answers)
    assert state["status"] == "submitted" and state["groupEntriesNotInForm"] == ["Consignee #2"]
    assert jira_form_submission.public_state(state)["groupEntriesNotInForm"] == ["Consignee #2"]
