import pytest
from unittest.mock import AsyncMock, patch, MagicMock
from fastapi.testclient import TestClient
import application

def test_application_instance():
    assert application.app is not None
    assert application.application is application.app
    assert application.app.title == "MIPS API"

def test_health_endpoint():
    client = TestClient(application.app)
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"

@pytest.mark.asyncio
async def test_lifespan():
    with patch("application.close_shared_http_client", new_callable=AsyncMock) as mock_close:
        async with application.lifespan(application.app):
            pass
        mock_close.assert_called_once()
