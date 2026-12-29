"""
HTTP endpoint tests for the three admin.py endpoints that were previously
unauthenticated and are now protected with Depends(require_session):

  POST /api/admin/evaluation-agreement/upload
  GET  /api/admin/groups/{group_id}/name
  POST /api/admin/partner-groups/site-names

Each section covers:
  - 401 when no session cookie is present (auth enforcement)
  - Happy-path success (2xx)
  - Relevant error cases (400, 404, 500)
"""

import io
import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi.testclient import TestClient
from application import app
from utils.session import require_session
from tests.routes.conftest import _mock_require_session

client = TestClient(app)


# ---------------------------------------------------------------------------
# Helper: temporarily remove the autouse session override so 401 tests work
# ---------------------------------------------------------------------------

class _no_session:
    """Context manager that removes the require_session override."""
    def __enter__(self):
        app.dependency_overrides.pop(require_session, None)

    def __exit__(self, *_):
        app.dependency_overrides[require_session] = _mock_require_session


# ===========================================================================
# POST /api/admin/evaluation-agreement/upload
# ===========================================================================

class TestEvaluationAgreementUpload:
    @pytest.fixture(autouse=True)
    def mock_super_admin_context(self):
        with patch(
            "routes.admin.get_admin_context",
            new_callable=AsyncMock,
            return_value={"role": "super_admin"},
        ):
            yield

    def test_requires_auth(self):
        with _no_session():
            resp = client.post(
                "/api/admin/evaluation-agreement/upload",
                files={"file": ("test.docx", b"content", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            )
        assert resp.status_code == 401

    def test_rejects_non_super_admin(self):
        with patch(
            "routes.admin.get_admin_context",
            new_callable=AsyncMock,
            return_value={"role": "group_admin"},
        ):
            resp = client.post(
                "/api/admin/evaluation-agreement/upload",
                files={"file": ("agreement.docx", b"valid docx bytes", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            )
        assert resp.status_code == 403
        assert resp.json()["detail"] == "Only super admins can upload the evaluation agreement"

    def test_rejects_non_docx_file(self):
        resp = client.post(
            "/api/admin/evaluation-agreement/upload",
            files={"file": ("test.pdf", b"pdf content", "application/pdf")},
        )
        assert resp.status_code == 400
        assert ".docx" in resp.json()["detail"]

    def test_rejects_empty_file(self):
        resp = client.post(
            "/api/admin/evaluation-agreement/upload",
            files={"file": ("empty.docx", b"", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
        )
        assert resp.status_code == 400
        assert "empty" in resp.json()["detail"].lower()

    def test_success_returns_version(self):
        fake_html = "<p>Agreement content</p>"
        fake_result = MagicMock()
        fake_result.value = fake_html
        fake_result.messages = []

        mock_repo = MagicMock()

        # mammoth is imported inline inside the function, so patch the module directly
        with patch("mammoth.convert_to_html", return_value=fake_result), \
             patch("services.evaluation_agreement_repo.get_evaluation_agreement_repo", return_value=mock_repo):

            resp = client.post(
                "/api/admin/evaluation-agreement/upload",
                data={"version": "Jan 1, 2026"},
                files={"file": ("agreement.docx", b"valid docx bytes", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            )

        assert resp.status_code == 200
        data = resp.json()
        assert data["success"] is True
        assert data["version"] == "Jan 1, 2026"

    def test_mammoth_error_returns_400(self):
        # mammoth is imported inline inside the function, so patch the module directly
        with patch("mammoth.convert_to_html", side_effect=Exception("Corrupt docx")):
            resp = client.post(
                "/api/admin/evaluation-agreement/upload",
                files={"file": ("bad.docx", b"corrupt", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            )

        assert resp.status_code == 400
        assert "corrupted" in resp.json()["detail"].lower()


# ===========================================================================
# GET /api/admin/groups/{group_id}/name
# ===========================================================================

class TestGetGroupName:

    def test_requires_auth(self):
        with _no_session():
            resp = client.get("/api/admin/groups/grp-123/name")
        assert resp.status_code == 401

    def test_returns_display_name(self):
        with patch("routes.admin._get_group_display_name", new_callable=AsyncMock) as mock_fn:
            mock_fn.return_value = "Partner Group Alpha"
            resp = client.get("/api/admin/groups/grp-123/name")

        assert resp.status_code == 200
        data = resp.json()
        assert data["groupId"] == "grp-123"
        assert data["displayName"] == "Partner Group Alpha"

    def test_returns_404_when_not_found(self):
        with patch("routes.admin._get_group_display_name", new_callable=AsyncMock) as mock_fn:
            mock_fn.return_value = None
            resp = client.get("/api/admin/groups/unknown-grp/name")

        assert resp.status_code == 404


# ===========================================================================
# POST /api/admin/partner-groups/site-names
# ===========================================================================

class TestPartnerGroupsSiteNames:

    def test_requires_auth(self):
        with _no_session():
            resp = client.post(
                "/api/admin/partner-groups/site-names",
                json={"siteIds": ["site-1", "site-2"]},
            )
        assert resp.status_code == 401

    def test_returns_site_names(self):
        mock_repo = MagicMock()
        mock_repo.get_site_names_by_ids = AsyncMock(return_value={
            "site-1": "Alpha Site",
            "site-2": "Beta Site",
        })

        with patch("routes.admin.get_partner_groups_repo", return_value=mock_repo):
            resp = client.post(
                "/api/admin/partner-groups/site-names",
                json={"siteIds": ["site-1", "site-2"]},
            )

        assert resp.status_code == 200
        data = resp.json()
        assert data["siteNames"]["site-1"] == "Alpha Site"
        assert data["siteNames"]["site-2"] == "Beta Site"

    def test_empty_site_ids_returns_empty(self):
        mock_repo = MagicMock()
        mock_repo.get_site_names_by_ids = AsyncMock(return_value={})

        with patch("routes.admin.get_partner_groups_repo", return_value=mock_repo):
            resp = client.post(
                "/api/admin/partner-groups/site-names",
                json={"siteIds": []},
            )

        assert resp.status_code == 200
        assert resp.json()["siteNames"] == {}
