"""
Unit tests for utils/graph_client.py (Microsoft Graph API / Entra ID client)

Tests all methods of GraphAPIClient and resolve_graph_client_and_user_for_email.
Mocks all external HTTP calls via respx and unittest.mock.
"""

import json
import time
import pytest
import respx
import httpx
from unittest.mock import patch, AsyncMock

from utils.graph_client import (
    GraphAPIClient,
    GraphRequestError,
    external_extension_attribute,
    generate_temporary_password,
    graph_client,
    external_graph_client,
    resolve_graph_client_and_user_for_email,
)
from config.settings import settings


@pytest.fixture
def client():
    return GraphAPIClient(
        tenant_id="test-tenant-id",
        client_id="test-client-id",
        client_secret="test-client-secret",
    )


class TestGetAppToken:
    @pytest.mark.asyncio
    @respx.mock
    async def test_get_app_token_success(self, client):
        token_url = f"https://login.microsoftonline.com/{client.tenant_id}/oauth2/v2.0/token"
        respx.post(token_url).mock(
            return_value=httpx.Response(
                200, json={"access_token": "fake-token-123", "expires_in": 3600}
            )
        )

        token = await client.get_app_token()
        assert token == "fake-token-123"
        assert client._access_token == "fake-token-123"

        # Cached token test
        cached_token = await client.get_app_token()
        assert cached_token == "fake-token-123"

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_app_token_failure(self, client):
        token_url = f"https://login.microsoftonline.com/{client.tenant_id}/oauth2/v2.0/token"
        respx.post(token_url).mock(
            return_value=httpx.Response(400, text="Invalid client secret")
        )

        with pytest.raises(Exception, match="Token acquisition failed: 400"):
            await client.get_app_token()


class TestGetUser:
    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_success(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users/user@example.com").mock(
            return_value=httpx.Response(
                200, json={"id": "usr-1", "displayName": "Test User"}
            )
        )

        user = await client.get_user("user@example.com")
        assert user == {"id": "usr-1", "displayName": "Test User"}

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_not_found(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users/missing@example.com").mock(
            return_value=httpx.Response(404)
        )

        user = await client.get_user("missing@example.com")
        assert user is None

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_http_status_error_404(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users/missing@example.com").mock(
            side_effect=httpx.HTTPStatusError(
                "Not Found",
                request=httpx.Request("GET", "url"),
                response=httpx.Response(404),
            )
        )

        user = await client.get_user("missing@example.com")
        assert user is None

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_server_error(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users/err@example.com").mock(
            return_value=httpx.Response(500, text="Internal Error")
        )

        with pytest.raises(Exception, match="Failed to get user: 500"):
            await client.get_user("err@example.com")


class TestSearchUser:
    @pytest.mark.asyncio
    @respx.mock
    async def test_search_user_success(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users").mock(
            return_value=httpx.Response(
                200, json={"value": [{"id": "usr-100", "mail": "user@example.com"}]}
            )
        )

        user = await client.search_user("user@example.com")
        assert user == {"id": "usr-100", "mail": "user@example.com"}

    @pytest.mark.asyncio
    @respx.mock
    async def test_search_user_empty(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users").mock(
            return_value=httpx.Response(200, json={"value": []})
        )

        user = await client.search_user("nobody@example.com")
        assert user is None

    @pytest.mark.asyncio
    @respx.mock
    async def test_search_user_failure(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users").mock(
            return_value=httpx.Response(400, text="Bad Query")
        )

        with pytest.raises(Exception, match="Failed to search user: 400"):
            await client.search_user("user@example.com")


class TestSearchUserByIdentityEmail:
    @pytest.mark.asyncio
    @respx.mock
    async def test_search_by_identity_with_issuer(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users").mock(
            return_value=httpx.Response(
                200, json={"value": [{"id": "id-1", "displayName": "Ident User"}]}
            )
        )

        user = await client.search_user_by_identity_email("ident@test.com", issuer="tenant.onmicrosoft.com")
        assert user == {"id": "id-1", "displayName": "Ident User"}

    @pytest.mark.asyncio
    @respx.mock
    async def test_search_by_identity_without_issuer_error(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users").mock(
            return_value=httpx.Response(500, text="Server Error")
        )

        with pytest.raises(Exception, match="Failed to search user by identity: 500"):
            await client.search_user_by_identity_email("ident@test.com")


class TestGetUserGroups:
    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_groups_success(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users").mock(
            return_value=httpx.Response(
                200, json={"value": [{"id": "user-uuid"}]}
            )
        )
        respx.get(f"{client.base_url}/users/user-uuid/memberOf").mock(
            return_value=httpx.Response(
                200, json={"value": [{"id": "grp-1", "displayName": "Group One"}]}
            )
        )

        groups = await client.get_user_groups("test@example.com")
        assert groups == [{"id": "grp-1", "displayName": "Group One"}]

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_groups_user_not_found(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users").mock(
            return_value=httpx.Response(200, json={"value": []})
        )

        with pytest.raises(Exception, match="User not found: unknown@example.com"):
            await client.get_user_groups("unknown@example.com")

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_groups_api_error(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users").mock(
            return_value=httpx.Response(200, json={"value": [{"id": "user-uuid"}]})
        )
        respx.get(f"{client.base_url}/users/user-uuid/memberOf").mock(
            return_value=httpx.Response(403, text="Forbidden")
        )

        with pytest.raises(Exception, match="Failed to get user groups: 403"):
            await client.get_user_groups("test@example.com")


class TestUpdateUser:
    @pytest.mark.asyncio
    @respx.mock
    async def test_update_user_success(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.patch(f"{client.base_url}/users/usr-1").mock(
            return_value=httpx.Response(204)
        )

        res = await client.update_user("usr-1", {"displayName": "Updated Name"})
        assert res is True

    @pytest.mark.asyncio
    @respx.mock
    async def test_update_user_failure(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.patch(f"{client.base_url}/users/usr-1").mock(
            return_value=httpx.Response(400, text="Bad Request")
        )

        with pytest.raises(Exception, match="Failed to update user: 400"):
            await client.update_user("usr-1", {"displayName": "New Name"})


class TestCreateLocalAccountUser:
    @pytest.mark.asyncio
    @respx.mock
    async def test_create_local_account_user_success(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.post(f"{client.base_url}/users").mock(
            return_value=httpx.Response(
                201, json={"id": "new-user-1", "mail": "new@example.com"}
            )
        )

        res = await client.create_local_account_user(
            email="new@example.com",
            display_name="New User",
            given_name="New",
            surname="User",
            company_name="Acme Inc",
            job_title="Engineer",
        )
        assert res == {"id": "new-user-1", "mail": "new@example.com"}

    @pytest.mark.asyncio
    @respx.mock
    async def test_create_local_account_user_mail_field_retry(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        route = respx.post(f"{client.base_url}/users")
        route.side_effect = [
            httpx.Response(400, text="Property mail is invalid for local account"),
            httpx.Response(201, json={"id": "new-user-retried"}),
        ]

        res = await client.create_local_account_user(
            email="new@example.com",
            display_name="New User",
            given_name="New",
            surname="User",
        )
        assert res == {"id": "new-user-retried"}

    @pytest.mark.asyncio
    @respx.mock
    async def test_create_local_account_user_retry_fails(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        route = respx.post(f"{client.base_url}/users")
        route.side_effect = [
            httpx.Response(400, text="Property mail is invalid"),
            httpx.Response(400, text="Invalid body payload"),
        ]

        with pytest.raises(Exception, match="Failed to create local account user: 400"):
            await client.create_local_account_user(
                email="new@example.com",
                display_name="New User",
                given_name="New",
                surname="User",
            )

    @pytest.mark.asyncio
    @respx.mock
    async def test_create_local_account_user_generic_failure(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.post(f"{client.base_url}/users").mock(
            return_value=httpx.Response(500, text="Internal server error")
        )

        with pytest.raises(Exception, match="Failed to create local account user: 500"):
            await client.create_local_account_user(
                email="new@example.com",
                display_name="New User",
                given_name="New",
                surname="User",
            )

    @pytest.mark.asyncio
    @respx.mock
    async def test_create_local_account_user_omits_missing_names(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        route = respx.post(f"{client.base_url}/users").mock(
            return_value=httpx.Response(201, json={"id": "new-user-1"})
        )

        await client.create_local_account_user(
            email="new@example.com",
            display_name="new",
        )

        payload = json.loads(route.calls.last.request.content)
        assert payload["passwordProfile"]["password"]
        assert payload["passwordProfile"]["forceChangePasswordNextSignIn"] is False
        # Names are optional and omitted when not provided
        assert "givenName" not in payload
        assert "surname" not in payload

    @pytest.mark.asyncio
    @respx.mock
    async def test_create_local_account_user_includes_extra_attributes(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        route = respx.post(f"{client.base_url}/users").mock(
            return_value=httpx.Response(201, json={"id": "new-user-1"})
        )

        await client.create_local_account_user(
            email="new@example.com",
            display_name="new",
            extra_attributes={"extension_abc_RegistrationStatus": "pending"},
        )

        payload = json.loads(route.calls.last.request.content)
        assert payload["extension_abc_RegistrationStatus"] == "pending"

class TestUpdateUserErrors:
    @pytest.mark.asyncio
    @respx.mock
    async def test_update_user_error_keeps_status_and_body(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.patch(f"{client.base_url}/users/usr-1").mock(
            return_value=httpx.Response(400, text="password does not comply")
        )

        with pytest.raises(GraphRequestError) as exc_info:
            await client.update_user("usr-1", {"passwordProfile": {"password": "x"}})

        assert exc_info.value.status_code == 400
        assert "password does not comply" in exc_info.value.body


class TestGetUserByIdWithFields:
    @pytest.mark.asyncio
    @respx.mock
    async def test_returns_selected_fields(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        route = respx.get(f"{client.base_url}/users/usr-1").mock(
            return_value=httpx.Response(200, json={"id": "usr-1", "lastPasswordChangeDateTime": "2026-11-18T10:00:00Z"})
        )

        user = await client.get_user_by_id_with_fields("usr-1", ["id", "lastPasswordChangeDateTime"])

        assert user["lastPasswordChangeDateTime"] == "2026-11-18T10:00:00Z"
        assert route.calls.last.request.url.params["$select"] == "id,lastPasswordChangeDateTime"

    @pytest.mark.asyncio
    @respx.mock
    async def test_returns_none_when_not_found(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users/missing").mock(return_value=httpx.Response(404))

        assert await client.get_user_by_id_with_fields("missing", ["id"]) is None

    @pytest.mark.asyncio
    @respx.mock
    async def test_raises_on_other_errors(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users/usr-1").mock(return_value=httpx.Response(403, text="denied"))

        with pytest.raises(GraphRequestError) as exc_info:
            await client.get_user_by_id_with_fields("usr-1", ["id"])
        assert exc_info.value.status_code == 403


class TestGenerateTemporaryPassword:
    def test_meets_complexity_and_is_random(self):
        first = generate_temporary_password()
        second = generate_temporary_password()

        assert first != second
        assert len(first) >= 12
        assert any(c.isupper() for c in first)
        assert any(c.islower() for c in first)
        assert any(c.isdigit() for c in first)
        assert any(not c.isalnum() for c in first)


class TestExternalExtensionAttribute:
    def test_builds_graph_name_without_dashes(self, monkeypatch):
        monkeypatch.setattr(settings, "EXTERNAL_EXTENSION_APP_ID", "2519001f-bbb4-4b15-9672-80ef7c8af27c")

        assert external_extension_attribute("CreatedBy") == "extension_2519001fbbb44b15967280ef7c8af27c_CreatedBy"

    def test_none_when_not_configured(self, monkeypatch):
        monkeypatch.setattr(settings, "EXTERNAL_EXTENSION_APP_ID", None)

        assert external_extension_attribute("CreatedBy") is None


class TestCreateAndInviteUser:
    @pytest.mark.asyncio
    @respx.mock
    async def test_create_external_user_invitation_success(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.post(f"{client.base_url}/invitations").mock(
            return_value=httpx.Response(
                201, json={"invitedUser": {"id": "ext-user-1", "mail": "ext@example.com"}}
            )
        )

        res = await client.create_user("ext@example.com", "External User", external=True)
        assert res == {"id": "ext-user-1", "mail": "ext@example.com"}

    @pytest.mark.asyncio
    @respx.mock
    async def test_create_external_user_invitation_failure(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.post(f"{client.base_url}/invitations").mock(
            return_value=httpx.Response(400, text="Invalid Invitation")
        )

        with pytest.raises(Exception, match="Failed to create external user: 400"):
            await client.create_user("ext@example.com", "External User", external=True)

    @pytest.mark.asyncio
    async def test_create_internal_user_raises_value_error(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000
        with pytest.raises(ValueError, match="Internal tenant user creation is not supported"):
            await client.create_user("int@example.com", "Internal User", external=False)

    @pytest.mark.asyncio
    @respx.mock
    async def test_invite_user_wrapper(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.post(f"{client.base_url}/invitations").mock(
            return_value=httpx.Response(
                201, json={"invitedUser": {"id": "guest-1"}}
            )
        )

        res = await client.invite_user("guest@example.com", "Guest User")
        assert res == {"id": "guest-1"}


class TestGroupOperations:
    @pytest.mark.asyncio
    @respx.mock
    async def test_add_user_to_group_success(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.post(f"{client.base_url}/groups/grp-100/members/$ref").mock(
            return_value=httpx.Response(204)
        )

        res = await client.add_user_to_group("usr-1", "grp-100")
        assert res is True

    @pytest.mark.asyncio
    @respx.mock
    async def test_add_user_to_group_failure(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.post(f"{client.base_url}/groups/grp-100/members/$ref").mock(
            return_value=httpx.Response(400, text="Already member")
        )

        res = await client.add_user_to_group("usr-1", "grp-100")
        assert res is False

    @pytest.mark.asyncio
    @respx.mock
    async def test_check_user_in_group_true(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/groups/grp-100/members/usr-1").mock(
            return_value=httpx.Response(
                200, json={"id": "usr-1"}
            )
        )

        res = await client.check_user_in_group("usr-1", "grp-100")
        assert res is True

    @pytest.mark.asyncio
    @respx.mock
    async def test_check_user_in_group_false_or_error(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/groups/grp-100/members/usr-1").mock(
            return_value=httpx.Response(404)
        )

        res = await client.check_user_in_group("usr-1", "grp-100")
        assert res is False

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_group_memberships(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users/usr-1/memberOf/microsoft.graph.group").mock(
            return_value=httpx.Response(
                200, json={"value": [{"id": "g1"}, {"id": "g2"}]}
            )
        )

        res = await client.get_user_group_memberships("usr-1")
        assert res == ["g1", "g2"]

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_group_names(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/users/usr-1/memberOf/microsoft.graph.group").mock(
            return_value=httpx.Response(
                200, json={"value": [{"displayName": "AdminGroup"}, {"displayName": "UserGroup"}]}
            )
        )

        res = await client.get_user_group_names("usr-1")
        assert res == ["AdminGroup", "UserGroup"]

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_user_group_display_names_pagination(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        url1 = f"{client.base_url}/users/usr-1/memberOf/microsoft.graph.group?$select=displayName"
        url2 = f"{client.base_url}/users/usr-1/memberOf/microsoft.graph.group?skiptoken=123"

        respx.get(url1).mock(
            return_value=httpx.Response(
                200,
                json={
                    "value": [{"displayName": "Group Page 1"}],
                    "@odata.nextLink": url2,
                },
            )
        )
        respx.get(url2).mock(
            return_value=httpx.Response(
                200,
                json={"value": [{"displayName": "Group Page 2"}]},
            )
        )

        names = await client.get_user_group_display_names("usr-1")
        assert names == ["Group Page 1", "Group Page 2"]

    @pytest.mark.asyncio
    @respx.mock
    async def test_get_group_display_name_success_and_fail(self, client):
        client._access_token = "valid-token"
        client._token_expiry = time.time() + 1000

        respx.get(f"{client.base_url}/groups/g1").mock(
            return_value=httpx.Response(200, json={"displayName": "Group Name One"})
        )
        respx.get(f"{client.base_url}/groups/g2").mock(
            return_value=httpx.Response(404)
        )

        name1 = await client.get_group_display_name("g1")
        name2 = await client.get_group_display_name("g2")

        assert name1 == "Group Name One"
        assert name2 is None


class TestResolveGraphClientAndUserForEmail:
    @pytest.mark.asyncio
    async def test_resolve_user_found_in_external_tenant(self):
        with patch("utils.graph_client.external_graph_client") as mock_ext:
            mock_ext.search_user = AsyncMock(return_value={"id": "ext-1", "mail": "ext@test.com"})
            result = await resolve_graph_client_and_user_for_email("ext@test.com")
            assert result is not None
            c, u, tenant_type = result
            assert c == mock_ext
            assert u == {"id": "ext-1", "mail": "ext@test.com"}
            assert tenant_type == "external"

    @pytest.mark.asyncio
    async def test_resolve_user_found_in_internal_tenant(self):
        with patch("utils.graph_client.external_graph_client", None):
            with patch("utils.graph_client.graph_client") as mock_int:
                mock_int.search_user = AsyncMock(return_value={"id": "int-1", "mail": "int@test.com"})
                result = await resolve_graph_client_and_user_for_email("int@test.com")
                assert result is not None
                c, u, tenant_type = result
                assert c == mock_int
                assert u == {"id": "int-1", "mail": "int@test.com"}
                assert tenant_type == "internal"

    @pytest.mark.asyncio
    async def test_resolve_user_not_found(self):
        with patch("utils.graph_client.external_graph_client", None):
            with patch("utils.graph_client.graph_client") as mock_int:
                mock_int.search_user = AsyncMock(return_value=None)
                result = await resolve_graph_client_and_user_for_email("none@test.com")
                assert result is None
