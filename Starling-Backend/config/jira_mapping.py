"""
JIRA Service Management - Group to Organization Mapping

Maps Entra ID group names to JIRA Service Management organizations.
This allows users to be automatically associated with the correct
JIRA organization based on their Entra ID group membership.
"""

from typing import Optional, Dict, Any, List
from config.settings import settings

# Group ID to JIRA organization mapping
# DEPRECATED: We are moving to direct JIRA organization membership.
GROUP_TO_JIRA_ORG_MAPPING: Dict[str, Dict[str, Any]] = {}



# Default fallback project if no group mapping is found (useful for demo/testing)
# Set to None to disable fallback
JIRA_FALLBACK_PROJECT = settings.JIRA_PROJECT_KEY


def get_jira_orgs_for_groups(user_groups: list) -> List[Dict[str, Any]]:
    """
    Get all matching JIRA organization configurations based on user's Entra ID groups.

    Matching strategy (collected for all groups):
      1. Exact case-insensitive match (handles Azure GUIDs and display names)
      2. Partial substring match (group contains key or key contains group)
      3. Fallback to JIRA_FALLBACK_PROJECT if configured AND no matches found

    Args:
        user_groups: List of group names or IDs from Entra ID

    Returns:
        List of JIRA organization configuration dicts
    """
    from utils.logger import logger
    from typing import List

    if not user_groups:
        logger.warning("get_jira_orgs_for_groups: user_groups is empty")
        return []

    matched_configs = []
    seen_org_names = set()

    # Normalise all groups to lowercase strings for comparison
    normalised_groups = [str(g).strip().lower() for g in user_groups]

    # --- Match all groups ---
    for norm_group in normalised_groups:
        for key, config in GROUP_TO_JIRA_ORG_MAPPING.items():
            key_lower = key.strip().lower()
            org_name = config.get("orgName")
            
            # Skip if we already matched this specific org
            if org_name in seen_org_names:
                continue

            # Exact match or Partial match
            if key_lower == norm_group or key_lower in norm_group or norm_group in key_lower:
                matched_configs.append({"groupName": key, **config})
                seen_org_names.add(org_name)

    if not matched_configs and JIRA_FALLBACK_PROJECT:
        # If fallback project is not in the mapping, synthesise minimal config
        logger.warning(f"get_jira_orgs_for_groups: synthesising minimal fallback config for '{JIRA_FALLBACK_PROJECT}'")
        matched_configs.append({
            "groupName": "fallback",
            "jiraOrgName": JIRA_FALLBACK_PROJECT,
            "serviceDeskId": "1",
            "description": "Fallback project",
            "fallback": True,
        })

    return matched_configs


def get_jira_org_for_groups(user_groups: list) -> Optional[Dict[str, Any]]:
    """
    DEPRECATED: Use get_jira_orgs_for_groups instead.
    Returns the first matching JIRA organization configuration.
    """
    orgs = get_jira_orgs_for_groups(user_groups)
    return orgs[0] if orgs else None


def get_jira_org_by_name(org_name: str) -> Optional[Dict[str, Any]]:
    """
    Get JIRA organization configuration by organization name.

    Args:
        org_name: JIRA organization name

    Returns:
        JIRA organization configuration dict, or None if not found
    """
    org_name_lower = org_name.lower()

    for key, config in GROUP_TO_JIRA_ORG_MAPPING.items():
        if config.get("jiraOrgName", "").lower() == org_name_lower:
            return {
                "groupName": key,
                **config
            }

    return None


def get_all_jira_orgs() -> list:
    """
    Get all configured JIRA organizations.

    Returns:
        List of all JIRA organization configurations
    """
    return [
        {"groupName": key, **config}
        for key, config in GROUP_TO_JIRA_ORG_MAPPING.items()
    ]


def is_jira_enabled() -> bool:
    """
    Check if JIRA integration is enabled (has required configuration).

    Returns:
        True if JIRA is configured, False otherwise
    """
    return all([
        settings.JIRA_BASE_URL,
        settings.JIRA_API_TOKEN,
        settings.JIRA_EMAIL,
    ])
