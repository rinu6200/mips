"""
Unit tests for features/jira/helpers/helper.py
"""
import base64
import pytest
from unittest.mock import AsyncMock, MagicMock, patch


# ---------------------------------------------------------------------------
# _normalize_and_validate_email_list
# ---------------------------------------------------------------------------

def test_normalize_email_list_none_returns_none():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    assert _normalize_and_validate_email_list(None) is None


def test_normalize_email_list_empty_string_returns_none():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    assert _normalize_and_validate_email_list("") is None
    assert _normalize_and_validate_email_list("   ") is None
    assert _normalize_and_validate_email_list(", ,") is None


def test_normalize_email_list_non_string_raises():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    with pytest.raises(ValueError, match="comma-separated string"):
        _normalize_and_validate_email_list(["a@gf.com"])  # type: ignore


def test_normalize_email_list_invalid_format_raises():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    with pytest.raises(ValueError, match="Invalid email format"):
        _normalize_and_validate_email_list("notanemail")


def test_normalize_email_list_disallowed_domain_raises():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    with pytest.raises(ValueError, match="not allowed"):
        _normalize_and_validate_email_list("user@gmail.com")


def test_normalize_email_list_too_many_raises():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    # Create 11 valid emails (max is 10)
    emails = ", ".join(f"user{i}@gf.com" for i in range(11))
    with pytest.raises(ValueError, match="Maximum"):
        _normalize_and_validate_email_list(emails)


def test_normalize_email_list_deduplication():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    result = _normalize_and_validate_email_list("user@gf.com, user@gf.com, other@mips.com")
    assert result == "user@gf.com, other@mips.com"


def test_normalize_email_list_valid_single():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    result = _normalize_and_validate_email_list("alice@globalfoundries.com")
    assert result == "alice@globalfoundries.com"


def test_normalize_email_list_valid_multiple():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    result = _normalize_and_validate_email_list("alice@gf.com, bob@mips.com")
    assert result == "alice@gf.com, bob@mips.com"


def test_normalize_email_list_case_normalization():
    from features.jira.helpers.helper import _normalize_and_validate_email_list
    result = _normalize_and_validate_email_list("Alice@GF.COM")
    assert result == "alice@gf.com"


# ---------------------------------------------------------------------------
# generate_token
# ---------------------------------------------------------------------------

def test_generate_token_returns_base64_string():
    from features.jira.helpers.helper import generate_token
    with patch("features.jira.helpers.helper.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "test_secret"
        token = generate_token("ATLPORTAL-123", "approver@example.com", "approve")
    assert isinstance(token, str)
    # Must be decodeable base64
    decoded = base64.urlsafe_b64decode(token.encode("utf-8")).decode("utf-8")
    assert decoded  # non-empty


def test_generate_token_contains_issue_key_and_decision():
    from features.jira.helpers.helper import generate_token
    with patch("features.jira.helpers.helper.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "test_secret"
        token = generate_token("ATLPORTAL-999", "approver@example.com", "decline")
    decoded = base64.urlsafe_b64decode(token.encode("utf-8")).decode("utf-8")
    assert "ATLPORTAL-999" in decoded
    assert "approver@example.com" in decoded
    assert "decline" in decoded


def test_generate_token_contains_pipe_separator():
    from features.jira.helpers.helper import generate_token
    with patch("features.jira.helpers.helper.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "mysecret"
        token = generate_token("KEY-1", "e@gf.com", "approve")
    decoded = base64.urlsafe_b64decode(token.encode("utf-8")).decode("utf-8")
    assert "|" in decoded


def test_generate_token_uses_default_secret_when_none():
    from features.jira.helpers.helper import generate_token
    with patch("features.jira.helpers.helper.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = None
        # Should not raise
        token = generate_token("KEY-2", "user@gf.com", "approve")
    assert token


# ---------------------------------------------------------------------------
# _eval_form_value
# ---------------------------------------------------------------------------

def test_eval_form_value_direct_key_match():
    from features.jira.helpers.helper import _eval_form_value
    form = {"Company Name": "Acme Corp"}
    assert _eval_form_value(form, "Company Name") == "Acme Corp"


def test_eval_form_value_suffix_match():
    from features.jira.helpers.helper import _eval_form_value
    form = {"[Q1] Company Name": "Acme Corp"}
    # suffix is "] Company Name"
    assert _eval_form_value(form, "Company Name") == "Acme Corp"


def test_eval_form_value_prefix_match():
    from features.jira.helpers.helper import _eval_form_value
    form = {"[Company Name] extra description": "Acme Corp"}
    assert _eval_form_value(form, "Company Name") == "Acme Corp"


def test_eval_form_value_empty_form():
    from features.jira.helpers.helper import _eval_form_value
    assert _eval_form_value({}, "Any Label") == ""


def test_eval_form_value_none_label():
    from features.jira.helpers.helper import _eval_form_value
    assert _eval_form_value({"key": "val"}, None) == ""  # type: ignore


def test_eval_form_value_non_dict_form():
    from features.jira.helpers.helper import _eval_form_value
    assert _eval_form_value("not a dict", "label") == ""  # type: ignore


def test_eval_form_value_no_match_returns_empty():
    from features.jira.helpers.helper import _eval_form_value
    form = {"Other Field": "value"}
    assert _eval_form_value(form, "Missing Label") == ""


def test_eval_form_value_strips_whitespace():
    from features.jira.helpers.helper import _eval_form_value
    form = {"Company Name": "  Acme Corp  "}
    assert _eval_form_value(form, "Company Name") == "Acme Corp"


# ---------------------------------------------------------------------------
# _get_user_account_type_with_retry
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_get_user_account_type_with_retry_returns_on_first_success():
    from features.jira.helpers.helper import _get_user_account_type_with_retry
    mock_client = MagicMock()
    mock_client.get_user_account_type = AsyncMock(
        return_value={"accountId": "abc123", "accountType": "customer"}
    )
    result = await _get_user_account_type_with_retry(mock_client, "user@gf.com", attempts=3)
    assert result["accountId"] == "abc123"
    assert mock_client.get_user_account_type.call_count == 1


@pytest.mark.asyncio
async def test_get_user_account_type_with_retry_retries_on_empty():
    from features.jira.helpers.helper import _get_user_account_type_with_retry
    mock_client = MagicMock()
    # First two calls return empty, third returns valid
    mock_client.get_user_account_type = AsyncMock(
        side_effect=[
            {},
            {},
            {"accountId": "abc123", "accountType": "customer"},
        ]
    )
    result = await _get_user_account_type_with_retry(
        mock_client, "user@gf.com", attempts=3, delays_seconds=[0.0, 0.0, 0.0]
    )
    assert result["accountId"] == "abc123"
    assert mock_client.get_user_account_type.call_count == 3


@pytest.mark.asyncio
async def test_get_user_account_type_with_retry_returns_last_on_failure():
    from features.jira.helpers.helper import _get_user_account_type_with_retry
    mock_client = MagicMock()
    mock_client.get_user_account_type = AsyncMock(return_value={})
    result = await _get_user_account_type_with_retry(
        mock_client, "user@gf.com", attempts=2, delays_seconds=[0.0, 0.0]
    )
    assert result == {}


# ---------------------------------------------------------------------------
# _ensure_requester_account_id
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_ensure_requester_account_id_returns_id_when_found():
    from features.jira.helpers.helper import _ensure_requester_account_id
    mock_client = MagicMock()
    # _resolve_jira_account_id_with_retry resolves to an account id
    mock_client.get_user_account_type = AsyncMock(
        return_value={"accountId": "user-acct-id", "accountType": "customer"}
    )
    result = await _ensure_requester_account_id(mock_client, "user@gf.com")
    assert result == "user-acct-id"


@pytest.mark.asyncio
async def test_ensure_requester_account_id_returns_none_for_empty_email():
    from features.jira.helpers.helper import _ensure_requester_account_id
    mock_client = MagicMock()
    result = await _ensure_requester_account_id(mock_client, "")
    assert result is None


@pytest.mark.asyncio
async def test_ensure_requester_account_id_creates_customer_when_not_found():
    from features.jira.helpers.helper import _ensure_requester_account_id
    mock_client = MagicMock()
    # First retry attempt finds no account, then customer is created
    mock_client.get_user_account_type = AsyncMock(return_value={})
    mock_client.create_service_desk_customer = AsyncMock(
        return_value={"success": True, "customer": {"accountId": "new-acct-id"}}
    )
    result = await _ensure_requester_account_id(mock_client, "newuser@gf.com")
    assert result == "new-acct-id"


@pytest.mark.asyncio
async def test_ensure_requester_account_id_returns_none_when_customer_creation_fails():
    from features.jira.helpers.helper import _ensure_requester_account_id
    mock_client = MagicMock()
    mock_client.get_user_account_type = AsyncMock(return_value={})
    mock_client.create_service_desk_customer = AsyncMock(
        return_value={"success": False, "error": "Failed"}
    )
    result = await _ensure_requester_account_id(mock_client, "unknown@gf.com")
    assert result is None


# ---------------------------------------------------------------------------
# _resolve_account_info
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_resolve_account_info_returns_readonlyagent_shortcut():
    from features.jira.helpers.helper import _resolve_account_info
    session = {"accountType": "readonlyagent"}
    account_type, account_id = await _resolve_account_info(session, None)
    assert account_type == "readonlyagent"
    assert account_id is None


@pytest.mark.asyncio
async def test_resolve_account_info_uses_cached_session_data():
    from features.jira.helpers.helper import _resolve_account_info
    session = {"accountType": "customer", "accountId": "cached-id"}
    account_type, account_id = await _resolve_account_info(session, None)
    assert account_type == "customer"
    assert account_id == "cached-id"


@pytest.mark.asyncio
async def test_resolve_account_info_fetches_from_jira_when_missing():
    from features.jira.helpers.helper import _resolve_account_info
    mock_client = MagicMock()
    mock_client.get_user_account_type = AsyncMock(
        return_value={"accountId": "jira-id", "accountType": "atlassian"}
    )
    session = {"email": "agent@mips.com"}
    account_type, account_id = await _resolve_account_info(session, mock_client)
    assert account_type == "atlassian"
    assert account_id == "jira-id"


@pytest.mark.asyncio
async def test_resolve_account_info_defaults_to_customer_when_no_type():
    from features.jira.helpers.helper import _resolve_account_info
    mock_client = MagicMock()
    mock_client.get_user_account_type = AsyncMock(return_value={"error": "not found"})
    session = {"email": "unknown@gf.com"}
    account_type, account_id = await _resolve_account_info(session, mock_client)
    assert account_type == "customer"
    assert account_id is None


@pytest.mark.asyncio
async def test_resolve_account_info_handles_jira_exception():
    from features.jira.helpers.helper import _resolve_account_info
    mock_client = MagicMock()
    mock_client.get_user_account_type = AsyncMock(side_effect=Exception("network error"))
    session = {"email": "user@gf.com"}
    # Should not raise; falls back gracefully
    account_type, account_id = await _resolve_account_info(session, mock_client)
    assert account_type == "customer"


# ---------------------------------------------------------------------------
# _provision_jsm_customer_on_service_desk
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_provision_jsm_customer_missing_email():
    from features.jira.helpers.helper import _provision_jsm_customer_on_service_desk
    mock_client = MagicMock()
    result = await _provision_jsm_customer_on_service_desk(mock_client, "")
    assert result["jsmCustomer"]["status"] == "failed"
    assert result["jsmServiceDesk"]["status"] == "failed"


@pytest.mark.asyncio
async def test_provision_jsm_customer_created_successfully():
    from features.jira.helpers.helper import _provision_jsm_customer_on_service_desk
    mock_client = MagicMock()
    mock_client.create_service_desk_customer = AsyncMock(
        return_value={"success": True, "customer": {"accountId": "new-id", "alreadyExists": False}}
    )
    mock_client.add_customers_to_service_desk = AsyncMock(
        return_value={"success": True, "alreadyAdded": False}
    )
    with patch("features.jira.helpers.helper.settings") as mock_settings:
        mock_settings.JIRA_SERVICE_DESK_ID = "1"
        result = await _provision_jsm_customer_on_service_desk(mock_client, "user@gf.com")
    assert result["jsmCustomer"]["status"] == "created"
    assert result["jsmServiceDesk"]["status"] == "added"


@pytest.mark.asyncio
async def test_provision_jsm_customer_already_exists():
    from features.jira.helpers.helper import _provision_jsm_customer_on_service_desk
    mock_client = MagicMock()
    mock_client.create_service_desk_customer = AsyncMock(
        return_value={"success": True, "customer": {"accountId": "existing-id", "alreadyExists": True}}
    )
    mock_client.add_customers_to_service_desk = AsyncMock(
        return_value={"success": True, "alreadyAdded": True}
    )
    with patch("features.jira.helpers.helper.settings") as mock_settings:
        mock_settings.JIRA_SERVICE_DESK_ID = "1"
        result = await _provision_jsm_customer_on_service_desk(mock_client, "user@gf.com")
    assert result["jsmCustomer"]["status"] == "already_exists"
    assert result["jsmServiceDesk"]["status"] == "already_added"


@pytest.mark.asyncio
async def test_provision_jsm_customer_no_account_id_resolved():
    from features.jira.helpers.helper import _provision_jsm_customer_on_service_desk
    mock_client = MagicMock()
    mock_client.create_service_desk_customer = AsyncMock(
        return_value={"success": False, "error": "creation failed"}
    )
    mock_client.get_user_account_type = AsyncMock(return_value={})
    with patch("features.jira.helpers.helper.settings") as mock_settings:
        mock_settings.JIRA_SERVICE_DESK_ID = "1"
        result = await _provision_jsm_customer_on_service_desk(mock_client, "user@gf.com")
    assert result["jsmCustomer"]["status"] == "failed"
    assert result["jsmServiceDesk"]["status"] == "failed"


@pytest.mark.asyncio
async def test_provision_jsm_customer_no_service_desk_id():
    from features.jira.helpers.helper import _provision_jsm_customer_on_service_desk
    mock_client = MagicMock()
    mock_client.create_service_desk_customer = AsyncMock(
        return_value={"success": True, "customer": {"accountId": "acct-id", "alreadyExists": False}}
    )
    with patch("features.jira.helpers.helper.settings") as mock_settings:
        mock_settings.JIRA_SERVICE_DESK_ID = ""
        result = await _provision_jsm_customer_on_service_desk(mock_client, "user@gf.com")
    assert result["jsmServiceDesk"]["status"] == "failed"
    assert "JIRA_SERVICE_DESK_ID" in result["jsmServiceDesk"]["error"]


# ---------------------------------------------------------------------------
# _add_user_to_entra_group
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_add_user_to_entra_group_no_graph_client():
    from features.jira.helpers.helper import _add_user_to_entra_group
    with patch("features.jira.helpers.helper.external_graph_client", None):
        result = await _add_user_to_entra_group("user@gf.com", "group-id-123")
    assert result["status"] == "failed"
    assert "not configured" in result["error"]


@pytest.mark.asyncio
async def test_add_user_to_entra_group_no_group_id():
    from features.jira.helpers.helper import _add_user_to_entra_group
    mock_graph = MagicMock()
    with patch("features.jira.helpers.helper.external_graph_client", mock_graph):
        result = await _add_user_to_entra_group("user@gf.com", "")
    assert result["status"] == "failed"
    assert "not configured" in result["error"]


@pytest.mark.asyncio
async def test_add_user_to_entra_group_user_not_found():
    from features.jira.helpers.helper import _add_user_to_entra_group
    mock_graph = MagicMock()
    mock_graph.search_user = AsyncMock(return_value=None)
    with patch("features.jira.helpers.helper.external_graph_client", mock_graph):
        result = await _add_user_to_entra_group("unknown@gf.com", "group-id")
    assert result["status"] == "failed"
    assert "not found" in result["error"]


@pytest.mark.asyncio
async def test_add_user_to_entra_group_already_member():
    from features.jira.helpers.helper import _add_user_to_entra_group
    mock_graph = MagicMock()
    mock_graph.search_user = AsyncMock(return_value={"id": "user-oid"})
    mock_graph.check_user_in_group = AsyncMock(return_value=True)
    with patch("features.jira.helpers.helper.external_graph_client", mock_graph):
        result = await _add_user_to_entra_group("user@gf.com", "group-id")
    assert result["status"] == "already_member"
    assert result["groupId"] == "group-id"


@pytest.mark.asyncio
async def test_add_user_to_entra_group_added_successfully():
    from features.jira.helpers.helper import _add_user_to_entra_group
    mock_graph = MagicMock()
    mock_graph.search_user = AsyncMock(return_value={"id": "user-oid"})
    mock_graph.check_user_in_group = AsyncMock(return_value=False)
    mock_graph.add_user_to_group = AsyncMock(return_value=True)
    with patch("features.jira.helpers.helper.external_graph_client", mock_graph):
        result = await _add_user_to_entra_group("user@gf.com", "group-id")
    assert result["status"] == "added"
    assert result["groupId"] == "group-id"


@pytest.mark.asyncio
async def test_add_user_to_entra_group_add_fails():
    from features.jira.helpers.helper import _add_user_to_entra_group
    mock_graph = MagicMock()
    mock_graph.search_user = AsyncMock(return_value={"id": "user-oid"})
    mock_graph.check_user_in_group = AsyncMock(return_value=False)
    mock_graph.add_user_to_group = AsyncMock(return_value=False)
    with patch("features.jira.helpers.helper.external_graph_client", mock_graph):
        result = await _add_user_to_entra_group("user@gf.com", "group-id")
    assert result["status"] == "failed"


@pytest.mark.asyncio
async def test_add_user_to_entra_group_handles_exception():
    from features.jira.helpers.helper import _add_user_to_entra_group
    mock_graph = MagicMock()
    mock_graph.search_user = AsyncMock(side_effect=Exception("Graph API error"))
    with patch("features.jira.helpers.helper.external_graph_client", mock_graph):
        result = await _add_user_to_entra_group("user@gf.com", "group-id")
    assert result["status"] == "failed"
    assert "Graph API error" in result["error"]


# ---------------------------------------------------------------------------
# _normalize_and_validate_custom_labels & _parse_custom_labels_field
# ---------------------------------------------------------------------------

def test_normalize_custom_labels_allows_spaces_and_deduplicates():
    from features.jira.helpers.helper import _normalize_and_validate_custom_labels
    res = _normalize_and_validate_custom_labels(["  Board   Bringup ", "board bringup", "Linux Kernel 6.1"])
    assert res == ["Board Bringup", "Linux Kernel 6.1"]


def test_normalize_custom_labels_empty_or_none():
    from features.jira.helpers.helper import _normalize_and_validate_custom_labels
    assert _normalize_and_validate_custom_labels(None) == []
    assert _normalize_and_validate_custom_labels([]) == []
    assert _normalize_and_validate_custom_labels(["   "]) == []


def test_normalize_custom_labels_rejects_commas_and_quotes():
    from features.jira.helpers.helper import _normalize_and_validate_custom_labels
    with pytest.raises(ValueError, match="cannot contain commas"):
        _normalize_and_validate_custom_labels(["bad,label"])
    with pytest.raises(ValueError, match="cannot contain commas"):
        _normalize_and_validate_custom_labels(['bad"label'])


def test_normalize_custom_labels_rejects_too_long_or_too_many():
    from features.jira.helpers.helper import _normalize_and_validate_custom_labels
    with pytest.raises(ValueError, match="exceeds maximum length"):
        _normalize_and_validate_custom_labels(["x" * 51])
    with pytest.raises(ValueError, match="Maximum 20 labels"):
        _normalize_and_validate_custom_labels([f"label-{i}" for i in range(21)])


def test_parse_custom_labels_field():
    from features.jira.helpers.helper import _parse_custom_labels_field
    assert _parse_custom_labels_field(None) == []
    assert _parse_custom_labels_field("Label One, Label Two , ") == ["Label One", "Label Two"]
    assert _parse_custom_labels_field(["Label A", {"value": "Label B"}]) == ["Label A", "Label B"]
