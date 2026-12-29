import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi.testclient import TestClient
from application import app
from routes.admin_artifactory_permission import _get_group_permission_name, _get_product_table
from utils.session import require_session

client = TestClient(app)

@pytest.fixture(autouse=True)
def override_session():
    app.dependency_overrides[require_session] = lambda: {"email": "admin@mips.com"}
    yield
    app.dependency_overrides.pop(require_session, None)

def test_get_group_permission_name():
    assert _get_group_permission_name("pyrenees-12345") == "pyrenees-12345-Access"

@pytest.mark.asyncio
@patch("routes.admin_artifactory_permission.get_fno_client")
async def test_get_product_table(mock_get_fno):
    mock_fno = MagicMock()
    mock_fno.fetch_entitlement_orders = AsyncMock(return_value={
        "activatableItem": [
            {
                "activatableItemData": {
                    "partNumber": {"primaryKeys": {"partId": "PART-1"}},
                    "product": {"primaryKeys": {"name": "Prod 1"}}
                }
            }
        ]
    })
    mock_get_fno.return_value = mock_fno

    res = await _get_product_table("12345")
    assert len(res) == 1
    assert res[0]["partId"] == "PART-1"


def test_get_artifactory_permission_of_group_success():
    group_name = "partner-logoA-pyrenees-12345"
    permission_name = f"{group_name}-Access"

    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(return_value={"groupName": group_name})

    mock_fno = MagicMock()
    mock_fno.fetch_entitlement_orders = AsyncMock(return_value={})

    mock_http = MagicMock()
    mock_http.get = AsyncMock(return_value={"data": {"name": permission_name}})

    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_view_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.get_fno_client", return_value=mock_fno), \
         patch("routes.admin_artifactory_permission.HttpClient", return_value=mock_http), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):

        response = client.post(
            "/api/admin-artifactory-permission/get-artifactory-permission-of-group",
            json={"groupId": "grp-123"}
        )
        
        assert response.status_code == 200
        assert response.json()["existingPermission"]["name"] == permission_name


def test_remove_artifactory_permission_success():
    group_name = "partner-logoA-pyrenees-12345"
    permission_name = f"{group_name}-Access"

    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(return_value={"groupName": group_name})
    mock_dynamo.log_permission_history_async = AsyncMock(return_value=None)

    mock_http = MagicMock()
    mock_http.get = AsyncMock(return_value={"data": {"name": permission_name, "includesPattern": "pattern"}})
    mock_http.delete = AsyncMock(return_value={"status_code": 200, "message": "deleted"})

    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_manage_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.HttpClient", return_value=mock_http), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):

        res = client.post(
            "/api/admin-artifactory-permission/remove-artifactory-permission-to-group",
            json={"groupId": "grp-123"}
        )
        assert res.status_code in (200, 201, 204)
        assert res.json()["success"] is True
        assert res.json()["groupId"] == "grp-123"


def test_assign_artifactory_permission_success():
    group_name = "partner-logoA-pyrenees-12345"
    permission_name = f"{group_name}-Access"

    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(return_value={"groupName": group_name})

    mock_fno = MagicMock()
    mock_fno.fetch_entitlement_orders = AsyncMock(return_value={
        "statusInfo": {"status": "SUCCESS"},
        "activatableItem": [
            {
                "activatableItemData": {
                    "partNumber": {"primaryKeys": {"partId": "PART-1"}},
                    "product": {"primaryKeys": {"name": "Prod 1", "version": "1.0"}}
                }
            }
        ]
    })

    mock_assign = AsyncMock(return_value={"payload": {"name": permission_name}, "message": "ok"})

    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_view_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.get_fno_client", return_value=mock_fno), \
         patch("routes.admin_artifactory_permission._assign_artifactory_permission_to_part_id", mock_assign), \
         patch("routes.admin_artifactory_permission._get_product_table", AsyncMock(return_value=[])), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):

        res = client.post(
            "/api/admin-artifactory-permission/assign-artifactory-permission-to-group",
            json={"groupId": "grp-123"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code in (200, 201, 204)
        assert res.json()["groupId"] == "grp-123"
        assert res.json()["message"] == "Permission assigned successfully"


# ============================================================================
# Additional coverage for routes/admin_artifactory_permission.py
# ============================================================================

from routes.admin_artifactory_permission import (
    _assign_artifactory_permission_to_part_id,
    extract_account_id_from_group_name,
)
from fastapi import HTTPException


def test_extract_account_id_from_group_name():
    with pytest.raises(HTTPException) as exc:
        extract_account_id_from_group_name("invalid-name")
    assert exc.value.status_code == 400

    account_id = extract_account_id_from_group_name("partner-logoA-pyrenees-ACC123")
    assert account_id == "ACC123"


@pytest.mark.asyncio
async def test_assign_artifactory_permission_to_part_id_missing_config():
    mock_dynamo = MagicMock()
    mock_dynamo.log_permission_history_admin_activity_async = AsyncMock()
    with patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo):
        with patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", None):
            res = await _assign_artifactory_permission_to_part_id([], "grp-1", "partner-logo-pyrenees-1", "user@mips.com")
            assert "Artifactory base URL is not configured" in res["error_details"]

        with patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
             patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", None):
            res = await _assign_artifactory_permission_to_part_id([], "grp-1", "partner-logo-pyrenees-1", "user@mips.com")
            assert "Artifactory token is not configured" in res["error_details"]


@pytest.mark.asyncio
async def test_assign_artifactory_permission_to_part_id_success_arc_and_standard_files():
    mock_http = MagicMock()
    mock_http.get = AsyncMock(return_value={"data": {"includesPattern": "old/path/**"}})
    mock_http.put = AsyncMock(return_value={"status_code": 200})

    mock_dynamo = MagicMock()
    mock_dynamo.get_component_files = AsyncMock(return_value=[
        {
            "file_metadata": {
                "folders": {
                    "f1": [
                        {"path": "ARC/tool/build/v1/file.tar"},
                        {"path": "other/tool/pkg/v2/file2.zip"},
                        {"path": "short/path"},  # len < 3, skipped
                        {"path": None},
                    ]
                }
            }
        }
    ])
    mock_dynamo.log_permission_history_async = AsyncMock()
    mock_dynamo.log_permission_history_admin_activity_async = AsyncMock()

    with patch("routes.admin_artifactory_permission.HttpClient", return_value=mock_http), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"), \
         patch("routes.admin_artifactory_permission.settings.ARTIFACTORY_STATIC_INCLUDE_PATH", "static/**"), \
         patch("routes.admin_artifactory_permission.settings.ARTIFACTORY_PERMISSION_REPO_NAME", "repo1,repo2"):

        res = await _assign_artifactory_permission_to_part_id(
            ["PART-1"], "grp-1", "partner-logo-pyrenees-ACC1", "admin@mips.com"
        )
        assert res["message"] == "Assignment completed"
        assert res["payload"] is not None


@pytest.mark.asyncio
async def test_assign_artifactory_permission_to_part_id_put_failure():
    mock_http = MagicMock()
    mock_http.get = AsyncMock(return_value=None)
    mock_http.put = AsyncMock(return_value={"status_code": 500, "error": "jfrog error"})

    mock_dynamo = MagicMock()
    mock_dynamo.get_component_files = AsyncMock(return_value=[])
    mock_dynamo.log_permission_history_admin_activity_async = AsyncMock()

    with patch("routes.admin_artifactory_permission.HttpClient", return_value=mock_http), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):

        res = await _assign_artifactory_permission_to_part_id(
            ["PART-1"], "grp-1", "partner-logo-pyrenees-ACC1", "admin@mips.com"
        )
        assert res["message"] == "Failed to apply permission"


def test_assign_artifactory_permission_to_group_validation_errors():
    # 1. Non-admin role -> 403
    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "guest"}):
        res = client.post("/api/admin-artifactory-permission/assign-artifactory-permission-to-group", json={"groupId": "grp-1"})
        assert res.status_code == 403

    # 2. Empty groupId -> 400
    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}):
        res = client.post("/api/admin-artifactory-permission/assign-artifactory-permission-to-group", json={"groupId": ""})
        assert res.status_code == 400

    # 3. Cannot view group -> 403
    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_view_group", return_value=False):
        res = client.post("/api/admin-artifactory-permission/assign-artifactory-permission-to-group", json={"groupId": "grp-1"})
        assert res.status_code == 403

    # 4. Group not found -> 404
    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(return_value=None)
    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_view_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo):
        res = client.post("/api/admin-artifactory-permission/assign-artifactory-permission-to-group", json={"groupId": "grp-1"}, cookies={"user_session": "val"})
        assert res.status_code == 404


def test_assign_artifactory_permission_read_only_admin_flow():
    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(return_value={"groupName": "partner-logoA-pyrenees-12345"})

    mock_http = MagicMock()
    mock_http.get = AsyncMock(return_value={"status_code": 404})

    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "read_only_admin"}), \
         patch("routes.admin_artifactory_permission.can_view_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.HttpClient", return_value=mock_http), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):

        res = client.post(
            "/api/admin-artifactory-permission/assign-artifactory-permission-to-group",
            json={"groupId": "grp-123"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 403
        assert "Read-only admins can only update existing permissions" in res.json()["detail"]


def test_get_artifactory_permission_of_group_errors():
    # 1. Missing JFROG_BASE_URL -> 400
    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", None):
        res = client.post("/api/admin-artifactory-permission/get-artifactory-permission-of-group", json={"groupId": "grp-1"})
        assert res.status_code == 400

    # 2. Non-admin role -> 403
    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "guest"}):
        res = client.post("/api/admin-artifactory-permission/get-artifactory-permission-of-group", json={"groupId": "grp-1"})
        assert res.status_code == 403

    # 3. Group not found -> 404
    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(return_value=None)
    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_view_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo):
        res = client.post("/api/admin-artifactory-permission/get-artifactory-permission-of-group", json={"groupId": "grp-1"})
        assert res.status_code == 404


def test_remove_artifactory_permission_no_existing():
    group_name = "partner-logoA-pyrenees-12345"
    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(return_value={"groupName": group_name})

    mock_http = MagicMock()
    mock_http.get = AsyncMock(return_value={"data": None})

    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_manage_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.HttpClient", return_value=mock_http), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):

        res = client.post(
            "/api/admin-artifactory-permission/remove-artifactory-permission-to-group",
            json={"groupId": "grp-123"}
        )
        assert res.status_code == 200
        assert res.json()["success"] is False
        assert "No permission granted" in res.json()["message"]


@pytest.mark.asyncio
async def test_get_product_table_requires_fno_client():
    with patch("routes.admin_artifactory_permission.get_fno_client", return_value=None):
        with pytest.raises(HTTPException) as exc:
            await _get_product_table("ACC-1")
    assert exc.value.status_code == 500


def test_get_artifactory_permission_of_group_without_permission():
    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(
        return_value={"groupName": "partner-logo-pyrenees-ACC-1"}
    )
    mock_http = MagicMock()
    mock_http.get = AsyncMock(return_value={"data": None})

    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_view_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.get_fno_client", return_value=MagicMock()), \
         patch("routes.admin_artifactory_permission._get_product_table", new_callable=AsyncMock, return_value=[]), \
         patch("routes.admin_artifactory_permission.HttpClient", return_value=mock_http), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):
        response = client.post(
            "/api/admin-artifactory-permission/get-artifactory-permission-of-group",
            json={"groupId": "grp-1"},
        )

    assert response.status_code in (200, 201, 204)
    assert response.json()["existingPermission"] is None
    assert response.json()["message"] == "No permission granted for this group"


def test_assign_artifactory_permission_requires_fno_client():
    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(
        return_value={"groupName": "partner-logo-pyrenees-ACC-1"}
    )

    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_view_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.get_fno_client", return_value=None):
        response = client.post(
            "/api/admin-artifactory-permission/assign-artifactory-permission-to-group",
            json={"groupId": "grp-1"},
        )

    assert response.status_code == 500
    assert response.json()["detail"] == "FNO client not configured"


def test_remove_artifactory_permission_reports_delete_failure():
    mock_dynamo = MagicMock()
    mock_dynamo.get_group_by_id_async = AsyncMock(
        return_value={"groupName": "partner-logo-pyrenees-ACC-1"}
    )
    mock_http = MagicMock()
    mock_http.get = AsyncMock(return_value={"data": {"name": "permission"}})
    mock_http.delete = AsyncMock(return_value={"status_code": 500})

    with patch("routes.admin_artifactory_permission.rate_limit", return_value=True), \
         patch("routes.admin_artifactory_permission.get_admin_context", new_callable=AsyncMock, return_value={"role": "super_admin"}), \
         patch("routes.admin_artifactory_permission.can_manage_group", return_value=True), \
         patch("routes.admin_artifactory_permission.DynamoDbService", return_value=mock_dynamo), \
         patch("routes.admin_artifactory_permission.HttpClient", return_value=mock_http), \
         patch("routes.admin_artifactory_permission.settings.JFROG_BASE_URL", "http://jfrog"), \
         patch("routes.admin_artifactory_permission.settings.JFROG_TOKEN", "token"):
        response = client.post(
            "/api/admin-artifactory-permission/remove-artifactory-permission-to-group",
            json={"groupId": "grp-1"},
        )

    assert response.status_code == 200
    assert response.json()["success"] is False
    assert "Can't remove permission" in response.json()["message"]
