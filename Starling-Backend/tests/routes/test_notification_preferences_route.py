import pytest
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from application import app

client = TestClient(app)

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
    mock_repo.update_notification_preferences.assert_called_once()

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
