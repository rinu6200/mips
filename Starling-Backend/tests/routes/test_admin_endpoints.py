"""
Unit tests for API endpoints in routes/admin.py
"""

import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from fastapi.testclient import TestClient
from application import app
import routes.admin as admin_module

client = TestClient(app)

SUPER_ADMIN_CTX = {
    "mail": "superadmin@mips.com",
    "displayName": "Super Admin",
    "role": "super_admin",
    "isSuperAdmin": True,
    "isReadOnlyAdmin": False,
    "managedGroupIds": [],
}

GROUP_ADMIN_CTX = {
    "mail": "groupadmin@mips.com",
    "displayName": "Group Admin",
    "role": "group_admin",
    "isSuperAdmin": False,
    "isReadOnlyAdmin": False,
    "managedGroupIds": ["grp-123"],
}


@pytest.fixture(autouse=True)
def bypass_rate_limit():
    with patch("routes.admin.rate_limit", return_value=True):
        yield


def test_post_admin_context_super_admin():
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx:
        mock_ctx.return_value = SUPER_ADMIN_CTX
        response = client.post("/api/admin/context", json={"idToken": "fake_token"})
        assert response.status_code == 200
        data = response.json()
        assert data["role"] == "super_admin"
        assert data["isSuperAdmin"] is True
        assert data["mail"] == "superadmin@mips.com"


def test_post_admin_context_group_admin():
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx:
        mock_ctx.return_value = GROUP_ADMIN_CTX
        response = client.post("/api/admin/context", json={"idToken": "fake_token"})
        assert response.status_code == 200
        data = response.json()
        assert data["role"] == "group_admin"
        assert data["managedGroupIds"] == ["grp-123"]


def test_post_admin_context_rate_limited():
    with patch("routes.admin.rate_limit", return_value=False):
        response = client.post("/api/admin/context", json={})
        assert response.status_code == 429


def test_get_group_admin_assignments_super_admin():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch.object(
            admin_module.get_admin_assignments_repo(), "get_all_assignments_dict"
        ) as mock_assign,
        patch.object(
            admin_module.get_partner_groups_repo(), "get_all_group_allowed_domains"
        ) as mock_domains,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_assign.return_value = {"grp-1": [{"email": "a@mips.com"}]}
        mock_domains.return_value = {"grp-1": ["mips.com"]}

        response = client.post("/api/admin/group-admin-assignments", json={})
        assert response.status_code == 200
        data = response.json()
        assert "grp-1" in data["assignments"]
        assert "grp-1" in data["groupAllowedDomains"]


def test_get_group_admin_assignments_group_admin():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch.object(
            admin_module.get_admin_assignments_repo(), "get_all_assignments_dict"
        ) as mock_assign,
        patch.object(
            admin_module.get_partner_groups_repo(), "get_all_group_allowed_domains"
        ) as mock_domains,
    ):
        mock_ctx.return_value = GROUP_ADMIN_CTX
        mock_assign.return_value = {
            "grp-123": [{"email": "groupadmin@mips.com"}],
            "grp-other": [{"email": "other@mips.com"}],
        }
        mock_domains.return_value = {
            "grp-123": ["mips.com"],
            "grp-other": ["other.org"],
        }

        response = client.post("/api/admin/group-admin-assignments", json={})
        assert response.status_code == 200
        data = response.json()
        assert "grp-123" in data["assignments"]
        assert "grp-other" not in data["assignments"]


def test_set_group_admin_assignments_super_admin():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch.object(
            admin_module.get_admin_assignments_repo(), "set_group_admins"
        ) as mock_set,
        patch.object(
            admin_module.get_partner_groups_repo(), "set_group_allowed_domains"
        ) as mock_set_domains,
        patch.object(
            admin_module.get_admin_assignments_repo(),
            "get_admins_for_group",
            return_value=["a@mips.com"],
        ),
        patch.object(
            admin_module.get_partner_groups_repo(),
            "get_group_allowed_domains",
            return_value=["mips.com"],
        ),
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX

        response = client.post(
            "/api/admin/group-admin-assignments/set",
            json={
                "groupId": "grp-123",
                "adminEmails": ["a@mips.com"],
                "groupAllowedDomains": ["mips.com"],
            },
        )
        assert response.status_code == 200
        mock_set.assert_called_once()
        mock_set_domains.assert_called_once()


def test_set_group_admin_assignments_forbidden_for_group_admin():
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx:
        mock_ctx.return_value = GROUP_ADMIN_CTX

        response = client.post(
            "/api/admin/group-admin-assignments/set",
            json={"groupId": "grp-123", "adminEmails": ["a@mips.com"]},
        )
        assert response.status_code == 403


def test_activity_logs_super_admin():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch.object(
            admin_module.get_admin_activity_logs_repo(), "list_logs"
        ) as mock_list_logs,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_list_logs.return_value = ([{"logId": "l1", "action": "add_user"}], None)

        response = client.post(
            "/api/admin/activity-logs", json={"groupId": "grp-1", "limit": 10}
        )
        assert response.status_code == 200
        data = response.json()
        assert len(data["logs"]) == 1
        assert data["logs"][0]["logId"] == "l1"


def test_users_search():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.external_graph_client") as mock_graph,
        patch(
            "routes.admin._get_effective_allowed_domains_for_actor",
            return_value=["mips.com"],
        ),
        patch("httpx.AsyncClient.get") as mock_http_get,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_graph.get_app_token = AsyncMock(return_value="fake_token")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "value": [{"id": "u1", "displayName": "User One", "mail": "u1@mips.com"}]
        }
        mock_http_get.return_value = mock_resp

        response = client.post(
            "/api/admin/users-search", json={"query": "u1", "groupId": "grp-123"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "users" in data
        assert len(data["users"]) == 1
        assert data["users"][0]["mail"] == "u1@mips.com"


def test_group_member_counts():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.external_graph_client") as mock_graph,
        patch("httpx.AsyncClient.get") as mock_http_get,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_graph.get_app_token = AsyncMock(return_value="fake_token")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.text = "5"
        mock_http_get.return_value = mock_resp

        response = client.post(
            "/api/admin/group-member-counts", json={"groupIds": ["g1", "g2"]}
        )
        assert response.status_code == 200
        data = response.json()
        assert data["counts"] == {"g1": 5, "g2": 5}


def test_groups_endpoint():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch(
            "routes.admin._ensure_special_group_in_admin_panel_list",
            new_callable=AsyncMock,
        ),
        patch.object(
            admin_module.get_partner_groups_repo(), "list_groups_page"
        ) as mock_list,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_list.return_value = (
            [{"groupId": "g1", "displayName": "partner-1-mips-2"}],
            None,
        )

        response = client.post("/api/admin/groups", json={})
        assert response.status_code == 200
        data = response.json()
        assert "groups" in data
        assert len(data["groups"]) == 1


def test_group_members_endpoint():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.external_graph_client") as mock_graph,
        patch("httpx.AsyncClient.get") as mock_http_get,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_graph.get_app_token = AsyncMock(return_value="fake_token")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "value": [{"id": "u1", "mail": "u1@mips.com", "displayName": "User 1"}]
        }
        mock_http_get.return_value = mock_resp

        response = client.post("/api/admin/group-members", json={"groupId": "grp-123"})
        assert response.status_code == 200
        data = response.json()
        assert len(data["members"]) == 1
        assert data["members"][0]["mail"] == "u1@mips.com"


def test_group_members_endpoint_includes_registration_status(monkeypatch):
    from config.settings import settings

    monkeypatch.setattr(settings, "EXTERNAL_EXTENSION_APP_ID", "2519001f-bbb4-4b15-9672-80ef7c8af27c")
    status_attr = "extension_2519001fbbb44b15967280ef7c8af27c_RegistrationStatus"
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.external_graph_client") as mock_graph,
        patch("httpx.AsyncClient.get") as mock_http_get,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_graph.get_app_token = AsyncMock(return_value="fake_token")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "value": [
                {"id": "u1", "mail": "u1@mips.com", "displayName": "User 1", status_attr: "pending"},
                {"id": "u2", "mail": "u2@mips.com", "displayName": "User 2"},
            ]
        }
        mock_http_get.return_value = mock_resp

        response = client.post("/api/admin/group-members", json={"groupId": "grp-123"})

        assert status_attr in mock_http_get.call_args.kwargs["params"]["$select"]
        statuses = {m["id"]: m["registrationStatus"] for m in response.json()["members"]}
        assert statuses == {"u1": "pending", "u2": None}


def test_delete_group_forbidden_for_group_admin():
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx:
        mock_ctx.return_value = GROUP_ADMIN_CTX

        response = client.post("/api/admin/delete-group", json={"groupId": "grp-123"})
        assert response.status_code == 403


def test_delete_group_success_and_entra_failure():
    assignments = MagicMock()
    assignments.delete_group_assignments.return_value = 3
    requests = MagicMock()
    requests.delete_requests_for_group.return_value = 4
    partner_groups = MagicMock()
    partner_groups.delete_group.side_effect = RuntimeError("local sync unavailable")

    graph_response = MagicMock(status_code=204, text="")
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.external_graph_client") as graph, \
         patch("routes.admin.get_admin_assignments_repo", return_value=assignments), \
         patch("routes.admin.get_group_membership_requests_repo", return_value=requests), \
         patch("routes.admin.get_partner_groups_repo", return_value=partner_groups), \
         patch("httpx.AsyncClient.delete", new_callable=AsyncMock, return_value=graph_response):
        graph.get_app_token = AsyncMock(return_value="graph-token")
        graph.base_url = "https://graph.example/v1.0"
        response = client.post("/api/admin/delete-group", json={"groupId": "grp-123"})

    assert response.status_code == 200
    assert response.json() == {
        "message": "Group deleted successfully",
        "groupId": "grp-123",
        "deletedAssignments": 3,
        "deletedRequests": 4,
    }
    assignments.delete_group_assignments.assert_called_once_with("grp-123")
    requests.delete_requests_for_group.assert_called_once_with("grp-123")
    partner_groups.delete_group.assert_called_once_with("grp-123")

    failed_response = MagicMock(status_code=503, text="Graph unavailable")
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.external_graph_client") as graph, \
         patch("httpx.AsyncClient.delete", new_callable=AsyncMock, return_value=failed_response):
        graph.get_app_token = AsyncMock(return_value="graph-token")
        graph.base_url = "https://graph.example/v1.0"
        failed = client.post("/api/admin/delete-group", json={"groupId": "grp-123"})
    assert failed.status_code == 503
    assert failed.json()["detail"] == "Failed to delete group from Entra ID"


@pytest.mark.asyncio
async def test_assign_group_to_enterprise_app_resolves_required_role():
    existing = MagicMock(status_code=200, text="")
    existing.json.return_value = {"value": [{"resourceId": "another-app"}]}
    service_principal = MagicMock(status_code=200, text="")
    service_principal.json.return_value = {
        "appRoles": [
            {"id": "disabled-role", "isEnabled": False, "allowedMemberTypes": ["User"]},
            {"id": "group-role", "isEnabled": True, "allowedMemberTypes": ["User"]},
        ],
    }
    rejected = MagicMock(status_code=400, text="A role is required")
    assigned = MagicMock(status_code=201, text="")
    posted_payloads = []
    responses = iter([rejected, assigned])

    async def record_post(*args, **kwargs):
        posted_payloads.append(kwargs["json"].copy())
        return next(responses)

    with patch("routes.admin.external_graph_client") as graph, \
         patch("httpx.AsyncClient.get", new_callable=AsyncMock, side_effect=[existing, service_principal]), \
         patch("httpx.AsyncClient.post", new_callable=AsyncMock, side_effect=record_post):
        graph.get_app_token = AsyncMock(return_value="graph-token")
        graph.base_url = "https://graph.example/v1.0"
        result = await admin_module._assign_group_to_enterprise_app(
            "grp-123", "sp-123", "Support Portal"
        )

    assert result == {
        "application": "Support Portal",
        "servicePrincipalId": "sp-123",
        "status": "assigned",
    }
    assert len(posted_payloads) == 2
    assert posted_payloads[0]["appRoleId"] == "00000000-0000-0000-0000-000000000000"
    assert posted_payloads[1]["appRoleId"] == "group-role"


def test_get_group_name_by_id():
    with patch(
        "routes.admin._get_group_display_name", new_callable=AsyncMock
    ) as mock_name:
        mock_name.return_value = "Group Name 123"
        response = client.get("/api/admin/groups/grp-123/name")
        assert response.status_code == 200
        assert response.json()["displayName"] == "Group Name 123"


def test_partner_groups_site_names():
    with patch.object(
        admin_module.get_partner_groups_repo(),
        "get_site_names_by_ids",
        new_callable=AsyncMock,
    ) as mock_get:
        mock_get.return_value = {"site-1": "San Jose Site"}
        response = client.post(
            "/api/admin/partner-groups/site-names", json={"siteIds": ["site-1"]}
        )
        assert response.status_code == 200
        assert response.json()["siteNames"] == {"site-1": "San Jose Site"}


def test_create_group_super_admin():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin._get_group_allowed_domains", return_value=["mips.com"]),
        patch("routes.admin.external_graph_client") as mock_graph,
        patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_http_post,
        patch.object(
            admin_module.get_partner_groups_repo(), "upsert_group"
        ) as mock_upsert,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_graph.get_app_token = AsyncMock(return_value="tok")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp = MagicMock()
        mock_resp.status_code = 201
        mock_resp.json.return_value = {
            "id": "new-grp-id",
            "displayName": "partner-logo-mips-site",
        }
        mock_http_post.return_value = mock_resp

        payload = {
            "groupType": "mips",
            "logoId": "logo",
            "siteId": "site",
            "logoName": "Logo Corp",
            "siteName": "Site San Jose",
            "allowedDomains": ["mips.com"],
        }
        response = client.post("/api/admin/create-group", json=payload)
        assert response.status_code == 200
        data = response.json()
        assert data["group"]["id"] == "new-grp-id"


def test_create_group_validation_graph_failure_and_sync_warning():
    payload = {
        "groupType": "mips",
        "logoId": "logo",
        "siteId": "site",
        "logoName": "Logo Corp",
        "siteName": "Site San Jose",
        "allowedDomains": ["mips.com"],
    }

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=GROUP_ADMIN_CTX):
        forbidden = client.post("/api/admin/create-group", json=payload)
    assert forbidden.status_code == 403

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.get_partner_groups_repo") as repo_getter:
        repo_getter.return_value.get_group_by_site_id.return_value = None
        invalid = client.post(
            "/api/admin/create-group",
            json={**payload, "displayName": "not-the-generated-name"},
        )
    assert invalid.status_code == 400

    repo = MagicMock()
    repo.get_group_by_site_id.return_value = None
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin._get_group_allowed_domains", return_value=["mips.com"]), \
         patch("routes.admin.get_partner_groups_repo", return_value=repo), \
         patch("routes.admin.external_graph_client") as graph, \
         patch("httpx.AsyncClient.post", new_callable=AsyncMock) as http_post:
        graph.get_app_token = AsyncMock(return_value="token")
        graph.base_url = "https://graph.microsoft.com/v1.0"
        failed_response = MagicMock(status_code=409, text="group exists")
        http_post.return_value = failed_response
        graph_failure = client.post("/api/admin/create-group", json=payload)
    assert graph_failure.status_code == 409
    assert repo.upsert_group.called is False

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin._get_group_allowed_domains", return_value=["mips.com"]), \
         patch("routes.admin.get_partner_groups_repo", return_value=repo), \
         patch("routes.admin.external_graph_client") as graph, \
         patch("httpx.AsyncClient.post", new_callable=AsyncMock) as http_post:
        graph.get_app_token = AsyncMock(return_value="token")
        graph.base_url = "https://graph.microsoft.com/v1.0"
        success_response = MagicMock(status_code=201)
        success_response.json.return_value = {"id": "created-id"}
        http_post.return_value = success_response
        repo.upsert_group.side_effect = RuntimeError("DynamoDB unavailable")
        created = client.post("/api/admin/create-group", json=payload)
    assert created.status_code == 200
    assert len(created.json()["warnings"]) == 1


def test_assign_group_to_applications_validation_and_result_counts():
    endpoint = "/api/admin/assign-group-to-applications"
    payload = {"groupId": "grp-123", "target": "artifactory_internal"}

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=GROUP_ADMIN_CTX):
        forbidden = client.post(endpoint, json=payload)
    assert forbidden.status_code == 403

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX):
        missing_group = client.post(endpoint, json={**payload, "groupId": " "})
    assert missing_group.status_code == 400

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin._enterprise_app_targets", return_value={
             "artifactory_internal": [{"label": "Artifactory", "servicePrincipalId": ""}],
         }):
        missing_configuration = client.post(endpoint, json=payload)
    assert missing_configuration.status_code == 500

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.can_manage_group", return_value=False), \
         patch("routes.admin._enterprise_app_targets", return_value={
             "artifactory_internal": [{"label": "Artifactory", "servicePrincipalId": "sp-1"}],
         }):
        denied_group = client.post(endpoint, json=payload)
    assert denied_group.status_code == 403

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.can_manage_group", return_value=True), \
         patch("routes.admin._enterprise_app_targets", return_value={
             "artifactory_internal": [
                 {"label": "Artifactory", "servicePrincipalId": "sp-1"},
                 {"label": "FNO", "servicePrincipalId": "sp-2"},
             ],
         }), \
         patch("routes.admin._assign_group_to_enterprise_app", new_callable=AsyncMock, side_effect=[
             {"status": "assigned"},
             {"status": "already_assigned"},
         ]):
        success = client.post(endpoint, json=payload)
    assert success.status_code == 200
    assert success.json()["message"] == "Assignment complete: 1 new, 1 already assigned"


def test_add_user_to_group_super_admin():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.external_graph_client") as mock_graph,
        patch("routes.admin._get_group_allowed_domains", return_value=["mips.com"]),
        patch(
            "routes.admin._apply_site_group_user_sync", new_callable=AsyncMock
        ) as mock_sync,
        patch.object(
            admin_module.get_partner_groups_repo(),
            "get_group_by_id",
            return_value={"groupId": "grp-123"},
        ),
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_sync.return_value = {"applied": True, "status": "ok"}
        mock_graph.search_user = AsyncMock(
            return_value={"id": "u-1", "mail": "user@mips.com"}
        )
        mock_graph.check_user_in_group = AsyncMock(return_value=False)
        mock_graph.add_user_to_group = AsyncMock(return_value=True)
        mock_graph.get_group_display_name = AsyncMock(return_value="Group 123")

        payload = {"groupId": "grp-123", "userEmail": "user@mips.com"}
        response = client.post("/api/admin/add-user-to-group", json=payload)
        assert response.status_code == 200
        assert "added to group successfully" in response.json()["message"]


def test_remove_user_from_group_super_admin():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.external_graph_client") as mock_graph,
        patch(
            "routes.admin._get_user_details_by_id", new_callable=AsyncMock
        ) as mock_user,
        patch("httpx.AsyncClient.delete", new_callable=AsyncMock) as mock_http_delete,
        patch.object(
            admin_module.get_partner_groups_repo(),
            "get_group_by_id",
            return_value={"groupId": "grp-123"},
        ),
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_user.return_value = {"id": "u-1", "mail": "user@mips.com"}
        mock_graph.get_app_token = AsyncMock(return_value="tok")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"
        mock_graph.get_group_display_name = AsyncMock(return_value="Group 123")

        mock_resp = MagicMock()
        mock_resp.status_code = 204
        mock_http_delete.return_value = mock_resp

        payload = {"groupId": "grp-123", "userId": "u-1"}
        response = client.post("/api/admin/remove-user-from-group", json=payload)
        assert response.status_code == 200
        assert "removed from group successfully" in response.json()["message"]


def test_invite_user_endpoint():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.external_graph_client") as mock_graph,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_graph.search_user = AsyncMock(return_value=None)
        mock_graph.invite_user = AsyncMock(return_value={"id": "inv-1"})

        payload = {"displayName": "New User", "email": "newuser@partner.org"}
        response = client.post("/api/admin/invite-user", json=payload)
        assert response.status_code == 200
        assert response.json()["userId"] == "inv-1"


def test_invite_user_existing_membership_and_new_user_group_sync():
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.external_graph_client") as mock_graph, \
         patch("routes.admin.can_manage_group", return_value=True), \
         patch("routes.admin._assert_domain_policy_allows_target_user"):
        mock_graph.search_user = AsyncMock(return_value={"id": "existing-user"})
        mock_graph.check_user_in_group = AsyncMock(return_value=True)
        mock_graph.invite_user = AsyncMock()
        payload = {
            "displayName": "Existing User",
            "email": "existing@partner.org",
            "groupId": "grp-123",
        }

        response = client.post("/api/admin/invite-user", json=payload)

    assert response.status_code == 200
    assert response.json()["created"] is False
    assert response.json()["groupResult"]["reason"] == "User is already a member of this group"
    mock_graph.invite_user.assert_not_awaited()

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.external_graph_client") as mock_graph, \
         patch("routes.admin.can_manage_group", return_value=True), \
         patch("routes.admin._assert_domain_policy_allows_target_user"), \
         patch(
             "routes.admin._apply_site_group_user_sync",
             new_callable=AsyncMock,
             side_effect=RuntimeError("sync failed"),
         ):
        mock_graph.search_user = AsyncMock(return_value=None)
        mock_graph.invite_user = AsyncMock(return_value={"id": "new-user"})
        mock_graph.check_user_in_group = AsyncMock(return_value=False)
        mock_graph.add_user_to_group = AsyncMock(return_value=True)
        response = client.post(
            "/api/admin/invite-user",
            json={
                "displayName": "New User",
                "email": "new@partner.org",
                "groupId": "grp-123",
            },
        )

    assert response.status_code == 200
    assert response.json()["created"] is True
    assert response.json()["groupResult"]["postAddSync"] == {
        "applied": False,
        "error": "sync failed",
    }


def test_group_application_status():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.external_graph_client") as mock_graph,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        mock_graph.get_app_token = AsyncMock(return_value="tok")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        with patch("httpx.AsyncClient.get") as mock_get:
            mock_resp = MagicMock()
            mock_resp.status_code = 200
            mock_resp.json.return_value = {"value": []}
            mock_get.return_value = mock_resp

            response = client.post(
                "/api/admin/group-application-status", json={"groupId": "grp-123"}
            )
            assert response.status_code == 200
            data = response.json()
            assert "statusByTarget" in data


def test_group_application_status_counts_configured_and_assigned_targets():
    targets = {
        "portal": [
            {"label": "Assigned", "servicePrincipalId": "SP-1"},
            {"label": "Unassigned", "servicePrincipalId": "sp-2"},
            {"label": "Unconfigured", "servicePrincipalId": ""},
        ],
        "empty": [],
    }
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.can_view_group", return_value=True), \
         patch("routes.admin._get_group_app_assignment_resource_ids", new_callable=AsyncMock, return_value=["sp-1"]), \
         patch("routes.admin._enterprise_app_targets", return_value=targets):
        response = client.post(
            "/api/admin/group-application-status",
            json={"groupId": " grp-123 "},
        )

    assert response.status_code == 200
    status = response.json()["statusByTarget"]
    assert status["portal"]["configured"] == 2
    assert status["portal"]["assigned"] == 1
    assert status["portal"]["fullyAssigned"] is False
    assert status["portal"]["applications"][0]["assigned"] is True
    assert status["portal"]["applications"][2]["configured"] is False
    assert status["empty"]["fullyAssigned"] is True


def test_get_groups_search_pagination_and_invalid_cursor():
    repo = MagicMock()
    repo.search_groups.return_value = [{"groupId": "grp-1"}]
    repo.list_groups_page.return_value = ([{"groupId": "grp-2"}], {"pk": "next"})

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=GROUP_ADMIN_CTX), \
         patch("routes.admin._ensure_special_group_in_admin_panel_list", new_callable=AsyncMock), \
         patch("routes.admin.get_partner_groups_repo", return_value=repo):
        searched = client.post("/api/admin/groups", json={"query": " ACME "})
        assert searched.status_code == 200
        assert searched.json()["groups"] == [{"groupId": "grp-1"}]
        repo.search_groups.assert_called_once_with(query="acme", allowed_group_ids={"grp-123"})

        page = client.post("/api/admin/groups", json={"limit": 1})
        assert page.status_code == 200
        assert page.json()["nextCursor"]
        repo.list_groups_page.assert_called_once_with(
            limit=1, next_key=None, allowed_group_ids={"grp-123"}
        )

        invalid = client.post("/api/admin/groups", json={"nextCursor": "invalid"})
        assert invalid.status_code == 400
        assert invalid.json()["detail"] == "Invalid nextCursor"


# ============================================================================
# Additional Admin Endpoints (Domain, Requests, Logs, Agreements, Site Names)
# ============================================================================


def test_group_allowed_domains_endpoint():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.get_partner_groups_repo") as mock_repo_getter,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        repo_mock = MagicMock()
        repo_mock.get_group_allowed_domains.return_value = ["mips.com"]
        mock_repo_getter.return_value = repo_mock

        res = client.post(
            "/api/admin/group-allowed-domains", json={"groupId": "grp-123"}
        )
        assert res.status_code == 200
        assert res.json()["allowedDomains"] == ["mips.com"]


def test_group_membership_requests_crud():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.get_group_membership_requests_repo") as mock_repo_getter,
        patch("routes.admin.can_manage_group", return_value=True),
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        repo_mock = MagicMock()
        repo_mock.list_all_requests.return_value = [
            {
                "request_id": "r-1",
                "group_id": "grp-123",
                "action": "add_user",
                "target_user_email": "u@mips.com",
                "status": "pending",
            }
        ]
        repo_mock.get_request.return_value = {
            "request_id": "r-1",
            "group_id": "grp-123",
            "action": "add_user",
            "target_user_email": "u@mips.com",
            "status": "pending",
        }
        repo_mock.reject_request.return_value = {
            "request_id": "r-1",
            "group_id": "grp-123",
            "action": "add_user",
            "target_user_email": "u@mips.com",
            "status": "rejected",
        }
        mock_repo_getter.return_value = repo_mock

        # List
        res_list = client.post("/api/admin/group-membership-requests", json={})
        assert res_list.status_code == 200
        assert len(res_list.json()["requests"]) == 1

        # Reject
        res_rej = client.post(
            "/api/admin/group-membership-requests/reject",
            json={"groupId": "grp-123", "requestId": "r-1", "reason": "Not allowed"},
        )
        assert res_rej.status_code == 200
        assert res_rej.json()["message"] == "Request rejected"


def test_activity_logs_endpoint():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.get_admin_activity_logs_repo") as mock_audit_getter,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        audit_mock = MagicMock()
        audit_mock.list_logs.return_value = (
            [{"logId": "e-1", "action": "CREATE_GROUP"}],
            None,
        )
        mock_audit_getter.return_value = audit_mock

        res = client.post("/api/admin/activity-logs", json={"limit": 50})
        assert res.status_code == 200
        assert len(res.json()["logs"]) == 1


def test_agreement_acceptances_endpoint():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch(
            "services.agreement_acceptance_audit_service.get_agreement_acceptance_audit_service"
        ) as mock_agree_getter,
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        agree_mock = MagicMock()
        agree_mock.list_acceptances.return_value = ([{"ticket_id": "UN-1"}], None)
        mock_agree_getter.return_value = agree_mock

        res = client.get("/api/admin/agreement-acceptances?ticketId=UN-1")
        assert res.status_code == 200
        assert len(res.json()["acceptances"]) == 1


def test_agreement_acceptances_training_nda_and_validation():
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX),
        patch(
            "services.agreement_acceptance_audit_service.get_training_nda_audit_service"
        ) as mock_training_getter,
    ):
        training_mock = MagicMock()
        training_mock.list_acceptances.return_value = ([{"ticketId": "UN-7097", "acceptanceId": "tr-1"}], None)
        training_mock.count_acceptances.return_value = 1
        mock_training_getter.return_value = training_mock

        res_training = client.get("/api/admin/agreement-acceptances?agreementType=training&ticketId=UN-7097")
        assert res_training.status_code == 200
        assert res_training.json()["acceptances"][0]["ticketId"] == "UN-7097"
        assert res_training.json()["total"] == 1
        mock_training_getter.assert_called_once()

        res_invalid = client.get("/api/admin/agreement-acceptances?agreementType=unknown")
        assert res_invalid.status_code == 400

        mock_training_getter.side_effect = RuntimeError("not configured")
        res_unconfigured = client.get("/api/admin/agreement-acceptances?agreementType=training")
        assert res_unconfigured.status_code == 503


def test_group_name_and_site_names():
    # 1. /groups/{group_id}/name
    with patch(
        "routes.admin._get_group_display_name",
        new_callable=AsyncMock,
        return_value="Group Display Name",
    ):
        res_name = client.get("/api/admin/groups/grp-123/name")
        assert res_name.status_code == 200
        assert res_name.json()["displayName"] == "Group Display Name"

    # 2. /partner-groups/site-names
    with patch("routes.admin.get_partner_groups_repo") as mock_pg_getter:
        pg_mock = MagicMock()
        pg_mock.get_site_names_by_ids = AsyncMock(return_value={"SITE-1": "Site One"})
        mock_pg_getter.return_value = pg_mock

        res_sites = client.post(
            "/api/admin/partner-groups/site-names", json={"siteIds": ["SITE-1"]}
        )
        assert res_sites.status_code == 200
        assert res_sites.json()["siteNames"]["SITE-1"] == "Site One"


# ============================================================================
# Additional Admin Route & Service Coverage
# ============================================================================

import io
from fastapi import HTTPException
from routes.admin import (
    _apply_jsm_partner_group_membership_sync,
    _execute_membership_request,
)


@pytest.mark.asyncio
async def test_apply_jsm_partner_group_membership_sync_customer_only():
    with (
        patch("routes.admin.get_jira_client") as mock_get_client,
        patch(
            "routes.admin._is_jsm_customer_only_group",
            new_callable=AsyncMock,
            return_value=True,
        ),
        patch(
            "routes.admin._resolve_jira_account_id", new_callable=AsyncMock
        ) as mock_resolve,
    ):
        mock_jira = MagicMock()
        mock_jira.create_service_desk_customer = AsyncMock(
            return_value={"success": True}
        )
        mock_get_client.return_value = mock_jira

        # Action: add with account creation
        mock_resolve.side_effect = [None, "acc-customer-1"]
        res_add = await _apply_jsm_partner_group_membership_sync(
            group_id="grp-cust-only", user_email="newcust@client.com", action="add"
        )
        assert res_add["applied"] is True
        assert res_add["status"] == "customer_only_ready"
        assert res_add["accountId"] == "acc-customer-1"

        # Action: remove noop
        mock_resolve.side_effect = None
        mock_resolve.return_value = "acc-customer-1"
        res_rem = await _apply_jsm_partner_group_membership_sync(
            group_id="grp-cust-only", user_email="newcust@client.com", action="remove"
        )
        assert res_rem["status"] == "customer_only_remove_noop"


@pytest.mark.asyncio
async def test_apply_jsm_partner_group_membership_sync_partner_group():
    with (
        patch("routes.admin.get_jira_client") as mock_get_client,
        patch(
            "routes.admin._is_jsm_customer_only_group",
            new_callable=AsyncMock,
            return_value=False,
        ),
        patch(
            "routes.admin._get_partner_group_org_name",
            new_callable=AsyncMock,
            return_value="Acme Corp",
        ),
        patch(
            "routes.admin._ensure_org_for_name",
            new_callable=AsyncMock,
            return_value={"success": True, "orgId": "org-99", "status": "existing"},
        ),
        patch(
            "routes.admin._resolve_jira_account_id_with_retry",
            new_callable=AsyncMock,
            return_value="acc-user-1",
        ),
    ):
        mock_jira = MagicMock()
        mock_jira.add_users_to_organization = AsyncMock(return_value={"success": True})
        mock_jira.get_user_organizations = AsyncMock(
            return_value={"values": [{"id": "org-99"}]}
        )
        mock_jira.remove_users_from_organization = AsyncMock(
            return_value={"success": True}
        )
        mock_get_client.return_value = mock_jira

        # Add to org
        res_add = await _apply_jsm_partner_group_membership_sync(
            group_id="grp-partner", user_email="user@partner.com", action="add"
        )
        assert res_add["applied"] is True
        assert res_add["status"] == "added_to_org"
        assert res_add["orgId"] == "org-99"

        # Remove from org
        res_rem = await _apply_jsm_partner_group_membership_sync(
            group_id="grp-partner", user_email="user@partner.com", action="remove"
        )
        assert res_rem["applied"] is True
        assert res_rem["status"] == "removed_from_org"


@pytest.mark.asyncio
async def test_execute_membership_request_add_and_remove():
    with (
        patch("routes.admin.external_graph_client") as mock_graph,
        patch("routes.admin._is_domain_policy_exempt_group", return_value=False),
        patch("routes.admin._get_group_allowed_domains", return_value=["domain.com"]),
        patch("routes.admin._log_admin_membership_activity", new_callable=AsyncMock),
        patch("routes.admin.get_group_membership_requests_repo") as mock_repo_getter,
        patch(
            "routes.admin._get_user_details_by_id",
            new_callable=AsyncMock,
            return_value={"id": "usr-1", "displayName": "Target User", "mail": "alice@domain.com"},
        ),
        patch(
            "routes.admin._apply_site_group_user_sync",
            new_callable=AsyncMock,
            return_value={"applied": True},
        ),
    ):
        mock_repo = MagicMock()
        mock_repo.put_request.side_effect = lambda x: x
        mock_repo_getter.return_value = mock_repo

        mock_graph.base_url = "https://graph.microsoft.com/v1.0"
        mock_graph.get_app_token = AsyncMock(return_value="fake-token")
        mock_graph.search_user = AsyncMock(
            return_value={"id": "usr-1", "displayName": "Target User"}
        )
        mock_graph.check_user_in_group = AsyncMock(return_value=False)
        mock_graph.add_user_to_group = AsyncMock(return_value=True)
        mock_graph.remove_user_from_group = AsyncMock(return_value=True)

        # 1. Successful add_user execution
        req_item_add = {
            "groupId": "grp-1",
            "action": "add_user",
            "targetUserEmail": "alice@domain.com",
            "updatedAt": "2026-11-01T00:00:00Z",
        }
        res_add = await _execute_membership_request(
            req_item_add, actor_email="admin@mips.com"
        )
        assert res_add["targetUserId"] == "usr-1"

        # 2. Domain policy violation raises 403
        req_item_invalid_domain = {
            "groupId": "grp-1",
            "action": "add_user",
            "targetUserEmail": "hacker@evil.com",
            "updatedAt": "2026-11-01T00:00:00Z",
        }
        with pytest.raises(HTTPException) as exc_info:
            await _execute_membership_request(
                req_item_invalid_domain, actor_email="admin@mips.com"
            )
        assert exc_info.value.status_code == 403

        # 3. Successful remove_user execution
        with (
            patch(
                "routes.admin._apply_jsm_partner_group_membership_sync",
                new_callable=AsyncMock,
                return_value={"applied": True},
            ),
            patch("httpx.AsyncClient.delete", new_callable=AsyncMock) as mock_http_delete,
        ):
            mock_resp = MagicMock()
            mock_resp.status_code = 204
            mock_http_delete.return_value = mock_resp

            req_item_remove = {
                "groupId": "grp-1",
                "action": "remove_user",
                "targetUserEmail": "alice@domain.com",
                "targetUserId": "usr-1",
                "updatedAt": "2026-11-01T00:00:00Z",
            }
            res_rem = await _execute_membership_request(
                req_item_remove, actor_email="admin@mips.com"
            )
            assert mock_http_delete.called


def test_create_customer_local_account_route():
    # 1. Validation error: missing email (first/last name are optional for invited customers)
    res_err = client.post(
        "/api/admin/create-customer-local-account",
        json={"firstName": "John", "lastName": "Doe"},
    )
    assert res_err.status_code in (400, 422)

    # 2. Successful creation by Super Admin
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.external_graph_client") as mock_graph,
        patch("routes.admin.can_manage_group", return_value=True),
        patch("routes.admin._assert_domain_policy_allows_target_user"),
        patch(
            "routes.admin._get_group_display_name",
            new_callable=AsyncMock,
            return_value="site_123_group",
        ),
        patch("routes.admin._log_admin_membership_activity", new_callable=AsyncMock),
        patch(
            "routes.admin._apply_site_group_user_sync",
            new_callable=AsyncMock,
            return_value={"applied": True},
        ),
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        # User not found initially, created successfully
        mock_graph.search_user = AsyncMock(return_value=None)
        mock_graph.search_user_by_identity_email = AsyncMock(return_value=None)
        mock_graph.create_local_account_user = AsyncMock(
            return_value={"id": "usr-new", "displayName": "John Doe"}
        )
        mock_graph.check_user_in_group = AsyncMock(return_value=False)
        mock_graph.add_user_to_group = AsyncMock(return_value=True)

        payload = {
            "firstName": "John",
            "lastName": "Doe",
            "email": "johndoe@partner.com",
            "groupId": "grp-site-123",
        }
        res_ok = client.post("/api/admin/create-customer-local-account", json=payload)
        assert res_ok.status_code == 200
        assert res_ok.json()["userId"] == "usr-new"
        assert res_ok.json()["created"] is True


def test_create_customer_local_account_validation_and_globalfoundries_company_name():
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.external_graph_client"):
        invalid_email = client.post(
            "/api/admin/create-customer-local-account",
            json={"firstName": "Jane", "lastName": "Doe", "email": "not-an-email"},
        )
    assert invalid_email.status_code == 400

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.external_graph_client") as graph:
        graph.search_user = AsyncMock(return_value=None)
        graph.search_user_by_identity_email = AsyncMock(return_value=None)
        graph.create_local_account_user = AsyncMock(
            return_value={"id": "gf-user", "displayName": "Jane Doe"}
        )
        response = client.post(
            "/api/admin/create-customer-local-account",
            json={
                "firstName": "Jane",
                "lastName": "Doe",
                "email": "jane@globalfoundries.com",
            },
        )

    assert response.status_code == 200
    assert response.json()["created"] is True
    assert graph.create_local_account_user.await_args.kwargs["company_name"] == "MYORG"

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=SUPER_ADMIN_CTX), \
         patch("routes.admin.can_manage_group", return_value=False), \
         patch("routes.admin.external_graph_client"):
        denied_group = client.post(
            "/api/admin/create-customer-local-account",
            json={
                "firstName": "Jane",
                "lastName": "Doe",
                "email": "jane@partner.com",
                "groupId": "grp-123",
            },
        )
    assert denied_group.status_code == 403


def test_fno_site_account_routes():
    # 1. FNO create site account
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.can_manage_group", return_value=True),
        patch(
            "routes.admin._resolve_fno_group_account_payload",
            return_value={"logoId": "LOGO-1", "siteId": "SITE-1"},
        ),
        patch(
            "routes.admin._fno_account_exists",
            new_callable=AsyncMock,
            side_effect=[False, False],
        ),
        patch(
            "routes.admin._fno_create_account",
            new_callable=AsyncMock,
            return_value={"created": True, "status": "created"},
        ),
        patch(
            "routes.admin._fno_add_sub_account",
            new_callable=AsyncMock,
            return_value={"success": True},
        ),
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        res_create = client.post(
            "/api/admin/fno-site-account-create", json={"groupId": "grp-fno"}
        )
        assert res_create.status_code == 200
        assert res_create.json()["logoAccountCreated"] is True
        assert res_create.json()["siteAccountExists"] is True

    # 2. FNO site account status
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.can_manage_group", return_value=True),
        patch(
            "routes.admin._resolve_fno_group_account_payload",
            return_value={"logoId": "LOGO-1", "siteId": "SITE-1"},
        ),
        patch(
            "routes.admin._fno_account_exists",
            new_callable=AsyncMock,
            return_value=True,
        ),
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX
        res_stat = client.post(
            "/api/admin/fno-site-account-status", json={"groupId": "grp-fno"}
        )
        assert res_stat.status_code == 200
        assert res_stat.json()["logoAccountExists"] is True
        assert res_stat.json()["siteAccountExists"] is True


def test_assign_and_remove_group_from_applications():
    fake_targets = {
        "artifactory_cloud": [
            {"label": "Artifactory Cloud", "servicePrincipalId": "sp-123"}
        ]
    }
    with (
        patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx,
        patch("routes.admin.can_manage_group", return_value=True),
        patch("routes.admin._enterprise_app_targets", return_value=fake_targets),
        patch(
            "routes.admin._assign_group_to_enterprise_app",
            new_callable=AsyncMock,
            return_value={"status": "assigned"},
        ),
        patch(
            "routes.admin._remove_group_from_enterprise_app",
            new_callable=AsyncMock,
            return_value={"status": "removed"},
        ),
    ):
        mock_ctx.return_value = SUPER_ADMIN_CTX

        # Assign
        res_assign = client.post(
            "/api/admin/assign-group-to-applications",
            json={"groupId": "grp-app", "target": "artifactory_cloud"},
        )
        assert res_assign.status_code == 200
        assert "complete" in res_assign.json()["message"].lower()

        # Remove
        res_remove = client.post(
            "/api/admin/remove-group-from-applications",
            json={"groupId": "grp-app", "target": "artifactory_cloud"},
        )
        assert res_remove.status_code == 200
        assert "complete" in res_remove.json()["message"].lower()
