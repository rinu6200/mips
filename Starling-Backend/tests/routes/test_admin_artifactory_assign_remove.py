"""
HTTP endpoint tests for the two admin_artifactory_permission.py endpoints
now protected with Depends(require_session):

  POST /api/admin-artifactory-permission/assign-artifactory-permission-to-group
  POST /api/admin-artifactory-permission/remove-artifactory-permission-to-group

Each section covers:
  - 401 when no session cookie is present (auth enforcement)
  - 429 rate-limit rejection
  - 400 missing groupId
  - 404 group not found
  - 403 insufficient admin role
  - 200 success path
"""

import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi.testclient import TestClient
from application import app
from utils.session import require_session
from tests.routes.conftest import _mock_require_session

client = TestClient(app)

ASSIGN_URL = "/api/admin-artifactory-permission/assign-artifactory-permission-to-group"
REMOVE_URL = "/api/admin-artifactory-permission/remove-artifactory-permission-to-group"

_VALID_BODY = {"groupId": "grp-123", "idToken": "tok"}
_GROUP_NAME = "partner-logo-pyrenees-12345"
_PERMISSION_NAME = f"{_GROUP_NAME}-Access"


# ---------------------------------------------------------------------------
# Helper: temporarily remove the autouse session override
# ---------------------------------------------------------------------------

class _no_session:
    def __enter__(self):
        app.dependency_overrides.pop(require_session, None)

    def __exit__(self, *_):
        app.dependency_overrides[require_session] = _mock_require_session


# ===========================================================================
# POST assign-artifactory-permission-to-group
# ===========================================================================

class TestAssignArtifactoryPermission:

    def test_requires_auth(self):
        with _no_session():
            resp = client.post(ASSIGN_URL, json=_VALID_BODY)
        assert resp.status_code == 401

    def test_rate_limit_returns_429(self):
        with patch("routes.admin_artifactory_permission.rate_limit", return_value=False):
            resp = client.post(ASSIGN_URL, json=_VALID_BODY)
        assert resp.status_code == 429

    def test_missing_group_id_returns_400(self):
        with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
             patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock) as mock_admin:
            mock_admin.return_value = {"role": "super_admin", "managed_groups": []}
            resp = client.post(ASSIGN_URL, json={"groupId": "", "idToken": "tok"})
        assert resp.status_code == 400
        assert "groupId" in resp.json()["detail"]

    def test_non_admin_role_returns_403(self):
        with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
             patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock) as mock_admin:
            mock_admin.return_value = {"role": "user", "managed_groups": []}
            resp = client.post(ASSIGN_URL, json=_VALID_BODY)
        assert resp.status_code == 403

    def test_group_not_found_returns_404(self):
        mock_dynamo = MagicMock()
        mock_dynamo.get_group_by_id_async = AsyncMock(return_value=None)

        with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
             patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock) as mock_admin, \
             patch("routes.admin_artifactory_permission.can_view_group", return_value=True), \
             patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo):
            mock_admin.return_value = {"role": "super_admin", "managed_groups": ["grp-123"]}
            resp = client.post(ASSIGN_URL, json=_VALID_BODY)

        assert resp.status_code == 404

    def test_success_returns_200(self):
        mock_dynamo = MagicMock()
        mock_dynamo.get_group_by_id_async = AsyncMock(return_value={"groupName": _GROUP_NAME})
        mock_dynamo.store_artifactory_permission_async = AsyncMock(return_value=True)

        mock_fno = MagicMock()
        mock_fno.fetch_entitlement_orders = AsyncMock(return_value={
            "statusInfo": {"status": "SUCCESS"},
            "activatableItem": [
                {
                    "activatableItemData": {
                        "partNumber": {"primaryKeys": {"partId": "PART-1"}},
                        "product": {"primaryKeys": {"name": "Product One", "version": "Standard"}},
                    }
                }
            ],
        })

        mock_assign_response = {"payload": {"name": _PERMISSION_NAME}}

        with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
             patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock) as mock_admin, \
             patch("routes.admin_artifactory_permission.can_view_group", return_value=True), \
             patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
             patch("routes.admin_artifactory_permission.get_fno_client", return_value=mock_fno), \
             patch("routes.admin_artifactory_permission._assign_artifactory_permission_to_part_id",
                   new_callable=AsyncMock, return_value=mock_assign_response), \
             patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
             patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):
            mock_admin.return_value = {"role": "super_admin", "managed_groups": ["grp-123"]}
            resp = client.post(ASSIGN_URL, json=_VALID_BODY)

        assert resp.status_code == 200
        assert resp.json()["message"] == "Permission assigned successfully"


# ===========================================================================
# POST remove-artifactory-permission-to-group
# ===========================================================================

class TestRemoveArtifactoryPermission:

    def test_requires_auth(self):
        with _no_session():
            resp = client.post(REMOVE_URL, json=_VALID_BODY)
        assert resp.status_code == 401

    def test_rate_limit_returns_429(self):
        with patch("routes.admin_artifactory_permission.rate_limit", return_value=False):
            resp = client.post(REMOVE_URL, json=_VALID_BODY)
        assert resp.status_code == 429

    def test_non_super_admin_returns_403(self):
        with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
             patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock) as mock_admin, \
             patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
             patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):
            mock_admin.return_value = {"role": "read_only_admin", "managed_groups": []}
            resp = client.post(REMOVE_URL, json=_VALID_BODY)
        assert resp.status_code == 403

    def test_missing_group_id_returns_400(self):
        with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
             patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock) as mock_admin, \
             patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
             patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):
            mock_admin.return_value = {"role": "super_admin", "managed_groups": []}
            resp = client.post(REMOVE_URL, json={"groupId": "", "idToken": "tok"})
        assert resp.status_code == 400

    def test_group_not_found_returns_404(self):
        mock_dynamo = MagicMock()
        mock_dynamo.get_group_by_id_async = AsyncMock(return_value=None)

        with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
             patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock) as mock_admin, \
             patch("routes.admin_artifactory_permission.can_manage_group", return_value=True), \
             patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
             patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
             patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):
            mock_admin.return_value = {"role": "super_admin", "managed_groups": ["grp-123"]}
            resp = client.post(REMOVE_URL, json=_VALID_BODY)

        assert resp.status_code == 404
