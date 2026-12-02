import pytest
from config.jira_mapping import get_jira_org_for_groups, GROUP_TO_JIRA_ORG_MAPPING
import config.jira_mapping
from config.settings import settings

@pytest.fixture(autouse=True)
def setup_mapping(monkeypatch):
    # Populate mapping for tests
    monkeypatch.setitem(GROUP_TO_JIRA_ORG_MAPPING, "b49bcd1a-af37-4ffa-8e4e-2977e17b15a4", {
        "orgName": "UniTeam",
        "jiraOrgName": settings.JIRA_PROJECT_KEY or "UN",
        "serviceDeskId": settings.JIRA_SERVICE_DESK_ID or "100"
    })
    monkeypatch.setitem(GROUP_TO_JIRA_ORG_MAPPING, "un", {
        "orgName": "UniTeam",
        "jiraOrgName": settings.JIRA_PROJECT_KEY or "UN",
        "serviceDeskId": settings.JIRA_SERVICE_DESK_ID or "100"
    })
    monkeypatch.setitem(GROUP_TO_JIRA_ORG_MAPPING, "UniTeam", {
        "orgName": "UniTeam",
        "jiraOrgName": settings.JIRA_PROJECT_KEY or "UN",
        "serviceDeskId": settings.JIRA_SERVICE_DESK_ID or "100"
    })

def test_get_jira_org_valid_guid():
    # Test with a valid GUID from the mapping
    groups = ["b49bcd1a-af37-4ffa-8e4e-2977e17b15a4"]
    org = get_jira_org_for_groups(groups)
    assert org is not None
    assert org["jiraOrgName"] == settings.JIRA_PROJECT_KEY
    assert org["serviceDeskId"] == (settings.JIRA_SERVICE_DESK_ID or "100")

def test_get_jira_org_case_insensitive():
    # Test case-insensitive match for project key
    groups = ["un"]
    org = get_jira_org_for_groups(groups)
    assert org is not None
    assert org["jiraOrgName"] == settings.JIRA_PROJECT_KEY

def test_get_jira_org_partial_match():
    # Test partial match for "UniTeam"
    groups = ["UniTeam_Members"]
    org = get_jira_org_for_groups(groups)
    assert org is not None
    assert org["jiraOrgName"] == settings.JIRA_PROJECT_KEY

def test_get_jira_org_no_match_fallback(monkeypatch):
    # Test no match should return None when fallback project is disabled
    monkeypatch.setattr(config.jira_mapping, "JIRA_FALLBACK_PROJECT", None)
    groups = ["NonExistentGroup"]
    org = get_jira_org_for_groups(groups)
    assert org is None

def test_get_jira_org_empty_groups(monkeypatch):
    # Test with empty groups list
    monkeypatch.setattr(config.jira_mapping, "JIRA_FALLBACK_PROJECT", None)
    org = get_jira_org_for_groups([])
    assert org is None

def test_get_jira_org_multiple_groups():
    # Test with multiple groups, one of which is valid
    groups = ["OtherGroup", "b49bcd1a-af37-4ffa-8e4e-2977e17b15a4"]
    org = get_jira_org_for_groups(groups)
    assert org is not None
    assert org["jiraOrgName"] == settings.JIRA_PROJECT_KEY


def test_get_jira_org_by_name():
    from config.jira_mapping import get_jira_org_by_name
    found = get_jira_org_by_name(settings.JIRA_PROJECT_KEY or "UN")
    assert found is not None
    assert found["jiraOrgName"] == (settings.JIRA_PROJECT_KEY or "UN")

    missing = get_jira_org_by_name("NonExistentOrgName123")
    assert missing is None


def test_get_all_jira_orgs():
    from config.jira_mapping import get_all_jira_orgs
    orgs = get_all_jira_orgs()
    assert isinstance(orgs, list)
    assert len(orgs) > 0
