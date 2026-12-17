import pytest
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from application import app
from utils.session import require_session
from tests.routes.conftest import _mock_require_session

client = TestClient(app)

_AGENT_SESSION = {
    "email": "agent@mips.com",
    "displayName": "Test Agent",
    "groups": ["b49bcd1a-af37-4ffa-8e4e-2977e17b15a4"],
    "accountId": "ACC-123",
    "accountType": "atlassian",
}


@pytest.fixture(autouse=True)
def agent_session_override():
    app.dependency_overrides[require_session] = lambda: _AGENT_SESSION
    yield
    app.dependency_overrides[require_session] = _mock_require_session


@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_update_notification_preferences_success(mock_get_repo):
    mock_repo = MagicMock()
    mock_get_repo.return_value = mock_repo

    payload = {
        "accountId": "ACC-123",
        "notificationPreferences": [
            {"l1Id": "L1-01", "allL2": True, "l2Ids": []}
        ]
    }

    response = client.put("/api/notification-preferences", json=payload)
    assert response.status_code == 200
    assert response.json()["message"] == "Notification preferences updated successfully"
    mock_repo.update_notification_preferences.assert_called_once_with(
        account_id="ACC-123",
        notification_preferences=[{"l1Id": "L1-01", "allL2": True, "l2Ids": []}],
        display_name="Test Agent",
        email="agent@mips.com",
        role="Agent",
    )


@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_update_notification_preferences_readonly_agent_allowed(mock_get_repo):
    mock_repo = MagicMock()
    mock_get_repo.return_value = mock_repo
    app.dependency_overrides[require_session] = lambda: {
        **_AGENT_SESSION,
        "accountType": "readonlyagent",
    }

    payload = {
        "accountId": "ACC-123",
        "notificationPreferences": [],
    }

    response = client.put("/api/notification-preferences", json=payload)
    assert response.status_code == 200
    mock_repo.update_notification_preferences.assert_called_once()


@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_update_notification_preferences_rejects_customer(mock_get_repo):
    mock_repo = MagicMock()
    mock_get_repo.return_value = mock_repo
    app.dependency_overrides[require_session] = lambda: {
        **_AGENT_SESSION,
        "accountType": "customer",
    }

    payload = {
        "accountId": "ACC-123",
        "notificationPreferences": [],
    }

    response = client.put("/api/notification-preferences", json=payload)
    assert response.status_code == 403
    assert "Only agents" in response.json()["detail"]
    mock_repo.update_notification_preferences.assert_not_called()


@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_update_notification_preferences_rejects_missing_account_type(mock_get_repo):
    mock_repo = MagicMock()
    mock_get_repo.return_value = mock_repo
    app.dependency_overrides[require_session] = lambda: {
        "email": "user@example.com",
        "displayName": "Unknown User",
        "accountId": "ACC-123",
    }

    payload = {
        "accountId": "ACC-123",
        "notificationPreferences": [],
    }

    response = client.put("/api/notification-preferences", json=payload)
    assert response.status_code == 403
    mock_repo.update_notification_preferences.assert_not_called()


@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_update_notification_preferences_rejects_mismatched_account_id(mock_get_repo):
    mock_repo = MagicMock()
    mock_get_repo.return_value = mock_repo

    payload = {
        "accountId": "OTHER-ACC",
        "notificationPreferences": [],
    }

    response = client.put("/api/notification-preferences", json=payload)
    assert response.status_code == 403
    assert response.json()["detail"] == "Access denied"
    mock_repo.update_notification_preferences.assert_not_called()

@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_update_notification_preferences_value_error(mock_get_repo):
    mock_repo = MagicMock()
    mock_repo.update_notification_preferences.side_effect = ValueError("Invalid account ID")
    mock_get_repo.return_value = mock_repo

    payload = {
        "accountId": "ACC-123",
        "notificationPreferences": []
    }

    response = client.put("/api/notification-preferences", json=payload)
    assert response.status_code == 400
    assert "Invalid account ID" in response.json()["detail"]

@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_update_notification_preferences_exception(mock_get_repo):
    mock_repo = MagicMock()
    mock_repo.update_notification_preferences.side_effect = Exception("DB error")
    mock_get_repo.return_value = mock_repo

    payload = {
        "accountId": "ACC-123",
        "notificationPreferences": []
    }

    response = client.put("/api/notification-preferences", json=payload)
    assert response.status_code == 500
    assert "Failed to update" in response.json()["detail"]

@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_get_notification_preferences_success(mock_get_repo):
    mock_repo = MagicMock()
    mock_repo.get_notification_preferences.return_value = [{"l1Id": "L1-01", "allL2": True}]
    mock_get_repo.return_value = mock_repo

    response = client.get("/api/notification-preferences/ACC-123")
    assert response.status_code == 200
    assert len(response.json()["notificationPreferences"]) == 1

@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_get_notification_preferences_value_error(mock_get_repo):
    mock_repo = MagicMock()
    mock_repo.get_notification_preferences.side_effect = ValueError("Account not found")
    mock_get_repo.return_value = mock_repo

    response = client.get("/api/notification-preferences/ACC-123")
    assert response.status_code == 400
    assert "Account not found" in response.json()["detail"]

@patch("routes.notification_preferences.get_notification_preferences_repo")
def test_get_notification_preferences_exception(mock_get_repo):
    mock_repo = MagicMock()
    mock_repo.get_notification_preferences.side_effect = Exception("Internal Error")
    mock_get_repo.return_value = mock_repo

    response = client.get("/api/notification-preferences/ACC-123")
    assert response.status_code == 500
    assert "Failed to fetch" in response.json()["detail"]
