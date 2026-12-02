import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi.testclient import TestClient
from application import app
from routes.admin_customer_lookup import _resolve_customer_email_no_upn

client = TestClient(app)

def test_resolve_customer_email_no_upn():
    assert _resolve_customer_email_no_upn(None) == ""
    assert _resolve_customer_email_no_upn({"mail": "user@mips.com"}) == "user@mips.com"
    assert _resolve_customer_email_no_upn({"otherMails": ["other@mips.com"]}) == "other@mips.com"
    assert _resolve_customer_email_no_upn({
        "identities": [{"signInType": "emailAddress", "issuerAssignedId": "identity@mips.com"}]
    }) == "identity@mips.com"
    assert _resolve_customer_email_no_upn({}) == ""

@pytest.mark.asyncio
@patch("routes.admin_customer_lookup.rate_limit", return_value=True)
@patch("routes.admin_customer_lookup.get_admin_context", new_callable=AsyncMock)
@patch("routes.admin_customer_lookup.external_graph_client", new_callable=MagicMock)
async def test_search_entra_customers_short_query(mock_graph, mock_admin_ctx, mock_rl):
    response = client.post("/api/admin/entra-customer-search", json={"query": "a"})
    assert response.status_code == 200
    assert response.json()["users"] == []

@pytest.mark.asyncio
@patch("routes.admin_customer_lookup.rate_limit", return_value=True)
@patch("routes.admin_customer_lookup.get_admin_context", new_callable=AsyncMock)
@patch("routes.admin_customer_lookup.external_graph_client", new_callable=MagicMock)
@patch("httpx.AsyncClient.get", new_callable=AsyncMock)
async def test_search_entra_customers_success(mock_http_get, mock_graph, mock_admin_ctx, mock_rl):
    mock_admin_ctx.return_value = {"mail": "admin@mips.com"}
    mock_graph.get_app_token = AsyncMock(return_value="fake-token")
    mock_graph.base_url = "https://graph.microsoft.com/v1.0"

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "value": [
            {
                "id": "USR-1",
                "displayName": "Test Customer",
                "mail": "customer@mips.com"
            }
        ]
    }
    mock_http_get.return_value = mock_resp

    response = client.post("/api/admin/entra-customer-search", json={"query": "customer"})
    assert response.status_code == 200
    users = response.json()["users"]
    assert len(users) == 1
    assert users[0]["id"] == "USR-1"
    assert users[0]["email"] == "customer@mips.com"

@pytest.mark.asyncio
@patch("routes.admin_customer_lookup.rate_limit", return_value=True)
@patch("routes.admin_customer_lookup.get_admin_context", new_callable=AsyncMock)
@patch("routes.admin_customer_lookup.external_graph_client", new_callable=MagicMock)
async def test_get_entra_customer_partner_groups_success(mock_graph, mock_admin_ctx, mock_rl):
    mock_admin_ctx.return_value = {"mail": "admin@mips.com"}
    mock_graph.get_user_group_names = AsyncMock(return_value=["Partner-Group-A", "Other-Group"])

    response = client.post(
        "/api/admin/entra-customer-partner-groups",
        json={"userId": "USR-100", "email": "customer@mips.com"}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["user"]["id"] == "USR-100"
    assert data["partnerGroups"] == ["Partner-Group-A"]


# ============================================================================
# Additional Comprehensive Branch Tests for admin_customer_lookup.py
# ============================================================================

@pytest.mark.asyncio
async def test_search_user_by_contact_or_identity_email_branches():
    from routes.admin_customer_lookup import _search_user_by_contact_or_identity_email

    # Empty or no @ -> None
    assert await _search_user_by_contact_or_identity_email("") is None
    assert await _search_user_by_contact_or_identity_email("noatsign") is None

    # HTTP failure -> None
    with patch("routes.admin_customer_lookup.external_graph_client") as mock_graph, \
         patch("httpx.AsyncClient.get", new_callable=AsyncMock) as mock_get:
        mock_graph.get_app_token = AsyncMock(return_value="fake-tok")
        mock_graph.base_url = "https://graph.microsoft.com/v1.0"

        mock_resp_fail = MagicMock()
        mock_resp_fail.status_code = 404
        mock_resp_fail.text = "Not found"
        mock_get.return_value = mock_resp_fail

        res_none = await _search_user_by_contact_or_identity_email("user@test.com")
        assert res_none is None

        # HTTP success -> returns first user
        mock_resp_ok = MagicMock()
        mock_resp_ok.status_code = 200
        mock_resp_ok.json.return_value = {"value": [{"id": "u-1", "mail": "user@test.com"}]}
        mock_get.return_value = mock_resp_ok

        res_user = await _search_user_by_contact_or_identity_email("user@test.com")
        assert res_user["id"] == "u-1"


@pytest.mark.asyncio
@patch("routes.admin_customer_lookup.rate_limit", return_value=False)
async def test_admin_customer_lookup_rate_limited(mock_rl):
    res_search = client.post("/api/admin/entra-customer-search", json={"query": "test"})
    assert res_search.status_code == 429

    res_groups = client.post("/api/admin/entra-customer-partner-groups", json={"email": "test@mips.com"})
    assert res_groups.status_code == 429


@pytest.mark.asyncio
@patch("routes.admin_customer_lookup.rate_limit", return_value=True)
@patch("routes.admin_customer_lookup.get_admin_context", new_callable=AsyncMock)
@patch("routes.admin_customer_lookup.external_graph_client", new_callable=MagicMock)
@patch("httpx.AsyncClient.get", new_callable=AsyncMock)
async def test_search_entra_customers_fallback_branches(mock_http_get, mock_graph, mock_admin_ctx, mock_rl):
    mock_admin_ctx.return_value = {"mail": "admin@mips.com"}
    mock_graph.get_app_token = AsyncMock(return_value="tok")
    mock_graph.base_url = "https://graph.microsoft.com/v1.0"

    # Primary search returns empty
    mock_resp_empty = MagicMock()
    mock_resp_empty.status_code = 200
    mock_resp_empty.json.return_value = {"value": []}
    mock_http_get.return_value = mock_resp_empty

    # Fallback to search_user_by_identity_email
    mock_graph.search_user_by_identity_email = AsyncMock(return_value={
        "id": "USR-FALLBACK",
        "displayName": "Fallback User",
        "mail": "fallback@mips.com"
    })

    res = client.post("/api/admin/entra-customer-search", json={"query": "fallback@mips.com"})
    assert res.status_code == 200
    users = res.json()["users"]
    assert len(users) == 1
    assert users[0]["id"] == "USR-FALLBACK"

    # Test error handling (500)
    mock_admin_ctx.side_effect = RuntimeError("Context failure")
    res_500 = client.post("/api/admin/entra-customer-search", json={"query": "fallback@mips.com"})
    assert res_500.status_code == 500


@pytest.mark.asyncio
@patch("routes.admin_customer_lookup.rate_limit", return_value=True)
@patch("routes.admin_customer_lookup.get_admin_context", new_callable=AsyncMock)
@patch("routes.admin_customer_lookup.external_graph_client", new_callable=MagicMock)
async def test_get_entra_customer_partner_groups_lookup_branches(mock_graph, mock_admin_ctx, mock_rl):
    mock_admin_ctx.return_value = {"mail": "admin@mips.com"}

    # 1. Neither userId nor email provided -> 400
    res_bad = client.post("/api/admin/entra-customer-partner-groups", json={})
    assert res_bad.status_code == 400

    # 2. Email lookup when user not found -> returns empty partnerGroups
    mock_graph.search_user_by_identity_email = AsyncMock(return_value=None)
    with patch("routes.admin_customer_lookup._search_user_by_contact_or_identity_email", new_callable=AsyncMock, return_value=None):
        res_not_found = client.post(
            "/api/admin/entra-customer-partner-groups",
            json={"email": "nonexistent@mips.com"}
        )
        assert res_not_found.status_code == 200
        assert res_not_found.json()["partnerGroups"] == []
        assert res_not_found.json()["user"]["id"] == ""

    # 3. Email lookup when user found via fallback
    mock_graph.get_user_group_names = AsyncMock(return_value=["partner-found-grp", "ignored-grp"])
    with patch("routes.admin_customer_lookup._search_user_by_contact_or_identity_email", new_callable=AsyncMock, return_value={"id": "U-FOUND", "displayName": "Found", "mail": "found@mips.com"}):
        res_found = client.post(
            "/api/admin/entra-customer-partner-groups",
            json={"email": "found@mips.com"}
        )
        assert res_found.status_code == 200
        assert res_found.json()["partnerGroups"] == ["partner-found-grp"]
