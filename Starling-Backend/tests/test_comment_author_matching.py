from utils.comment_author_matching import (
    normalize_name,
    is_email_shaped,
    candidate_email,
    build_scoped_name_map,
    apply_resolved_author_emails,
)


# --- normalize_name / is_email_shaped ---------------------------------------

def test_normalize_name_collapses_whitespace_and_case():
    assert normalize_name("  Anil   Khandal ") == "anil khandal"
    assert normalize_name(None) == ""
    assert normalize_name(42) == ""


def test_is_email_shaped():
    assert is_email_shaped("jane@acme.com")
    assert is_email_shaped("  jane@acme.com ")
    assert not is_email_shaped("Jane Customer")
    assert not is_email_shaped("jane@acme")
    assert not is_email_shaped("")
    assert not is_email_shaped(None)


# --- candidate_email --------------------------------------------------------

def test_candidate_email_prefers_real_email_address():
    assert candidate_email({"displayName": "Jane", "emailAddress": "Jane@Acme.com"}) == "jane@acme.com"


def test_candidate_email_uses_email_key_from_agent_records():
    assert candidate_email({"displayName": "Roselwelt", "email": "rosewelt@test.com"}) == "rosewelt@test.com"


def test_candidate_email_falls_back_to_email_shaped_display_name():
    # Real shape from GET /jira/organization/{id}/users
    assert candidate_email({"displayName": "akhandal@test.com", "emailAddress": None}) == "akhandal@test.com"


def test_candidate_email_none_when_real_name_and_no_email():
    assert candidate_email({"displayName": "Gabbar Singh", "emailAddress": ""}) is None
    assert candidate_email({"displayName": "Gabbar Singh"}) is None
    assert candidate_email({}) is None
    assert candidate_email(None) is None


# --- build_scoped_name_map --------------------------------------------------

def test_map_keys_entra_name_for_org_member_with_email_shaped_display_name():
    records = [{"displayName": "akhandal@test.com", "emailAddress": None}]
    entra = {"akhandal@test.com": "Anil Khandal"}
    assert build_scoped_name_map(records, entra) == {"anil khandal": "akhandal@test.com"}


def test_map_adds_jira_display_name_alias_when_it_is_a_real_name():
    records = [{"displayName": "Gabbar Singh", "email": "gabbar@mips.com"}]
    entra = {"gabbar@mips.com": "Singh, Gabbar"}
    assert build_scoped_name_map(records, entra) == {
        "singh, gabbar": "gabbar@mips.com",
        "gabbar singh": "gabbar@mips.com",
    }


def test_map_resolves_from_record_alone_when_missing_from_entra():
    records = [{"displayName": "Gabbar Singh", "email": "gabbar@mips.com"}]
    assert build_scoped_name_map(records, {}) == {"gabbar singh": "gabbar@mips.com"}


def test_map_skips_record_with_no_usable_email():
    records = [{"displayName": "Real Name Only", "emailAddress": None}]
    assert build_scoped_name_map(records, {"x@y.com": "Real Name Only"}) == {}


def test_map_skips_email_shaped_display_name_unknown_to_entra():
    records = [{"displayName": "ghost@acme.com", "emailAddress": None}]
    # No Entra hit and the display name is an email, so there is no real name to key.
    assert build_scoped_name_map(records, {}) == {}


def test_map_excludes_service_account():
    records = [{"displayName": "Starling Bot", "emailAddress": "svc@jira.com"}]
    assert build_scoped_name_map(records, {"svc@jira.com": "Starling Bot"}, {"SVC@jira.com"}) == {}


def test_map_same_name_different_emails_is_ambiguous():
    records = [
        {"displayName": "John Smith", "emailAddress": "john@acme.com"},
        {"displayName": "John Smith", "emailAddress": "john.smith@other.com"},
    ]
    assert build_scoped_name_map(records, {}) == {"john smith": None}


def test_map_same_person_seen_twice_is_not_a_collision():
    # e.g. both a watcher and an org member
    records = [
        {"displayName": "Jane Customer", "emailAddress": "jane@acme.com"},
        {"displayName": "jane@acme.com", "emailAddress": None},
    ]
    entra = {"jane@acme.com": "Jane Customer"}
    assert build_scoped_name_map(records, entra) == {"jane customer": "jane@acme.com"}


def test_map_ambiguity_is_sticky():
    records = [
        {"displayName": "John Smith", "emailAddress": "john@acme.com"},
        {"displayName": "John Smith", "emailAddress": "john.smith@other.com"},
        {"displayName": "John Smith", "emailAddress": "john@acme.com"},  # agrees with the first
    ]
    assert build_scoped_name_map(records, {}) == {"john smith": None}


def test_map_collision_across_entra_name_and_jira_alias():
    # Entra says "John Smith" belongs to john@acme.com; a different agent's Jira name is also "John Smith".
    records = [
        {"displayName": "jsmith@acme.com", "emailAddress": None},
        {"displayName": "John Smith", "email": "john.smith@mips.com"},
    ]
    entra = {"jsmith@acme.com": "John Smith"}
    assert build_scoped_name_map(records, entra) == {"john smith": None}


# --- apply_resolved_author_emails -------------------------------------------

def _comment(author, author_email=None):
    return {"id": author, "author": author, "authorEmail": author_email}


def test_apply_fills_only_missing_and_reports_counts():
    comments = [
        _comment("Anil Khandal"),
        _comment("Jane Customer", "jane@acme.com"),
        _comment("Unknown Person"),
    ]
    name_map = {"anil khandal": "akhandal@test.com", "jane customer": "someone-else@acme.com"}
    assert apply_resolved_author_emails(comments, name_map) == (1, 1)
    assert comments[0]["authorEmail"] == "akhandal@test.com"
    assert comments[1]["authorEmail"] == "jane@acme.com"  # never overwritten
    assert comments[2]["authorEmail"] is None


def test_apply_is_case_and_whitespace_insensitive():
    comments = [_comment("  ANIL   khandal ")]
    assert apply_resolved_author_emails(comments, {"anil khandal": "akhandal@test.com"}) == (1, 0)
    assert comments[0]["authorEmail"] == "akhandal@test.com"


def test_apply_leaves_ambiguous_name_unresolved():
    comments = [_comment("John Smith")]
    assert apply_resolved_author_emails(comments, {"john smith": None}) == (0, 1)
    assert comments[0]["authorEmail"] is None


def test_apply_handles_missing_author_email_key_and_non_dicts():
    comments = [{"id": "1", "author": "Anil Khandal"}, "not-a-dict"]
    assert apply_resolved_author_emails(comments, {"anil khandal": "a@b.com"}) == (1, 0)
    assert comments[0]["authorEmail"] == "a@b.com"


# --- directory-first resolution ---------------------------------------------

from utils.comment_author_matching import build_entra_name_index, scoped_candidate_emails, resolve_author_email

ENTRA = {
    "binu.m@test.com": "Binu Martin",
    "binu.martin@test.com": "Binu Martin (Customer)",
    "john@acme.com": "John Smith",
    "john.smith@other.com": "John Smith",
    "svc@jira.com": "Starling Bot",
}


def test_build_entra_name_index_groups_emails_by_normalized_name():
    idx = build_entra_name_index(ENTRA)
    assert idx["binu martin"] == {"binu.m@test.com"}
    assert idx["binu martin (customer)"] == {"binu.martin@test.com"}
    assert idx["john smith"] == {"john@acme.com", "john.smith@other.com"}


def test_build_entra_name_index_excludes_service_account_and_junk():
    idx = build_entra_name_index({**ENTRA, "not-an-email": "Ghost", "x@y.com": ""}, {"SVC@jira.com"})
    assert "starling bot" not in idx
    assert "ghost" not in idx
    assert "" not in idx


def test_scoped_candidate_emails_uses_candidate_email_rules():
    records = [
        {"displayName": "Anil", "emailAddress": "A@x.com"},
        {"displayName": "b@y.com", "emailAddress": None},
        {"displayName": "No Email"},
        {"email": "svc@jira.com"},
    ]
    assert scoped_candidate_emails(records, {"svc@jira.com"}) == {"a@x.com", "b@y.com"}


def _resolver(scoped_emails=frozenset(), scoped_map=None, exclude=None):
    idx = build_entra_name_index(ENTRA, exclude)
    return lambda name: resolve_author_email(name, idx, set(scoped_emails), scoped_map or {})


def test_resolve_unique_entra_name_needs_no_ticket_context():
    assert _resolver()("Binu Martin") == "binu.m@test.com"
    assert _resolver()("  binu   MARTIN ") == "binu.m@test.com"
    assert _resolver()("Binu Martin (Customer)") == "binu.martin@test.com"


def test_resolve_duplicate_entra_name_broken_by_ticket_scope():
    assert _resolver(scoped_emails={"john.smith@other.com", "unrelated@x.com"})("John Smith") == "john.smith@other.com"


def test_resolve_duplicate_entra_name_unresolved_when_scope_cannot_decide():
    assert _resolver()("John Smith") is None                                                   # nobody on ticket
    assert _resolver(scoped_emails={"john@acme.com", "john.smith@other.com"})("John Smith") is None  # both on ticket


def test_resolve_name_absent_from_entra_falls_back_to_scoped_alias():
    scoped = {"departed agent": "gone@mips.com", "ambiguous alias": None}
    assert _resolver(scoped_map=scoped)("Departed Agent") == "gone@mips.com"
    assert _resolver(scoped_map=scoped)("Ambiguous Alias") is None
    assert _resolver(scoped_map=scoped)("Nobody At All") is None


def test_resolve_entra_hit_takes_precedence_over_conflicting_alias():
    # Jira alias says "Binu Martin" -> customer; Entra says "Binu Martin" -> agent. Entra wins.
    scoped = {"binu martin": "binu.martin@test.com"}
    assert _resolver(scoped_map=scoped)("Binu Martin") == "binu.m@test.com"


def test_resolve_empty_name():
    assert _resolver()(None) is None
    assert _resolver()("   ") is None


def test_apply_accepts_callable_resolver():
    comments = [_comment("Binu Martin"), _comment("Unknown"), _comment("Kept", "kept@x.com")]
    assert apply_resolved_author_emails(comments, _resolver()) == (1, 1)
    assert [c["authorEmail"] for c in comments] == ["binu.m@test.com", None, "kept@x.com"]
