"""
Verifies that all endpoints protected with Depends(require_session) return
HTTP 401 when no session cookie is present.

These tests intentionally remove the autouse session override from conftest
so the real require_session dependency runs and rejects the unauthenticated call.
"""

import pytest
from fastapi.testclient import TestClient
from application import app
from utils.session import require_session
from tests.routes.conftest import _mock_require_session

client = TestClient(app)


class _no_session:
    """Context manager that removes the require_session override for one test."""
    def __enter__(self):
        app.dependency_overrides.pop(require_session, None)

    def __exit__(self, *_):
        app.dependency_overrides[require_session] = _mock_require_session


# ---------------------------------------------------------------------------
# routes/csv_export.py
# ---------------------------------------------------------------------------

def test_csv_export_post_requires_auth():
    with _no_session():
        resp = client.post("/api/csv-export", json={"userEmail": "x@example.com"})
    assert resp.status_code == 401


def test_csv_export_status_requires_auth():
    with _no_session():
        resp = client.get("/api/csv-export/status/some-job-id")
    assert resp.status_code == 401


def test_csv_export_user_jobs_requires_auth():
    with _no_session():
        resp = client.get("/api/csv-export/user/x@example.com")
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# routes/articles_index.py
# ---------------------------------------------------------------------------

def test_articles_index_requires_auth():
    with _no_session():
        resp = client.get("/api/articles/index")
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# routes/notification_preferences.py
# ---------------------------------------------------------------------------

def test_update_notification_preferences_requires_auth():
    with _no_session():
        resp = client.put(
            "/api/notification-preferences",
            json={"accountId": "acc-1", "notificationPreferences": []},
        )
    assert resp.status_code == 401


def test_get_notification_preferences_requires_auth():
    with _no_session():
        resp = client.get("/api/notification-preferences/acc-1")
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# routes/admin.py (3 newly protected endpoints)
# ---------------------------------------------------------------------------

def test_evaluation_agreement_upload_requires_auth():
    with _no_session():
        resp = client.post(
            "/api/admin/evaluation-agreement/upload",
            files={"file": ("test.docx", b"content", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
        )
    assert resp.status_code == 401


def test_get_group_name_requires_auth():
    with _no_session():
        resp = client.get("/api/admin/groups/grp-123/name")
    assert resp.status_code == 401


def test_partner_groups_site_names_requires_auth():
    with _no_session():
        resp = client.post(
            "/api/admin/partner-groups/site-names",
            json={"siteIds": ["site-1"]},
        )
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# routes/admin_artifactory_permission.py (2 newly protected endpoints)
# ---------------------------------------------------------------------------

def test_assign_artifactory_permission_requires_auth():
    with _no_session():
        resp = client.post(
            "/api/admin-artifactory-permission/assign-artifactory-permission-to-group",
            json={"groupId": "grp-123"},
        )
    assert resp.status_code == 401


def test_remove_artifactory_permission_requires_auth():
    with _no_session():
        resp = client.post(
            "/api/admin-artifactory-permission/remove-artifactory-permission-to-group",
            json={"groupId": "grp-123"},
        )
    assert resp.status_code == 401
