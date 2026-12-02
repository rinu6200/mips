"""
Unit tests for utils/session.py impersonation support
"""

import pytest
from starlette.requests import Request
from utils.session import (
    create_session_token,
    decode_session_token,
    validate_user_session,
)


def test_create_session_token_with_impersonation():
    token = create_session_token(
        email="cust@example.com",
        groups=["grp-1", "grp-2"],
        display_name="Customer User",
        is_impersonating=True,
        impersonation_session_id="custom-uuid-123",
    )

    data = decode_session_token(token)
    assert data["email"] == "cust@example.com"
    assert data["displayName"] == "Customer User"
    assert data["groups"] == ["grp-1", "grp-2"]
    assert data["isImpersonating"] is True
    assert data["impersonatedUserId"] == "cust@example.com"
    assert data["impersonationSessionId"] == "custom-uuid-123"


def test_validate_user_session_with_impersonation_request_state():
    impersonation_token = create_session_token(
        email="cust@example.com",
        groups=["grp-customer"],
        is_impersonating=True,
        impersonation_session_id="custom-uuid-456",
    )

    scope = {
        "type": "http",
        "method": "GET",
        "path": "/api/jira/tickets",
        "headers": [],
    }
    req = Request(scope)
    req.state.impersonation_token = impersonation_token

    # Pass request with impersonation_token in state
    session_data = validate_user_session(request=req)
    assert session_data["email"] == "cust@example.com"
    assert session_data["isImpersonating"] is True
    assert session_data["impersonatedUserId"] == "cust@example.com"
