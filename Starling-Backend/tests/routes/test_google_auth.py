from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

import routes.google_auth as google_auth


@pytest.mark.asyncio
async def test_google_login_requires_configuration_and_builds_redirect():
    with patch.object(google_auth.settings, "GOOGLE_CLIENT_ID", ""):
        with pytest.raises(HTTPException) as exc:
            await google_auth.google_login()
    assert exc.value.status_code == 500

    with patch.object(google_auth.settings, "GOOGLE_CLIENT_ID", "client-id"), patch.object(
        google_auth.settings, "FRONTEND_URL", "https://frontend.test"
    ):
        response = await google_auth.google_login()

    assert response.status_code == 307
    assert "client_id=client-id" in response.headers["location"]


@pytest.mark.asyncio
async def test_google_callback_validates_code_and_token_exchange():
    with pytest.raises(HTTPException) as exc:
        await google_auth.google_callback()
    assert exc.value.status_code == 400

    failed_response = MagicMock(status_code=401)
    with patch("requests.post", return_value=failed_response):
        with pytest.raises(HTTPException) as exc:
            await google_auth.google_callback("code")
    assert exc.value.status_code == 401

    no_token_response = MagicMock(status_code=200)
    no_token_response.json.return_value = {}
    with patch("requests.post", return_value=no_token_response):
        with pytest.raises(HTTPException) as exc:
            await google_auth.google_callback("code")
    assert exc.value.status_code == 401


@pytest.mark.asyncio
async def test_google_callback_creates_missing_user_and_sets_session_cookies():
    token_response = MagicMock(status_code=200)
    token_response.json.return_value = {"id_token": "google-token"}
    graph = MagicMock()
    graph.search_user = AsyncMock(return_value=None)
    graph.create_user = AsyncMock()

    with patch.multiple(
        google_auth.settings,
        GOOGLE_CLIENT_ID="client-id",
        GOOGLE_CLIENT_SECRET="client-secret",
        FRONTEND_URL="https://frontend.test",
        ENVIRONMENT="development",
    ), patch("requests.post", return_value=token_response), patch.object(
        google_auth.id_token,
        "verify_oauth2_token",
        return_value={"email": "new@example.com", "name": "New User"},
    ), patch.object(google_auth, "GraphAPIClient", return_value=graph), patch.object(
        google_auth, "create_session_token", return_value="session"
    ):
        response = await google_auth.google_callback("code")

    graph.search_user.assert_awaited_once_with("new@example.com")
    graph.create_user.assert_awaited_once_with("new@example.com", "New User", external=True)
    assert response.headers["location"] == "https://frontend.test/customerportal"
    assert "user_session=session" in response.headers["set-cookie"]
    assert "Domain=localhost" in response.headers["set-cookie"]


@pytest.mark.asyncio
async def test_google_callback_existing_user_and_graph_sync_failure_still_logs_in():
    token_response = MagicMock(status_code=200)
    token_response.json.return_value = {"id_token": "google-token"}
    graph = MagicMock()
    graph.search_user = AsyncMock(return_value={"id": "existing"})
    graph.create_user = AsyncMock()

    with patch.multiple(
        google_auth.settings,
        GOOGLE_CLIENT_ID="client-id",
        GOOGLE_CLIENT_SECRET="client-secret",
        FRONTEND_URL="https://frontend.test",
        ENVIRONMENT="production",
    ), patch("requests.post", return_value=token_response), patch.object(
        google_auth.id_token,
        "verify_oauth2_token",
        return_value={"email": "existing@example.com"},
    ), patch.object(google_auth, "GraphAPIClient", return_value=graph), patch.object(
        google_auth, "create_session_token", return_value="session"
    ):
        response = await google_auth.google_callback("code")

    graph.create_user.assert_not_awaited()
    assert "Secure" in response.headers["set-cookie"]
    assert "domain=localhost" not in response.headers["set-cookie"]

    graph.search_user.side_effect = RuntimeError("directory unavailable")
    with patch("requests.post", return_value=token_response), patch.object(
        google_auth.id_token,
        "verify_oauth2_token",
        return_value={"email": "existing@example.com", "name": "User"},
    ), patch.object(google_auth, "GraphAPIClient", return_value=graph), patch.object(
        google_auth, "create_session_token", return_value="session"
    ):
        response = await google_auth.google_callback("code")
    assert response.status_code == 307
