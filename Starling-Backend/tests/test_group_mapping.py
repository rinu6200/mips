from unittest.mock import patch
from config.group_mapping import (
    get_groups_for_email,
    is_valid_email,
    extract_domain,
    is_allowed_mips_domain,
    _get_domain_mappings,
)


def test_mips_users_are_not_auto_mapped_to_any_group():
    with patch("config.group_mapping.settings") as mock_settings:
        mock_settings.EXTERNAL_GROUP_MIPS_COM = "grp-mips"
        assert get_groups_for_email("someone@mips.com", is_external=True) == []
        assert get_groups_for_email("someone@mips.com", is_external=False) == []


def test_invalid_emails_still_return_no_groups():
    assert get_groups_for_email("", is_external=True) == []
    assert get_groups_for_email("evil@attacker.com@mips.com", is_external=True) == []
    assert get_groups_for_email("a" * 321 + "@example.com", is_external=True) == []
    assert get_groups_for_email("user@invalid", is_external=True) == []


def test_is_valid_email_checks():
    assert not is_valid_email("")
    assert not is_valid_email("a" * 321)
    assert not is_valid_email("invalid-email")
    assert not is_valid_email("two@at@signs.com")
    assert not is_valid_email("null\x00byte@domain.com")
    assert not is_valid_email("newline\n@domain.com")
    assert is_valid_email("valid.user+tag@domain.co.uk")


def test_extract_domain_checks():
    assert extract_domain("invalid") is None
    assert extract_domain("user@") is None
    assert extract_domain("user@" + "a" * 254 + ".com") is None
    assert extract_domain("user@-badstart.com") is None
    assert extract_domain("user@badend.com-") is None
    assert extract_domain("user@.badstart.com") is None
    assert extract_domain("user@badend.com.") is None
    assert extract_domain("user@nodot") is None
    assert extract_domain("User@Example.Com") == "example.com"


def test_is_allowed_mips_domain():
    assert is_allowed_mips_domain("mips.com")
    assert not is_allowed_mips_domain("other.com")
    assert not is_allowed_mips_domain("sub.mips.com")


def test_get_domain_mappings_and_group_assignment():
    with patch("config.group_mapping.settings") as mock_settings:
        mock_settings.EXTERNAL_GROUP_MIPS_COM = None
        mock_settings.GROUP_MIPS_COM = None
        mock_ext = _get_domain_mappings(is_external=True)
        mock_int = _get_domain_mappings(is_external=False)
        assert isinstance(mock_ext, dict)
        assert isinstance(mock_int, dict)

    with patch("config.group_mapping._get_domain_mappings", return_value={"partner.com": ["grp-p1", "grp-p2"]}):
        groups = get_groups_for_email("agent@partner.com", is_external=True)
        assert groups == ["grp-p1", "grp-p2"]
