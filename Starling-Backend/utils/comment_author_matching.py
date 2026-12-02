"""
Pure helpers for resolving the author email of legacy Starling comments.

Comments posted through Starling before STARLINGEX-422 only carry
"{displayName} commented:" in the body, so ``authorEmail`` is None for them.
That name was written from the author's Entra display name, so the Entra
directory is searched by exact name first; a name held by several Entra users
is disambiguated against the people connected to the ticket (reporter,
watchers, internal CC, assignee, organization members, JSM agents), and a name
absent from Entra falls back to those people's own Jira display names.
See ``resolve_author_email``.

No I/O here: this module is imported from both ``utils/`` and ``services/``.
"""

import re
from typing import Callable, Dict, Iterable, List, Mapping, Optional, Set, Tuple, Union

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_WHITESPACE_RE = re.compile(r"\s+")


def normalize_name(name: Optional[str]) -> str:
    """Collapse whitespace and casefold so 'Anil  Khandal' == 'anil khandal'."""
    if not isinstance(name, str):
        return ""
    return _WHITESPACE_RE.sub(" ", name).strip().casefold()


def is_email_shaped(value: Optional[str]) -> bool:
    return isinstance(value, str) and bool(_EMAIL_RE.match(value.strip()))


def candidate_email(record: Mapping) -> Optional[str]:
    """
    Best-effort email for one candidate record.

    Jira hides ``emailAddress`` for many portal users but often sets ``displayName``
    to the email itself, so that is the fallback. Returns None when no
    email-shaped value is available — such a record cannot contribute a match.
    """
    if not isinstance(record, Mapping):
        return None
    for key in ("emailAddress", "email"):
        value = record.get(key)
        if is_email_shaped(value):
            return value.strip().lower()
    display_name = record.get("displayName")
    if is_email_shaped(display_name):
        return display_name.strip().lower()
    return None


def _add_key(name_map: Dict[str, Optional[str]], name: str, email: str) -> None:
    key = normalize_name(name)
    if not key:
        return
    if key not in name_map:
        name_map[key] = email
        return
    existing = name_map[key]
    if existing is None or existing == email:
        # Already ambiguous, or the same person seen again — nothing changes.
        return
    # Same display name, different email: ambiguous for this ticket. Never guess.
    name_map[key] = None


def build_scoped_name_map(
    records: Iterable[Mapping],
    entra_by_email: Mapping[str, str],
    exclude_emails: Optional[Set[str]] = None,
) -> Dict[str, Optional[str]]:
    """
    Build ``normalized display name -> email`` from the candidate records.

    For each record with a usable email:
      - key the Entra display name for that email (the same directory value the
        Starling comment header was written from), when Entra knows the email;
      - also key the record's own displayName when it is a real name rather than
        an email, so a user missing from the Entra export can still match.

    A name that maps to two different emails is stored as None (ambiguous) and
    stays None regardless of later records.
    """
    excluded = {e.lower() for e in (exclude_emails or set()) if isinstance(e, str)}
    name_map: Dict[str, Optional[str]] = {}

    for record in records:
        email = candidate_email(record)
        if not email or email in excluded:
            continue

        entra_name = entra_by_email.get(email)
        if isinstance(entra_name, str) and entra_name.strip():
            _add_key(name_map, entra_name, email)

        display_name = record.get("displayName") if isinstance(record, Mapping) else None
        if isinstance(display_name, str) and display_name.strip() and not is_email_shaped(display_name):
            _add_key(name_map, display_name, email)

    return name_map


def _normalized_exclusions(exclude_emails: Optional[Set[str]]) -> Set[str]:
    return {e.lower() for e in (exclude_emails or set()) if isinstance(e, str)}


def build_entra_name_index(
    entra_by_email: Mapping[str, str],
    exclude_emails: Optional[Set[str]] = None,
) -> Dict[str, Set[str]]:
    """``normalized display name -> {emails}`` over the whole Entra directory."""
    excluded = _normalized_exclusions(exclude_emails)
    index: Dict[str, Set[str]] = {}
    for email, display_name in entra_by_email.items():
        if not isinstance(email, str) or not is_email_shaped(email):
            continue
        email = email.strip().lower()
        if email in excluded:
            continue
        key = normalize_name(display_name)
        if key:
            index.setdefault(key, set()).add(email)
    return index


def scoped_candidate_emails(
    records: Iterable[Mapping],
    exclude_emails: Optional[Set[str]] = None,
) -> Set[str]:
    """Emails of everyone connected to the ticket, used to break Entra name ties."""
    excluded = _normalized_exclusions(exclude_emails)
    emails: Set[str] = set()
    for record in records:
        email = candidate_email(record)
        if email and email not in excluded:
            emails.add(email)
    return emails


def resolve_author_email(
    name: Optional[str],
    entra_name_index: Mapping[str, Set[str]],
    scoped_emails: Set[str],
    scoped_name_map: Mapping[str, Optional[str]],
) -> Optional[str]:
    """
    1. Exact name match in Entra: one email -> that email.
    2. Several Entra users share the name: keep only those connected to the
       ticket; exactly one left -> that email, otherwise unresolved.
    3. Not in Entra at all: the ticket-scoped map (Jira display-name aliases).
    Never guesses.
    """
    key = normalize_name(name)
    if not key:
        return None

    entra_matches = entra_name_index.get(key)
    if entra_matches:
        if len(entra_matches) == 1:
            return next(iter(entra_matches))
        on_ticket = entra_matches & scoped_emails
        if len(on_ticket) == 1:
            return next(iter(on_ticket))
        return None

    return scoped_name_map.get(key)


Resolver = Union[Mapping[str, Optional[str]], Callable[[Optional[str]], Optional[str]]]


def apply_resolved_author_emails(
    comments: List[dict],
    resolver: Resolver,
) -> Tuple[int, int]:
    """
    Fill ``authorEmail`` on comments that lack one. ``resolver`` is either a
    ``normalized name -> email`` map or a callable taking the raw author name.
    Existing values are never overwritten. Returns (resolved, still_unresolved).
    """
    if callable(resolver):
        lookup = resolver
    else:
        lookup = lambda raw: resolver.get(normalize_name(raw))  # noqa: E731

    resolved = 0
    unresolved = 0
    for comment in comments:
        if not isinstance(comment, dict) or comment.get("authorEmail"):
            continue
        email = lookup(comment.get("author"))
        if email:
            comment["authorEmail"] = email
            resolved += 1
        else:
            unresolved += 1
    return resolved, unresolved
