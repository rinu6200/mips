import pytest
import jwt
from unittest.mock import MagicMock, patch
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from middleware.error_handler import add_exception_handlers

@pytest.fixture
def error_app():
    app = FastAPI()
    add_exception_handlers(app)

    @app.get("/raise-expired-jwt")
    async def raise_expired():
        raise jwt.ExpiredSignatureError("Signature has expired")

    @app.get("/raise-invalid-jwt")
    async def raise_invalid():
        raise jwt.InvalidTokenError("Token signature invalid")

    @app.get("/raise-unhandled")
    async def raise_unhandled():
        raise RuntimeError("Database connection crashed")

    return app

def test_jwt_expired_handler_dev_and_prod(error_app):
    client = TestClient(error_app, raise_server_exceptions=False)

    # Dev environment
    with patch("middleware.error_handler.settings.ENVIRONMENT", "development"):
        res = client.get("/raise-expired-jwt")
        assert res.status_code == 401
        assert res.json()["error"] == "Token has expired"
        assert "Signature has expired" in res.json()["detail"]

    # Prod environment
    with patch("middleware.error_handler.settings.ENVIRONMENT", "production"):
        res = client.get("/raise-expired-jwt")
        assert res.status_code == 401
        assert res.json() == {"error": "Token has expired"}

def test_jwt_invalid_handler_dev_and_prod(error_app):
    client = TestClient(error_app, raise_server_exceptions=False)

    # Dev environment
    with patch("middleware.error_handler.settings.ENVIRONMENT", "development"):
        res = client.get("/raise-invalid-jwt")
        assert res.status_code == 401
        assert res.json()["error"] == "Invalid token"

    # Prod environment
    with patch("middleware.error_handler.settings.ENVIRONMENT", "production"):
        res = client.get("/raise-invalid-jwt")
        assert res.status_code == 401
        assert res.json() == {"error": "Invalid token"}

def test_general_exception_handler_dev_and_prod(error_app):
    client = TestClient(error_app, raise_server_exceptions=False)

    # Dev environment
    with patch("middleware.error_handler.settings.ENVIRONMENT", "development"):
        res = client.get("/raise-unhandled")
        assert res.status_code == 500
        assert res.json()["error"] == "Internal server error"
        assert "Database connection crashed" in res.json()["detail"]

    # Prod environment
    with patch("middleware.error_handler.settings.ENVIRONMENT", "production"):
        res = client.get("/raise-unhandled")
        assert res.status_code == 500
        assert res.json()["error"] == "Internal server error"
        assert "message" in res.json()
