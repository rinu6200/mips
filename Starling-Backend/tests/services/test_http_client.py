"""
Unit tests for services/http_client.py (Generic HTTP Client wrapper)
"""

import pytest
import respx
import httpx
from services.http_client import HttpClient


@pytest.fixture
def http_client():
    return HttpClient(base_url="https://api.example.com", token="secret-token", timeout=10)


class TestHttpClient:
    @pytest.mark.asyncio
    @respx.mock
    async def test_get_request_json_success(self, http_client):
        respx.get("https://api.example.com/items").mock(
            return_value=httpx.Response(200, json={"items": [1, 2, 3]})
        )

        res = await http_client.get("items")
        assert res == {
            "success": True,
            "status_code": 200,
            "data": {"items": [1, 2, 3]},
            "message": None,
        }

    @pytest.mark.asyncio
    @respx.mock
    async def test_post_request_text_response(self, http_client):
        respx.post("https://api.example.com/submit").mock(
            return_value=httpx.Response(201, text="Created successfully")
        )

        res = await http_client.post("submit", json={"name": "test"})
        assert res == {
            "success": True,
            "status_code": 201,
            "data": "Created successfully",
            "message": None,
        }

    @pytest.mark.asyncio
    @respx.mock
    async def test_put_request_empty_body(self, http_client):
        respx.put("https://api.example.com/update/1").mock(
            return_value=httpx.Response(200, text="")
        )

        res = await http_client.put("update/1")
        assert res["success"] is True
        assert res["data"] is None

    @pytest.mark.asyncio
    @respx.mock
    async def test_patch_request_client_error(self, http_client):
        respx.patch("https://api.example.com/patch/1").mock(
            return_value=httpx.Response(400, json={"error": "Bad payload"})
        )

        res = await http_client.patch("patch/1", json={"foo": "bar"})
        assert res["success"] is False
        assert res["status_code"] == 400
        assert res["data"] == {"error": "Bad payload"}
        assert res["message"] == "Bad Request"

    @pytest.mark.asyncio
    @respx.mock
    async def test_delete_request_server_error(self, http_client):
        respx.delete("https://api.example.com/remove/1").mock(
            return_value=httpx.Response(500, text="Internal Server Error")
        )

        res = await http_client.delete("remove/1")
        assert res["success"] is False
        assert res["status_code"] == 500
        assert res["data"] == "Internal Server Error"
        assert res["message"] == "Internal Server Error"

    @pytest.mark.asyncio
    @respx.mock
    async def test_request_connection_error(self, http_client):
        respx.get("https://api.example.com/down").side_effect = httpx.ConnectError("Connection refused")

        res = await http_client.get("down")
        assert res["success"] is False
        assert res["status_code"] == 503
        assert "Unable to connect to remote server" in res["message"]

    @pytest.mark.asyncio
    @respx.mock
    async def test_request_generic_exception(self, http_client):
        respx.get("https://api.example.com/crash").side_effect = ValueError("Unexpected crash")

        res = await http_client.get("crash")
        assert res["success"] is False
        assert res["status_code"] == 500
        assert res["message"] == "Unexpected crash"
