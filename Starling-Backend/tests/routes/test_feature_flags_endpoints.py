"""
Unit tests for routes/feature_flags.py
"""
from unittest.mock import patch
from fastapi.testclient import TestClient
from application import app
from routes.feature_flags import _ADMIN_GROUP_ID

client = TestClient(app, raise_server_exceptions=False)


def test_get_all_flags_unauthenticated():
    resp = client.get("/api/feature-flags")
    assert resp.status_code == 401


def test_get_all_flags_user_not_found():
    with patch("routes.feature_flags.get_user_session_data", return_value={"email": "unknown@mips.com"}), \
         patch("routes.feature_flags.app_user_repo") as mock_repo:
        mock_repo.get_by_email.return_value = None

        resp = client.get("/api/feature-flags", cookies={"user_session": "valid_token"})
        assert resp.status_code == 403


def test_get_all_flags_success():
    with patch("routes.feature_flags.get_user_session_data", return_value={"email": "user@mips.com", "groups": []}), \
         patch("routes.feature_flags.app_user_repo") as mock_repo, \
         patch("routes.feature_flags.service") as mock_svc:
        mock_repo.get_by_email.return_value = {"email": "user@mips.com", "role": "customer"}
        mock_svc.get_all_flags.return_value = [{"feature": "f1", "env": "dev", "status": 1}]

        resp = client.get("/api/feature-flags", cookies={"user_session": "valid_token"})
        assert resp.status_code == 200
        assert len(resp.json()) == 1


def test_get_single_flag_success_for_non_admin():
    with patch("routes.feature_flags.get_user_session_data", return_value={"email": "user@mips.com", "groups": []}), \
         patch("routes.feature_flags.app_user_repo") as mock_repo, \
         patch("routes.feature_flags.service") as mock_svc:
        mock_repo.get_by_email.return_value = {"email": "user@mips.com"}
        mock_svc.get_flag.return_value = {"feature": "f1", "env": "dev", "status": 1}

        resp = client.get("/api/feature-flags/f1/dev", cookies={"user_session": "valid_token"})
        assert resp.status_code == 200
        assert resp.json()["feature"] == "f1"


def test_create_flag_forbidden_for_non_admin():
    with patch("routes.feature_flags.get_user_session_data", return_value={"email": "user@mips.com", "groups": []}), \
         patch("routes.feature_flags.app_user_repo") as mock_repo, \
         patch("routes.feature_flags.service") as mock_svc:
        mock_repo.get_by_email.return_value = {"email": "user@mips.com"}

        resp = client.post(
            "/api/feature-flags",
            json={"feature": "f2", "env": "prod", "status": 1},
            cookies={"user_session": "valid_token"}
        )
        assert resp.status_code == 403
        mock_svc.create_flag.assert_not_called()


def test_create_flag_forbidden_while_impersonating():
    with patch(
        "routes.feature_flags.get_user_session_data",
        return_value={"email": "admin@mips.com", "groups": [_ADMIN_GROUP_ID], "isImpersonating": True},
    ), patch("routes.feature_flags.app_user_repo") as mock_repo, \
       patch("routes.feature_flags.service") as mock_svc:
        mock_repo.get_by_email.return_value = {"email": "admin@mips.com"}

        resp = client.post(
            "/api/feature-flags",
            json={"feature": "f2", "env": "prod", "status": 1},
            cookies={"user_session": "valid_token"}
        )
        assert resp.status_code == 403
        mock_svc.create_flag.assert_not_called()


def test_create_flag_success_for_admin():
    with patch(
        "routes.feature_flags.get_user_session_data",
        return_value={"email": "admin@mips.com", "groups": [_ADMIN_GROUP_ID]},
    ), patch("routes.feature_flags.app_user_repo") as mock_repo, \
       patch("routes.feature_flags.service") as mock_svc:
        mock_repo.get_by_email.return_value = {"email": "admin@mips.com"}
        mock_svc.create_flag.return_value = {"feature": "f2", "env": "prod", "status": 1}

        resp = client.post(
            "/api/feature-flags",
            json={"feature": "f2", "env": "prod", "status": 1},
            cookies={"user_session": "valid_token"}
        )
        assert resp.status_code == 200


def test_update_flag_forbidden_for_non_admin():
    with patch("routes.feature_flags.get_user_session_data", return_value={"email": "user@mips.com", "groups": []}), \
         patch("routes.feature_flags.app_user_repo") as mock_repo, \
         patch("routes.feature_flags.service") as mock_svc:
        mock_repo.get_by_email.return_value = {"email": "user@mips.com"}

        resp = client.put(
            "/api/feature-flags",
            json={"feature": "f2", "env": "prod", "status": 0},
            cookies={"user_session": "valid_token"}
        )
        assert resp.status_code == 403
        mock_svc.update_flag.assert_not_called()


def test_update_flag_success_for_admin():
    with patch(
        "routes.feature_flags.get_user_session_data",
        return_value={"email": "admin@mips.com", "groups": [_ADMIN_GROUP_ID]},
    ), patch("routes.feature_flags.app_user_repo") as mock_repo, \
       patch("routes.feature_flags.service") as mock_svc:
        mock_repo.get_by_email.return_value = {"email": "admin@mips.com"}
        mock_svc.update_flag.return_value = {"feature": "f2", "env": "prod", "status": 0}

        resp = client.put(
            "/api/feature-flags",
            json={"feature": "f2", "env": "prod", "status": 0},
            cookies={"user_session": "valid_token"}
        )
        assert resp.status_code == 200
