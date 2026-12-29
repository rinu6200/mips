"""Who can use Tropos."""

from config.settings import settings


def has_tropos_access(session: dict) -> bool:
    """True if the user is in the tropos-internal Entra group. Groups are read at sign-in."""
    group_id = settings.TROPOS_GROUP_ID.strip().lower()
    groups = {str(group).strip().lower() for group in session.get("groups") or []}
    return bool(group_id) and group_id in groups
