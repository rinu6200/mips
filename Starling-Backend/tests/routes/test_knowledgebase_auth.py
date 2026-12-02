"""
Authentication/authorization coverage for the Knowledge Base routes gated per Wiz findings:
  - /api/pages, /api/documents, /api/articles, /api/view-id/{id}, /api/view-id/{id}/links,
    /api/download-id/{id}: any authenticated session required.
  - /api/catalog/refresh, /api/cache/invalidate, /api/cache/invalidate-all: admin group
    required (not just any authenticated session).
"""

import pytest
from fastapi.testclient import TestClient

from application import app
from utils.session import create_session_token
from routes.knowledgebase import _ADMIN_GROUP_ID

client = TestClient(app)

_AUTH_REQUIRED_GET_ROUTES = [
    "/api/pages",
    "/api/documents",
    "/api/articles",
    "/api/view-id/1e3292c11fb3bfad",
    "/api/view-id/1e3292c11fb3bfad/links",
    "/api/download-id/1e3292c11fb3bfad",
]

_ADMIN_ONLY_POST_ROUTES = [
    "/api/catalog/refresh",
    "/api/cache/invalidate?path=Knowledgebase/Articles/foo.html",
    "/api/cache/invalidate-all",
]


@pytest.mark.parametrize("path", _AUTH_REQUIRED_GET_ROUTES)
def test_no_session_cookie_returns_401(path):
    response = client.get(path)
    assert response.status_code == 401


@pytest.mark.parametrize("path", _AUTH_REQUIRED_GET_ROUTES)
def test_invalid_session_cookie_returns_401(path):
    response = client.get(path, cookies={"user_session": "not-a-real-token"})
    assert response.status_code == 401


@pytest.mark.parametrize("path", _ADMIN_ONLY_POST_ROUTES)
def test_admin_route_no_session_cookie_returns_401(path):
    response = client.post(path)
    assert response.status_code == 401


@pytest.mark.parametrize("path", _ADMIN_ONLY_POST_ROUTES)
def test_admin_route_invalid_session_cookie_returns_401(path):
    response = client.post(path, cookies={"user_session": "not-a-real-token"})
    assert response.status_code == 401


@pytest.mark.parametrize("path", _ADMIN_ONLY_POST_ROUTES)
def test_admin_route_authenticated_non_admin_returns_403(path):
    # A genuinely valid session, but not a member of the admin group -- must still be
    # rejected. This is the actual "restricted to an admin group" check, distinct from
    # plain authentication.
    token = create_session_token(email="not-an-admin@example.com", groups=["some_other_group"])
    response = client.post(path, cookies={"user_session": token})
    assert response.status_code == 403


@pytest.mark.parametrize("path", _ADMIN_ONLY_POST_ROUTES)
def test_admin_route_authenticated_admin_passes_auth_check(path):
    # Membership in the admin group must clear the auth/authz gate itself (status is never
    # 401/403) -- the response may still fail later for unrelated reasons (e.g. no real
    # Artifactory backing these routes talk to in this test), which is out of scope here.
    token = create_session_token(email="admin@example.com", groups=[_ADMIN_GROUP_ID])
    response = client.post(path, cookies={"user_session": token})
    assert response.status_code not in (401, 403)
