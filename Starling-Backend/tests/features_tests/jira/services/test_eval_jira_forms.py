"""APINTAKE-49 Jira Forms questionnaires: normalization, conditions, validation, routing and persistence.

Fixtures are the real UAT form templates returned by
GET /jira/forms/cloud/{cloudId}/project/UN/form/{formId}.
"""

import copy
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.responses import JSONResponse

from features.jira.schemas import EvalIntake
from features.jira.services.evaluation import intake_service, ip_verification, jira_form_submission, jira_forms
from features.jira.services.evaluation import jira_form_engine as engine
from features.jira.services.evaluation.routing import FULL_TEMPLATE_ID, US_PERSON_TEMPLATE_ID

FIXTURES = Path(__file__).parent / "fixtures"
EPCI_ID = "bf75357b-7c91-45bb-80a0-670a15152a7d"
US_ID = "e979dc71-d8fe-44af-b53c-2397fd767a21"
EMAIL = "requestor@example.com"
SESSION = {"email": EMAIL, "displayName": "Requestor"}


def _raw(name):
    return json.loads((FIXTURES / f"jira_form_{name}.json").read_text(encoding="utf-8"))


@pytest.fixture
def epci():
    return jira_forms.normalize_form(_raw("full_epci_v4_0"), FULL_TEMPLATE_ID)


@pytest.fixture
def us_person():
    return jira_forms.normalize_form(_raw("us_person_v0_0"), US_PERSON_TEMPLATE_ID)


def _field(schema, key):
    return engine.fields_by_key(schema)[key]


def _epci_answers(**overrides):
    answers = {
        "s1.q1": "2", "s1.q2": "2", "s1.q8": "2",
        "s2.q1": "Business", "s2.q3a": "Acme", "s2.q3b": "1 Main St", "s2.q3c": "Austin",
        "s2.q4": ["1"], "s2.q5": "Program", "s2.q6": "2", "s2.q7": "2", "s2.q8": "System",
    }
    answers.update(overrides)
    return answers


def _without_country_issue(issues):
    # The UAT "Country" dropdown (s2.q3f) has no options configured yet.
    return [i for i in issues if i["questionId"] != "s2.q3f"]


# ─── Normalization ───────────────────────────────────────────────────────────

def test_full_epci_form_normalizes_sections_groups_and_metadata(epci):
    assert (epci["formId"], epci["templateId"], epci["source"]) == (EPCI_ID, FULL_TEMPLATE_ID, "jira_forms")
    assert epci["name"].startswith("Eval License") and epci["updated"]
    assert [(g["id"], g["title"], g["sectionIds"]) for g in epci["groups"]] == [
        ("s1", "Section I – Restricted Activities", ["1", "2"]),
        ("s2", "Section II – Business & End Use", ["3", "4", "5", "6"]),
    ]
    sections = {s["id"]: s for s in epci["sections"]}
    assert sections["2"]["conditional"] and sections["5"]["conditional"] and not sections["1"]["conditional"]
    assert [b["type"] for b in sections["1"]["elements"]][:2] == ["heading", "paragraph"]
    assert not epci["errors"]


def test_us_person_form_loads_without_sections(us_person):
    assert us_person["formId"] == US_ID
    assert [g["sectionIds"] for g in us_person["groups"]] == [["0"]]
    field = _field(us_person, "s1.q1")
    assert (field["type"], field["number"], field["required"]) == ("textarea", "1", True)


def test_field_keys_numbers_and_rich_text_are_preserved(epci):
    q8, q8a, q3a = _field(epci, "s1.q8"), _field(epci, "s1.q8a"), _field(epci, "s2.q3a")
    assert (q8["id"], q8["number"], q8["type"], q8["required"]) == ("3", "8", "radio", True)
    assert (q8a["number"], q8a["type"], q8a["required"]) == ("8a", "textarea", False)
    assert q8a["label"].startswith("Describe the activities")
    assert (q3a["number"], q3a["label"]) == (None, "Legal name")
    q7 = _field(epci, "s2.q7")
    assert "<small>" not in q7["label"] and q7["note"].startswith("600 series ECCNs")


def test_two_column_layout_and_ordered_instructions_are_kept(epci):
    section = next(s for s in epci["sections"] if s["id"] == "3")
    columns = [b for b in section["elements"] if b["type"] == "columns"]
    assert [[c["width"] for c in b["columns"]] for b in columns] == [[50.0, 50.0]] * 3
    assert [[[x.get("fieldId") for x in c["content"]] for c in b["columns"]] for b in columns][1] == [["11"], ["12"]]
    lists = [b for b in section["elements"] if b["type"] == "list"]
    assert lists[0]["ordered"] and lists[0]["start"] == 3


def test_conditions_are_normalized_from_jira(epci):
    condition = epci["conditions"]["5"]
    assert condition["effect"] == "show" and condition["sectionIds"] == ["2"] and condition["supported"]
    assert condition["groups"] == [{"operator": "AND", "checks": [{"fieldId": "3", "type": "SOME_OF", "values": ["1"], "fieldKey": "s1.q8"}]}]


def test_choice_field_without_options_is_reported(epci):
    assert any(w["code"] == "choices_missing" and w["ref"] == "16" for w in epci["warnings"])


def test_missing_and_duplicate_keys_fall_back_to_jira_ids():
    raw = _raw("us_person_v0_0")
    raw["design"]["questions"]["1"]["questionKey"] = ""
    raw["design"]["questions"]["2"] = {**raw["design"]["questions"]["1"], "questionKey": "s1.q2"}
    raw["design"]["questions"]["3"] = {**raw["design"]["questions"]["1"], "questionKey": "s1.q2"}
    content = raw["design"]["layout"][0]["content"]
    for qid in (2, 3):
        content.append({"type": "extension", "attrs": {"extensionKey": "question", "parameters": {"id": qid}}})
    schema = jira_forms.normalize_form(raw, US_PERSON_TEMPLATE_ID)
    assert [schema["fields"][q]["key"] for q in ("1", "2", "3")] == ["jira:1", "s1.q2", "jira:3"]
    assert {w["code"] for w in schema["warnings"]} >= {"missing_key", "duplicate_key"}


def test_unsupported_content_and_field_types_are_reported_not_dropped():
    raw = _raw("us_person_v0_0")
    raw["design"]["questions"]["1"]["type"] = "at"
    raw["design"]["layout"][0]["content"].append({"type": "mediaSingle", "content": [{"type": "text", "text": "diagram"}]})
    schema = jira_forms.normalize_form(raw, US_PERSON_TEMPLATE_ID)
    assert schema["fields"]["1"]["type"] == "unsupported"
    assert schema["sections"][0]["elements"][-1] == {"type": "unsupported", "adfType": "mediaSingle", "text": "diagram"}
    assert {w["code"] for w in schema["warnings"]} >= {"unsupported_field_type", "unsupported_content"}
    issues = engine.validate_answers(schema, {})
    assert "unsupported Jira field type" in issues[0]["message"]


# ─── Conditional visibility & numbering ──────────────────────────────────────

def test_yes_shows_and_no_hides_the_conditional_question(epci):
    assert "4" in engine.visible_field_ids(epci, {"s1.q8": "1"})
    assert "4" not in engine.visible_field_ids(epci, {"s1.q8": "2"})
    assert "4" not in engine.visible_field_ids(epci, {})


def test_changing_yes_to_no_drops_the_stale_answer(epci):
    answers = _epci_answers(**{"s1.q8": "1", "s1.q8a": "Details"})
    assert engine.visible_answers(epci, answers)["s1.q8a"] == "Details"
    answers["s1.q8"] = "2"
    assert "s1.q8a" not in engine.visible_answers(epci, answers)
    assert "s1.q8a" not in json.dumps(engine.jira_answers(epci, answers))


def test_numbers_come_from_jira_and_never_shift(epci):
    hidden = engine.answered_content(epci, _epci_answers())
    shown = engine.answered_content(epci, _epci_answers(**{"s1.q8": "1", "s1.q8a": "Details"}))
    labels_hidden = [it["label"] for g in hidden for it in g["items"] if it["kind"] == "field"]
    labels_shown = [it["label"] for g in shown for it in g["items"] if it["kind"] == "field"]
    assert any(l.startswith("8. ") for l in labels_hidden) and not any(l.startswith("8a.") for l in labels_hidden)
    assert any(l.startswith("8a. ") for l in labels_shown)
    assert [l for l in labels_shown if not l.startswith("8a.")] == labels_hidden


def _chain_form(condition_b=None):
    """q1 → section 1 (q2) shown when q1=Yes → section 2 (q3) shown when q2=Yes."""
    yes_no = [{"id": "1", "label": "Yes"}, {"id": "2", "label": "No"}]
    q = lambda key, ftype="cs": {"label": key, "questionKey": key, "type": ftype, "choices": yes_no if ftype == "cs" else [], "validation": {"rq": True}}
    ext = lambda qid: {"type": "extension", "attrs": {"extensionKey": "question", "parameters": {"id": qid}}}
    check = lambda fid, kind="SOME_OF", values=("1",): {"fieldId": fid, "type": kind, "constraint": list(values)}
    return {
        "id": "00000000-0000-0000-0000-000000000001",
        "updated": "2026-01-01T00:00:00Z",
        "design": {
            "settings": {"name": "Chain"},
            "questions": {"1": q("s1.q1"), "2": q("s1.q2"), "3": q("s1.q3", "ts"), "4": q("s1.q4")},
            "layout": [
                {"type": "doc", "content": [ext(1), ext(4)]},
                {"type": "doc", "content": [ext(2)]},
                {"type": "doc", "content": [ext(3)]},
            ],
            "sections": {"1": {"sectionType": "b", "conditions": ["a"]}, "2": {"sectionType": "b", "conditions": ["b"]}},
            "conditions": {
                "a": {"i": {"operator": "OR", "groups": [{"operator": "AND", "checks": [check("1")]}]}, "o": {"sIds": ["1"], "t": "sh"}},
                "b": condition_b or {"i": {"operator": "OR", "groups": [{"operator": "AND", "checks": [check("2")]}]}, "o": {"sIds": ["2"], "t": "sh"}},
            },
        },
    }


def test_chained_conditions_ignore_stale_hidden_answers():
    schema = jira_forms.normalize_form(_chain_form(), FULL_TEMPLATE_ID)
    assert engine.visible_field_ids(schema, {"s1.q1": "1", "s1.q2": "1"}) == ["1", "4", "2", "3"]
    # q2 still says "Yes", but it is hidden, so it must not reveal q3.
    assert engine.visible_field_ids(schema, {"s1.q1": "2", "s1.q2": "1"}) == ["1", "4"]


@pytest.mark.parametrize("operator, q2, q4, visible", [
    ("AND", "1", "1", True), ("AND", "1", "2", False), ("OR", "2", "1", True), ("OR", "2", "2", False),
])
def test_and_or_groups(operator, q2, q4, visible):
    groups = [
        {"operator": "AND", "checks": [{"fieldId": "2", "type": "SOME_OF", "constraint": ["1"]}]},
        {"operator": "AND", "checks": [{"fieldId": "4", "type": "SOME_OF", "constraint": ["1"]}]},
    ]
    schema = jira_forms.normalize_form(_chain_form({"i": {"operator": operator, "groups": groups}, "o": {"sIds": ["2"], "t": "sh"}}), FULL_TEMPLATE_ID)
    assert ("3" in engine.visible_field_ids(schema, {"s1.q1": "1", "s1.q2": q2, "s1.q4": q4})) is visible


def test_hide_conditions_and_none_of_checks():
    hide = {"i": {"operator": "OR", "groups": [{"operator": "AND", "checks": [{"fieldId": "2", "type": "NONE_OF", "constraint": ["1"]}]}]}, "o": {"sIds": ["2"], "t": "hide"}}
    schema = jira_forms.normalize_form(_chain_form(hide), FULL_TEMPLATE_ID)
    assert "3" in engine.visible_field_ids(schema, {"s1.q1": "1", "s1.q2": "1"})
    assert "3" not in engine.visible_field_ids(schema, {"s1.q1": "1", "s1.q2": "2"})


def test_unsupported_condition_blocks_submission():
    bad = {"i": {"operator": "OR", "groups": [{"operator": "AND", "checks": [{"fieldId": "2", "type": "MATCHES_REGEX", "constraint": ["x"]}]}]}, "o": {"sIds": ["2"], "t": "sh"}}
    schema = jira_forms.normalize_form(_chain_form(bad), FULL_TEMPLATE_ID)
    assert schema["errors"] and not schema["conditions"]["b"]["supported"]
    assert engine.validate_answers(schema, {})[0]["questionId"] == "questionnaireId"


# ─── Validation ──────────────────────────────────────────────────────────────

def test_required_visible_field_rejects_empty_answer(epci):
    issues = _without_country_issue(engine.validate_answers(epci, _epci_answers(**{"s2.q5": ""})))
    assert [i["questionId"] for i in issues] == ["s2.q5"]
    assert issues[0]["sectionId"] == "s2" and '"5. ' in issues[0]["message"]


def test_optional_visible_field_accepts_empty_answer(epci):
    assert _field(epci, "s2.q2")["required"] is False
    assert _without_country_issue(engine.validate_answers(epci, _epci_answers())) == []


def test_hidden_required_field_does_not_block(epci):
    schema = copy.deepcopy(epci)
    schema["fields"]["4"]["required"] = True  # make 8a required
    assert _without_country_issue(engine.validate_answers(schema, _epci_answers(**{"s1.q8": "2"}))) == []
    assert [i["questionId"] for i in _without_country_issue(engine.validate_answers(schema, _epci_answers(**{"s1.q8": "1"})))] == ["s1.q8a"]


@pytest.mark.parametrize("key, value", [("s1.q1", "9"), ("s2.q4", ["1", "99"]), ("s1.q1", ["1", "2"]), ("s2.q1", ["x"])])
def test_invalid_answers_are_rejected(epci, key, value):
    issues = _without_country_issue(engine.validate_answers(epci, _epci_answers(**{key: value})))
    assert [i["questionId"] for i in issues] == [key]


def test_required_dropdown_without_options_is_a_configuration_issue(epci):
    issue = next(i for i in engine.validate_answers(epci, _epci_answers()) if i["questionId"] == "s2.q3f")
    assert "no answer options configured in Jira" in issue["message"]


def test_jira_answer_payload_uses_field_ids_and_choice_ids(epci):
    payload = engine.jira_answers(epci, _epci_answers(**{"s2.q4": ["4", "1"]}))
    assert payload["3"] == {"choices": ["2"]}
    assert payload["18"] == {"choices": ["1", "4"]}
    assert payload["6"] == {"text": "Business"}
    cleared = engine.jira_answers(epci, _epci_answers(), clear_hidden=True)
    assert cleared["4"] == {"text": ""} and cleared["16"] == {"choices": []}


@pytest.fixture
def epci_country(epci):
    """Full EPCI after s2.q3f is switched to Short text in Jira."""
    schema = copy.deepcopy(epci)
    field = schema["fields"]["16"]
    field.update({"type": "text", "jiraType": "ts", "choices": []})
    return schema


@pytest.mark.parametrize("value, name, code", [("DE", "Germany", "DE"), ("germany", "Germany", "DE"), ("Taiwan", "Taiwan", "TW"), ("xk", "Kosovo", "XK")])
def test_country_answer_is_validated_and_resolved(epci_country, value, name, code):
    answers = _epci_answers(**{"s2.q3f": value})
    assert engine.validate_answers(epci_country, answers) == []
    assert engine.visible_answers(epci_country, answers)["s2.q3f"] == name
    assert engine.country_answers(epci_country, answers)["s2.q3f"] == {"name": name, "code": code}
    assert engine.jira_answers(epci_country, answers)["16"] == {"text": name}


@pytest.mark.parametrize("value", ["Atlantis", "ZZ", "Germany; DROP"])
def test_invalid_country_is_rejected(epci_country, value):
    issues = engine.validate_answers(epci_country, _epci_answers(**{"s2.q3f": value}))
    assert [i["questionId"] for i in issues] == ["s2.q3f"] and "valid country" in issues[0]["message"]


def test_missing_country_is_still_required(epci_country):
    issues = engine.validate_answers(epci_country, _epci_answers())
    assert [i["questionId"] for i in issues] == ["s2.q3f"] and "is required" in issues[0]["message"]


def test_country_rules_ignore_historical_dropdown_snapshots_and_other_text(epci, epci_country):
    assert engine.country_answers(epci, _epci_answers(**{"s2.q3f": "DE"})) == {}
    assert not engine.is_country_field(_field(epci, "s2.q3f"))
    assert engine.validate_answers(epci_country, _epci_answers(**{"s2.q3f": "DE", "s2.q5": "Atlantis"})) == []


# ─── Configuration, feature flag and Jira API errors ─────────────────────────

def test_missing_or_invalid_form_ids_are_configuration_errors():
    with patch.object(jira_forms.settings, "EVAL_JIRA_FORM_FULL_EPCI_ID", None):
        with pytest.raises(jira_forms.JiraFormError) as missing:
            jira_forms.configured_form_id(FULL_TEMPLATE_ID)
    with patch.object(jira_forms.settings, "EVAL_JIRA_FORM_FULL_EPCI_ID", "not-a-uuid"):
        with pytest.raises(jira_forms.JiraFormError) as invalid:
            jira_forms.configured_form_id(FULL_TEMPLATE_ID)
    assert (missing.value.code, missing.value.status_code) == ("config_missing", 503)
    assert invalid.value.code == "config_invalid"


@pytest.mark.parametrize("flag, ids, expected", [(False, None, "json"), (True, (EPCI_ID, US_ID), "jira"), (True, (None, US_ID), "error")])
def test_questionnaire_mode_follows_flag_and_never_falls_back(flag, ids, expected):
    jira_forms._flag_cache.clear()
    epci_id, us_id = ids or (None, None)
    with patch.object(jira_forms, "_read_flag", return_value=flag), \
         patch.object(jira_forms.settings, "EVAL_JIRA_FORM_FULL_EPCI_ID", epci_id), \
         patch.object(jira_forms.settings, "EVAL_JIRA_FORM_US_PERSON_ID", us_id):
        if expected == "error":
            with pytest.raises(jira_forms.JiraFormError):
                jira_forms.questionnaire_mode()
        else:
            assert jira_forms.questionnaire_mode() == expected
    jira_forms._flag_cache.clear()


def _fake_connection(response=None, exc=None):
    client = MagicMock()
    client._execute_with_retry = AsyncMock(return_value=response, side_effect=exc)
    return patch.object(jira_forms, "_connection", return_value=(client, "https://forms.example", {}))


@pytest.mark.parametrize("status, code", [(401, "jira_unauthorized"), (403, "jira_unauthorized"), (404, "jira_not_found"), (429, "jira_rate_limited"), (503, "jira_unavailable")])
async def test_jira_http_errors_are_mapped(status, code):
    jira_forms.invalidate_cache()
    with _fake_connection(httpx.Response(status, json={})), \
         patch.object(jira_forms.settings, "EVAL_JIRA_FORM_FULL_EPCI_ID", EPCI_ID):
        with pytest.raises(jira_forms.JiraFormError) as err:
            await jira_forms.get_questionnaire(FULL_TEMPLATE_ID)
    assert err.value.code == code


async def test_jira_timeout_is_reported():
    jira_forms.invalidate_cache()
    with _fake_connection(exc=httpx.ReadTimeout("slow")), \
         patch.object(jira_forms.settings, "EVAL_JIRA_FORM_FULL_EPCI_ID", EPCI_ID):
        with pytest.raises(jira_forms.JiraFormError) as err:
            await jira_forms.get_questionnaire(FULL_TEMPLATE_ID)
    assert (err.value.code, err.value.status_code) == ("jira_timeout", 504)


async def test_form_template_is_fetched_once_and_cached():
    jira_forms.invalidate_cache()
    with _fake_connection(httpx.Response(200, json=_raw("full_epci_v4_0"))) as connection, \
         patch.object(jira_forms.settings, "EVAL_JIRA_FORM_FULL_EPCI_ID", EPCI_ID):
        first = await jira_forms.get_questionnaire(FULL_TEMPLATE_ID)
        second = await jira_forms.get_questionnaire(FULL_TEMPLATE_ID)
    assert first is second and first["formId"] == EPCI_ID
    connection.return_value[0]._execute_with_retry.assert_awaited_once()
    jira_forms.invalidate_cache()


# ─── Server-side IP verification ─────────────────────────────────────────────

def test_client_ip_ignores_client_supplied_forwarded_entries():
    headers = {"x-forwarded-for": "6.6.6.6, 203.0.113.9, 10.0.0.5"}
    # Two trusted hops: the ALB appended 10.0.0.5's sender, nginx is the peer.
    assert ip_verification.client_ip(headers, "127.0.0.1", 2) == "203.0.113.9"
    with pytest.raises(ip_verification.IpVerificationError):
        ip_verification.client_ip({"x-forwarded-for": "203.0.113.9"}, "127.0.0.1", 2)


async def test_unconfigured_hops_fail_closed_outside_development():
    with patch.object(ip_verification, "is_local_development", return_value=False), \
         patch.object(ip_verification.settings, "EVAL_TRUSTED_PROXY_HOPS", None), \
         patch.object(ip_verification.settings, "EVAL_DEV_GEOLOCATION_COUNTRY", "US"):
        with pytest.raises(ip_verification.IpVerificationError) as err:
            await ip_verification.verify_request_country({}, "10.0.0.1")
    assert err.value.code == "ip_verification_not_configured"


async def test_dev_override_only_in_local_development():
    with patch.object(ip_verification, "is_local_development", return_value=True), \
         patch.object(ip_verification.settings, "EVAL_DEV_GEOLOCATION_COUNTRY", "US"):
        result = await ip_verification.verify_request_country({}, "127.0.0.1")
    assert (result["countryCode"], result["source"]) == ("US", "dev_override")


async def test_server_lookup_resolves_configured_client_address():
    lookup = AsyncMock(return_value={"countryCode": "DE", "country": "Germany", "location": "Berlin"})
    with patch.object(ip_verification, "is_local_development", return_value=False), \
         patch.object(ip_verification.settings, "EVAL_TRUSTED_PROXY_HOPS", 1), \
         patch.object(ip_verification, "_lookup", lookup):
        result = await ip_verification.verify_request_country({"x-forwarded-for": "1.1.1.1, 8.8.4.4"}, "10.0.0.2")
    lookup.assert_awaited_once_with("8.8.4.4")
    assert (result["countryCode"], result["source"]) == ("DE", "server")


# ─── Persistence to the Jira issue form ──────────────────────────────────────

class FakeForms:
    """In-memory Jira Forms API for one issue."""

    def __init__(self, schema, attached=None, submit_status=200):
        self.schema, self.calls, self.submit_status = schema, [], submit_status
        self.forms = attached or []
        self.raw = _raw("full_epci_v4_0")

    async def __call__(self, method, path, json_body=None, operation=""):
        self.calls.append((method, path.split("/form", 1)[-1] or "/", operation))
        if method == "GET" and path.endswith("/form"):
            return [{"id": f["id"], "formTemplate": {"id": self.schema["formId"]}, "submitted": f["status"] == "s"} for f in self.forms]
        if method == "POST":
            self.forms.append({"id": "issue-form-1", "status": "o", "answers": {}})
            return {"id": "issue-form-1"}
        form = self.forms[0]
        if method == "GET":
            return {"design": self.raw["design"], "state": {"status": form["status"], "answers": form["answers"]}}
        if path.endswith("/action/submit"):
            if self.submit_status != 200:
                raise jira_forms.JiraFormError("Jira rejected the questionnaire submit.", 502, "jira_rejected", ["16"])
            form["status"] = "s"
            return {"status": "submitted"}
        if path.endswith("/action/reopen"):
            form["status"] = "o"
            return {"status": "open"}
        form["answers"] = {**form["answers"], **json_body["answers"]}
        return {}


async def test_form_is_attached_saved_submitted_and_verified(epci):
    fake = FakeForms(epci)
    with patch.object(jira_form_submission, "forms_request", fake):
        state = await jira_form_submission.persist_answers("UN-1", epci, _epci_answers())
    assert state["status"] == "submitted" and state["verified"] and state["issueFormId"] == "issue-form-1"
    assert [c[2] for c in fake.calls] == ["list_issue_forms", "attach", "read_form", "save_answers", "submit", "verify"]


async def test_retries_do_not_attach_or_submit_twice(epci):
    fake = FakeForms(epci)
    with patch.object(jira_form_submission, "forms_request", fake):
        await jira_form_submission.persist_answers("UN-1", epci, _epci_answers())
        fake.calls.clear()
        state = await jira_form_submission.persist_answers("UN-1", epci, _epci_answers())
    assert state["status"] == "submitted"
    assert [c[2] for c in fake.calls] == ["list_issue_forms", "read_form"]
    assert len(fake.forms) == 1


async def test_resubmission_reopens_and_clears_hidden_answers(epci):
    fake = FakeForms(epci)
    with patch.object(jira_form_submission, "forms_request", fake):
        await jira_form_submission.persist_answers("UN-1", epci, _epci_answers(**{"s1.q8": "1", "s1.q8a": "Details"}))
        state = await jira_form_submission.persist_answers("UN-1", epci, _epci_answers(), resubmission=True)
    assert state["status"] == "submitted"
    assert fake.forms[0]["answers"]["4"] == {"text": ""} and fake.forms[0]["answers"]["3"] == {"choices": ["2"]}


async def test_resubmission_verification_fails_if_jira_leaves_cleared_hidden_answer_stale(epci):
    fake = FakeForms(epci)
    original_call = fake.__call__

    async def sticky_hidden_call(method, path, json_body=None, operation=""):
        res = await original_call(method, path, json_body, operation)
        if operation == "verify":
            # Simulate Jira failing to clear hidden q8a (field id "4") after resubmission.
            res["state"]["answers"]["4"] = {"text": "Stale hidden answer"}
        return res

    with patch.object(jira_form_submission, "forms_request", sticky_hidden_call):
        await jira_form_submission.persist_answers("UN-1", epci, _epci_answers(**{"s1.q8": "1", "s1.q8a": "Details"}))
        state = await jira_form_submission.persist_answers("UN-1", epci, _epci_answers(), resubmission=True)

    assert state["status"] == "failed"
    assert state["failedStep"] == "verify"
    assert state["errorCode"] == "answers_not_stored"


async def test_failure_is_returned_as_recoverable_state(epci):
    fake = FakeForms(epci, submit_status=422)
    with patch.object(jira_form_submission, "forms_request", fake):
        state = await jira_form_submission.persist_answers("UN-1", epci, _epci_answers())
    assert (state["status"], state["failedStep"], state["questions"]) == ("failed", "submit", ["s2.q3f"])


@pytest.mark.parametrize("value", ["nan", "inf", "1_000", "١٢", "0x10"])
def test_number_answers_must_be_plain_decimals(value):
    field = {"type": "number", "required": True, "validation": {"min": 0, "max": 10}, "choices": []}
    assert engine.value_issue(field, value) == "must be a number"
    assert engine.value_issue(field, "5.5") is None


async def test_resubmission_reopens_the_superseded_questionnaire(epci):
    fake = FakeForms(epci)
    other = {"id": "old-us-form", "formTemplate": {"id": US_ID}, "submitted": True, "name": "U.S. Person"}
    original_list = fake.__call__

    async def forms(method, path, json_body=None, operation=""):
        if method == "GET" and path.endswith("/form"):
            return [other] + await original_list(method, path, json_body, operation)
        if "old-us-form" in path:
            fake.calls.append((method, path, operation))
            return {"status": "open"}
        return await original_list(method, path, json_body, operation)

    with patch.object(jira_form_submission, "forms_request", forms):
        state = await jira_form_submission.persist_answers("UN-1", epci, _epci_answers(), resubmission=True, superseded_template_ids=[US_ID, EPCI_ID])
    assert state["status"] == "submitted" and state["supersededForms"] == ["U.S. Person"]
    assert ("PUT", "/issue/UN-1/form/old-us-form/action/reopen", "reopen_superseded") in fake.calls


async def test_changed_form_design_is_not_written(epci):
    fake = FakeForms(epci)
    fake.raw["design"]["questions"]["3"]["questionKey"] = "s1.q99"
    with patch.object(jira_form_submission, "forms_request", fake):
        state = await jira_form_submission.persist_answers("UN-1", epci, _epci_answers())
    assert (state["status"], state["errorCode"]) == ("failed", "form_changed")
    assert "save_answers" not in [c[2] for c in fake.calls]


# ─── Intake preparation (backend authoritative) ──────────────────────────────

def test_jira_description_lists_only_visible_answers(epci):
    from features.jira.services.evaluation.intake_validation import build_description_adf
    from features.jira.services.evaluation.jira_forms import adf_text

    intake = {"path": "online", "customer": {}, "license": {}, "geolocation": {"countryCode": "DE", "source": "server"},
              "answers": engine.visible_answers(epci, _epci_answers(**{"s1.q8a": "stale hidden answer"}))}
    text = " ".join(adf_text(build_description_adf(intake, epci)["content"]).split())
    assert "Jira Form, version" in text and "verified by Atlas Portal" in text
    assert "8. Military" in text and "stale hidden answer" not in text
    # Jira Normal text and numbered instructions are kept; the section heading is not repeated.
    assert "Indicate whether your company is engaged, directly or indirectly, in any of the following activities." in text
    assert "3. The company/organization who is the purchaser of the Subject Item from GF MIPS is:" in text
    assert text.count("Section I – Restricted Activities") == 1
    assert text.index("Indicate whether your company is engaged") < text.index("1. Nuclear weapons") < text.index("8. Military")

def _intake(schema, *, org="US", client_ip_country="US", us_person="no", answers=None):
    return {
        "path": "online",
        "customer": {
            "requestor": {"firstName": "Ada", "lastName": "Lee", "email": EMAIL, "phone": "+1 512 555 0100"},
            "receivesAndUses": "yes",
            "requestingOrg": {"legalName": "Acme", "street": "1 Main", "city": "Austin", "country": org, "website": "https://a.example", "registrationNumber": "R1"},
            "receivingOrgSameAsRequesting": True, "endUserSameAs": "receiving",
            "tradeComplianceContact": {"name": "Tom", "title": "TC", "phone": "+1 512 555 0101", "email": "tc@example.com"},
        },
        "license": {"operatingSystem": "Linux", "hostId": "0x1", "licenseStartDate": "2026-12-15", "productLabel": "P"},
        "geolocation": {"status": "success", "countryCode": client_ip_country},
        "usPersonAnswer": us_person,
        "questionnaireId": schema["templateId"],
        "questionnaireSource": "jira_forms",
        "questionnaireVersion": schema["updated"],
        "answers": answers if answers is not None else {},
    }


def _jira_mode(schema, server_country="US"):
    schema = copy.deepcopy(schema)
    schema["fields"].pop("16", None)  # drop the unconfigured UAT Country dropdown
    for section in schema["sections"]:
        section["fieldIds"] = [f for f in section["fieldIds"] if f != "16"]
    return (
        patch.object(jira_forms, "questionnaire_mode", return_value="jira"),
        patch.object(jira_forms, "get_questionnaire", AsyncMock(return_value=schema)),
        patch.object(ip_verification, "verify_request_country", AsyncMock(return_value={"status": "success", "countryCode": server_country, "country": "", "location": "", "source": "server", "verifiedAt": "now"})),
    )


async def test_prepare_intake_stores_snapshot_and_visible_answers_only(epci):
    request = SimpleNamespace(headers={}, client=SimpleNamespace(host="10.0.0.1"))
    answers = _epci_answers(**{"s1.q8a": "stale hidden answer", "unknown.key": "x"})
    p = _jira_mode(epci)
    with p[0], p[1], p[2]:
        prepared, schema, error = await intake_service.prepare_intake(EvalIntake(**_intake(epci, answers=answers)), SESSION, http_request=request)
    assert error is None
    assert prepared["questionnaireSnapshot"]["formId"] == EPCI_ID and prepared["schemaVersion"] == 2
    assert "s1.q8a" not in prepared["answers"] and "unknown.key" not in prepared["answers"]
    assert prepared["geolocation"]["source"] == "server" and prepared["clientGeolocation"]["countryCode"] == "US"


async def test_server_ip_country_overrides_the_client_for_routing(us_person, epci):
    request = SimpleNamespace(headers={}, client=SimpleNamespace(host="10.0.0.1"))
    # Client claims US + "yes" (U.S.-person form); the server sees Germany, so the full form applies.
    intake = _intake(us_person, us_person="yes", answers={"s1.q1": "x"})
    p = _jira_mode(epci, server_country="DE")
    with p[0], p[1], p[2]:
        _, _, error = await intake_service.prepare_intake(EvalIntake(**intake), SESSION, http_request=request)
    assert isinstance(error, JSONResponse) and error.status_code == 422
    assert b"questionnaireId" in error.body


async def test_stale_questionnaire_version_is_rejected(epci):
    request = SimpleNamespace(headers={}, client=SimpleNamespace(host="10.0.0.1"))
    intake = _intake(epci, answers=_epci_answers())
    intake["questionnaireVersion"] = "2020-01-01T00:00:00Z"
    p = _jira_mode(epci)
    with p[0], p[1], p[2]:
        _, _, error = await intake_service.prepare_intake(EvalIntake(**intake), SESSION, http_request=request)
    assert error.status_code == 422 and b"questionnaireVersion" in error.body


async def test_unverifiable_ip_blocks_submission(epci):
    request = SimpleNamespace(headers={}, client=SimpleNamespace(host="10.0.0.1"))
    failing = AsyncMock(side_effect=ip_verification.IpVerificationError("not configured", "ip_verification_not_configured", 503))
    with patch.object(jira_forms, "questionnaire_mode", return_value="jira"), \
         patch.object(ip_verification, "verify_request_country", failing):
        _, _, error = await intake_service.prepare_intake(EvalIntake(**_intake(epci, answers=_epci_answers())), SESSION, http_request=request)
    assert error.status_code == 503 and b"ip_verification_not_configured" in error.body


async def test_retry_uses_stored_snapshot_under_a_lease(epci):
    store = MagicMock()
    store.list_versions.return_value = [{"version": 1, "intake": {"questionnaireSnapshot": epci, "answers": _epci_answers()}, "jiraForm": {"status": "failed"}}]
    store.claim_jira_form_retry.return_value = True
    persist = AsyncMock(return_value={"status": "submitted"})
    jira = MagicMock(get_ticket_by_key=AsyncMock(return_value={"key": "UN-5"}))
    with patch.object(intake_service, "get_intake_store", return_value=store), \
         patch.object(intake_service, "get_jira_client", return_value=jira), \
         patch.object(intake_service, "_can_view_intake", return_value=True), \
         patch.object(intake_service.settings, "JIRA_PROJECT_KEY", "UN"), \
         patch.object(jira_form_submission, "persist_answers", persist):
        result = await intake_service.retry_jira_form("UN-5", SESSION)
    assert result["success"] is True
    assert persist.await_args.args[1] is epci
    store.set_jira_form_state.assert_called_once()
    assert store.set_jira_form_state.call_args.args[2]["attempts"] == 2
