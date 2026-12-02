import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi.testclient import TestClient
from application import app
from routes.artifactory_tokens import get_artifactory_service

client = TestClient(app)


def test_get_artifactory_service_uses_configured_credentials():
    with patch("routes.artifactory_tokens.settings") as mock_settings:
        mock_settings.JFROG_ACCESS_BASE_URL = "https://jfrog.example"
        mock_settings.JFROG_TOKEN = "admin-token"
        with patch("routes.artifactory_tokens.ArtifactoryTokenService") as service_class:
            result = get_artifactory_service()

    assert result is service_class.return_value
    service_class.assert_called_once_with(
        jfrog_url="https://jfrog.example",
        admin_token="admin-token",
    )


@pytest.fixture(autouse=True)
def override_artifactory_service():
    mock_service = MagicMock()
    mock_service.create_token = AsyncMock(return_value={"token_id": "tok-1", "access_token": "secret_token", "expires_in": 3600})
    mock_service.revoke_token = AsyncMock(return_value={"status": "deleted"})
    app.dependency_overrides[get_artifactory_service] = lambda: mock_service
    yield mock_service
    app.dependency_overrides.pop(get_artifactory_service, None)

@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
@patch("routes.artifactory_tokens.external_graph_client", new_callable=MagicMock)
@patch("routes.artifactory_tokens.DynamoDbService")
async def test_create_token_success(mock_dynamo_cls, mock_graph, mock_get_session, override_artifactory_service):
    mock_get_session.return_value = {"email": "user@mips.com"}
    mock_graph.search_user = AsyncMock(return_value={"userPrincipalName": "user@mips.com"})

    mock_dynamo_inst = MagicMock()
    mock_dynamo_inst.store_artifactory_token_async = AsyncMock()
    mock_dynamo_cls.return_value = mock_dynamo_inst

    response = client.post(
        "/api/artifactory-tokens/create-token",
        json={"tokenName": "my-test-token"},
        cookies={"user_session": "valid_session"}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["token_name"] == "my-test-token"
    assert data["access_token"] == "secret_token"

@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
async def test_create_token_no_session(mock_get_session):
    mock_get_session.return_value = None
    response = client.post("/api/artifactory-tokens/create-token", json={"tokenName": "test-token"})
    assert response.status_code == 200
    assert "User session data not found" in response.json()["error"]

@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
@patch("routes.artifactory_tokens.external_graph_client", new_callable=MagicMock)
async def test_create_token_user_not_found(mock_graph, mock_get_session):
    mock_get_session.return_value = {"email": "missing@mips.com"}
    mock_graph.search_user = AsyncMock(return_value=None)

    response = client.post("/api/artifactory-tokens/create-token", json={"tokenName": "test-token"})
    assert response.status_code == 200
    assert "User not found in Azure AD" in response.json()["error"]


@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
@patch("routes.artifactory_tokens.external_graph_client", new_callable=MagicMock)
async def test_create_token_user_without_principal_name(mock_graph, mock_get_session):
    mock_get_session.return_value = {"email": "user@mips.com"}
    mock_graph.search_user = AsyncMock(return_value={})

    response = client.post(
        "/api/artifactory-tokens/create-token",
        json={"tokenName": "test-token"},
        cookies={"user_session": "valid_session"},
    )

    assert response.json() == {"error": "User name not found."}


@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
@patch("routes.artifactory_tokens.external_graph_client", new_callable=MagicMock)
async def test_create_token_returns_service_errors(
    mock_graph, mock_get_session, override_artifactory_service
):
    mock_get_session.return_value = {"email": "user@mips.com"}
    mock_graph.search_user = AsyncMock(
        return_value={"userPrincipalName": "user@mips.com"}
    )
    override_artifactory_service.create_token.side_effect = RuntimeError("JFrog unavailable")

    response = client.post(
        "/api/artifactory-tokens/create-token",
        json={"tokenName": "test-token"},
        cookies={"user_session": "valid_session"},
    )

    assert "JFrog unavailable" in response.json()["error"]


@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
@patch("routes.artifactory_tokens._get_users_artifactory_tokens", new_callable=AsyncMock)
async def test_get_tokens_success(mock_get_tokens, mock_get_session):
    mock_get_session.return_value = {"email": "user@mips.com"}
    mock_get_tokens.return_value = ([{"token_id": "tok-1"}], 1)

    response = client.get("/api/artifactory-tokens/get-tokens", cookies={"user_session": "valid_session"})
    assert response.status_code == 200
    data = response.json()
    assert len(data["tokens"]) == 1
    assert data["total"] == 1

@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
async def test_get_tokens_no_session(mock_get_session):
    mock_get_session.return_value = None
    response = client.get("/api/artifactory-tokens/get-tokens")
    assert response.status_code == 200
    assert "User session data not found" in response.json()["error"]


@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
@patch(
    "routes.artifactory_tokens._get_users_artifactory_tokens",
    new_callable=AsyncMock,
    side_effect=RuntimeError("database unavailable"),
)
async def test_get_tokens_returns_error_payload(mock_get_tokens, mock_get_session):
    mock_get_session.return_value = {"email": "user@mips.com"}

    response = client.get(
        "/api/artifactory-tokens/get-tokens",
        cookies={"user_session": "valid_session"},
    )

    assert response.json() == {
        "tokens": [],
        "total": 0,
        "error": "An error occurred while fetching tokens: database unavailable",
    }


@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
@patch("routes.artifactory_tokens.DynamoDbService")
@patch("routes.artifactory_tokens.ArtifactoryTokenService")
@patch("routes.artifactory_tokens.settings")
async def test_delete_token_success(mock_settings, mock_artifactory_service_cls, mock_dynamo_cls, mock_get_session):
    mock_settings.JFROG_URL = "http://localhost"
    mock_settings.JFROG_ADMIN_TOKEN = "token-secret"

    mock_get_session.return_value = {"email": "user@mips.com"}
    mock_dynamo_inst = MagicMock()
    mock_dynamo_inst.get_artifactory_token_by_token_id = AsyncMock(return_value={"token": "tok-123"})
    mock_dynamo_cls.return_value = mock_dynamo_inst

    mock_service_inst = MagicMock()
    mock_service_inst.revoke_token = AsyncMock(return_value={"status": "deleted"})
    mock_artifactory_service_cls.return_value = mock_service_inst

    response = client.delete("/api/artifactory-tokens/tok-123", cookies={"user_session": "session"})
    assert response.status_code == 200
    assert response.json()["status"] == "deleted"

@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
async def test_delete_token_no_session(mock_get_session):
    mock_get_session.return_value = None
    response = client.delete("/api/artifactory-tokens/tok-123")
    assert response.status_code == 200
    assert "User session data not found" in response.json()["error"]


@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
@patch("routes.artifactory_tokens.DynamoDbService")
async def test_delete_token_not_owned(mock_dynamo_cls, mock_get_session):
    mock_get_session.return_value = {"email": "user@mips.com"}
    mock_dynamo_cls.return_value.get_artifactory_token_by_token_id = AsyncMock(
        return_value={"token": None}
    )

    response = client.delete(
        "/api/artifactory-tokens/tok-123",
        cookies={"user_session": "valid_session"},
    )

    assert response.json() == {
        "error": "Token not found or does not belong to the user."
    }


@pytest.mark.asyncio
@patch("routes.artifactory_tokens.get_user_session_data")
@patch("routes.artifactory_tokens.DynamoDbService")
async def test_delete_token_returns_service_error(mock_dynamo_cls, mock_get_session):
    mock_get_session.return_value = {"email": "user@mips.com"}
    mock_dynamo_cls.return_value.get_artifactory_token_by_token_id = AsyncMock(
        side_effect=RuntimeError("database unavailable")
    )

    response = client.delete(
        "/api/artifactory-tokens/tok-123",
        cookies={"user_session": "valid_session"},
    )

    assert response.json() == {
        "error": "An error occurred while deleting the token: database unavailable"
    }
