"""
Unit tests for services/artifactory_token_service.py (JFrog Artifactory REST tokens API)
"""

import pytest
import respx
import httpx
from unittest.mock import AsyncMock, patch

from services.artifactory_token_service import (
    ArtifactoryTokenService,
    _get_users_artifactory_tokens,
)


@pytest.fixture
def token_service():
    return ArtifactoryTokenService(
        jfrog_url="https://jfrog.example.com/artifactory",
        admin_token="admin-secret-token",
    )


class TestArtifactoryTokenService:
    @pytest.mark.asyncio
    @respx.mock
    async def test_create_token_success(self, token_service):
        # MIDAS-218: create_token verifies the user exists in Artifactory first
        respx.get("https://jfrog.example.com/artifactory/access/api/v2/users/user@mips.com").mock(
            return_value=httpx.Response(200, json={"username": "user@mips.com"})
        )
        respx.post("https://jfrog.example.com/artifactory/access/api/v1/tokens").mock(
            return_value=httpx.Response(
                201,
                json={
                    "token_id": "tok-123",
                    "access_token": "jfrog-jwt-token",
                    "expires_in": 86400,
                },
            )
        )

        res = await token_service.create_token(username="user@mips.com", token_name="MyToken")
        assert res["token_id"] == "tok-123"
        assert res["access_token"] == "jfrog-jwt-token"

    @pytest.mark.asyncio
    @respx.mock
    async def test_create_token_error(self, token_service):
        # User must pass Artifactory verification before the create POST runs
        respx.get("https://jfrog.example.com/artifactory/access/api/v2/users/invalid").mock(
            return_value=httpx.Response(200, json={"username": "invalid"})
        )
        # API logs response.json() before raise_for_status, so error body must be JSON
        respx.post("https://jfrog.example.com/artifactory/access/api/v1/tokens").mock(
            return_value=httpx.Response(400, json={"error": "Invalid username"})
        )

        with pytest.raises(httpx.HTTPStatusError):
            await token_service.create_token(username="invalid", token_name="MyToken")

    @pytest.mark.asyncio
    @respx.mock
    async def test_list_tokens_success(self, token_service):
        respx.get("https://jfrog.example.com/artifactory/access/api/v1/tokens").mock(
            return_value=httpx.Response(
                200, json={"tokens": [{"token_id": "tok-1"}, {"token_id": "tok-2"}]}
            )
        )

        res = await token_service.list_tokens()
        assert len(res["tokens"]) == 2

    @pytest.mark.asyncio
    @respx.mock
    async def test_revoke_token_success(self, token_service):
        respx.post("https://jfrog.example.com/artifactory/access/api/v1/tokens/revoke").mock(
            return_value=httpx.Response(200, json={"result": "revoked"})
        )

        res = await token_service.revoke_token(token_id="tok-123")
        assert res == {"result": "revoked"}

    @pytest.mark.asyncio
    @respx.mock
    async def test_revoke_token_error(self, token_service):
        respx.post("https://jfrog.example.com/artifactory/access/api/v1/tokens/revoke").mock(
            return_value=httpx.Response(404, text="Token not found")
        )

        with pytest.raises(httpx.HTTPStatusError):
            await token_service.revoke_token(token_id="tok-missing")


class TestGetUsersArtifactoryTokens:
    @pytest.mark.asyncio
    async def test_get_users_artifactory_tokens_empty(self):
        with patch("services.artifactory_token_service.DynamoDbService") as mock_dynamo_cls:
            mock_inst = AsyncMock()
            mock_inst.get_artifactory_tokens.return_value = {}
            mock_dynamo_cls.return_value = mock_inst

            tokens, total = await _get_users_artifactory_tokens("user@mips.com")
            assert tokens == []
            assert total == 0

    @pytest.mark.asyncio
    async def test_get_users_artifactory_tokens_formatting(self):
        with patch("services.artifactory_token_service.DynamoDbService") as mock_dynamo_cls, \
             patch("services.artifactory_token_service.artifactory_format_date", side_effect=lambda x: str(x)), \
             patch("services.artifactory_token_service.unix_to_human", side_effect=lambda x: str(x)):
            mock_inst = AsyncMock()
            mock_inst.get_artifactory_tokens.return_value = {
                "tokens": [
                    {
                        "token_id": "tok-1",
                        "createdAt": "2026-10-07T12:00:00.000Z",
                        "expiry": 1700000000,
                    }
                ],
                "total": 1,
            }
            mock_dynamo_cls.return_value = mock_inst

            tokens, total = await _get_users_artifactory_tokens("user@mips.com")
            assert total == 1
            assert tokens[0]["id"] == "tok-1"

    @pytest.mark.asyncio
    async def test_get_users_artifactory_tokens_exception(self):
        with patch("services.artifactory_token_service.DynamoDbService", side_effect=Exception("DB Error")):
            tokens, total = await _get_users_artifactory_tokens("user@mips.com")
            assert tokens == []
            assert total == 0
