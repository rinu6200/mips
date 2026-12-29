"""INC1570589: an email claim alone must never select or create a portal account.

App modules are stubbed, so only fastapi, httpx and pytest are needed.
"""
import importlib.util
import pathlib
import sys
import types

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = pathlib.Path(__file__).resolve().parents[2]
VICTIM = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
FAKE = "00000000-0000-4000-8000-5370726f636b"


class Graph:
    """Records calls; holds two accounts."""

    def __init__(self):
        self.calls = []
        self.down = False
        self.users = {
            VICTIM: {"id": VICTIM, "mail": "Victim@Example.com", "userPrincipalName": "v@starlingext.onmicrosoft.com"},
            OTHER: {"id": OTHER, "mail": None, "userPrincipalName": "o@starlingext.onmicrosoft.com",
                    "identities": [{"signInType": "emailAddress", "issuerAssignedId": "other@example.com"}]},
        }

    async def get_user(self, oid):
        self.calls.append("get_user")
        if self.down:
            raise RuntimeError("Graph 500")
        return self.users.get(oid)

    async def search_user(self, email):
        self.calls.append("search_user")
        return next((u for u in self.users.values() if (u.get("mail") or "").lower() == email.lower()), None)

    async def get_user_group_memberships(self, _):
        return ["g1"]

    async def create_user(self, *a, **k):
        self.calls.append("create_user")
        return {"id": "new"}

    invite_user = create_user

    async def add_user_to_group(self, *a):
        self.calls.append("add_user_to_group")
        return True

    async def get_group_display_name(self, _):
        return "g"


class Anything:
    def __getattr__(self, _):
        return lambda *a, **k: None


@pytest.fixture
def app(monkeypatch):
    graph, claims = Graph(), {}
    settings = types.SimpleNamespace(
        ENVIRONMENT="production", EXTERNAL_AZURE_TENANT_ID="t" * 36, EXTERNAL_AZURE_CLIENT_ID="c" * 36,
        EXTERNAL_AZURE_CLIENT_SECRET="s", EXTERNAL_GROUP_MIPS_COM="m", get_allowed_groups=lambda: [])

    async def resolve(email):
        return None

    def add(name, **attrs):
        module = types.ModuleType(name)
        module.__dict__.update(attrs)
        monkeypatch.setitem(sys.modules, name, module)

    for package in ("config", "utils", "services"):
        add(package, __path__=[])
    add("config.settings", settings=settings)
    add("config.group_mapping", get_groups_for_email=lambda *a, **k: [])
    add("config.jira_mapping", is_jira_enabled=lambda: False)
    add("utils.logger", logger=Anything())
    add("utils.graph_client", graph_client=None, external_graph_client=graph,
        resolve_graph_client_and_user_for_email=resolve)
    add("utils.jira_client", get_jira_client=lambda: None)
    add("utils.session", create_session_token=lambda *a, **k: "SESSION", decode_session_token=None,
        validate_user_session=None, get_user_session_data=None)
    add("utils.security", rate_limit=lambda *a, **k: True, get_client_ip=lambda r: "ip",
        is_valid_email=lambda e: "@" in e, sanitize_input=lambda s: s)
    add("utils.token_verification", verify_id_token=lambda *a, **k: dict(claims),
        extract_user_info=lambda p: {"mail": p["email"], "displayName": "X"}, get_account_ids_from_groups=None)
    add("services.app_users_repo",
        get_app_users_repo=lambda: types.SimpleNamespace(get_or_create_user=lambda e: {"userId": "u"}))
    add("services.saved_columnfilters_repo", get_saved_filters_repo=None)

    async def not_pending(_):
        return False

    # Only some branches have the invitation feature; the stub is harmless elsewhere
    add("services.customer_invitation_service", InvitationNotPending=type("InvitationNotPending", (Exception,), {}),
        get_pending_registration_user=None, is_registration_pending=not_pending)

    def load(name, path):
        spec = importlib.util.spec_from_file_location(name, ROOT / path)
        module = importlib.util.module_from_spec(spec)
        monkeypatch.setitem(sys.modules, name, module)
        spec.loader.exec_module(module)
        return module

    load("utils.account_binding", "utils/account_binding.py")
    api = FastAPI()
    api.include_router(load("session_under_test", "routes/session.py").router, prefix="/api")
    api.include_router(load("users_under_test", "routes/users.py").router, prefix="/api")
    return types.SimpleNamespace(http=TestClient(api), graph=graph, claims=claims)


def login(app, path="/api/auth/session", **claims):
    import jwt
    app.claims.clear()
    app.claims.update(claims)
    return app.http.post(path, json={"idToken": jwt.encode({"aud": "a"}, "k" * 32)})


@pytest.mark.parametrize("oid,email", [
    (VICTIM, "victim@example.com"),
    (OTHER, "other@example.com"),
])
def test_owner_can_log_in(app, oid, email):
    response = login(app, oid=oid, email=email)
    assert response.status_code == 200
    assert "user_session" in response.headers["set-cookie"]


@pytest.mark.parametrize("path", ["/api/auth/session", "/api/onboard"])
@pytest.mark.parametrize("claims", [
    {"oid": FAKE, "email": "victim@example.com"},
    {"oid": OTHER, "email": "victim@example.com"},
    {"email": "victim@example.com"},
    {"oid": "victim@example.com", "email": "victim@example.com"},
    {"oid": FAKE, "email": "brand-new@example.com"},
])
def test_email_alone_is_rejected_and_creates_nothing(app, path, claims):
    response = login(app, path, **claims)
    assert response.status_code == 401
    assert "set-cookie" not in response.headers
    assert set(app.graph.calls) <= {"get_user", "search_user"}


@pytest.mark.parametrize("path", ["/api/auth/session", "/api/onboard"])
def test_two_accounts_sharing_an_email_are_blocked(app, path):
    """Signed in to one account, but the email search finds another: no session, no writes."""
    second = "33333333-3333-4333-8333-333333333333"
    app.graph.users[second] = {"id": second, "mail": "victim@example.com"}
    response = login(app, path, oid=second, email="victim@example.com")
    assert response.status_code == 401
    assert "set-cookie" not in response.headers
    assert set(app.graph.calls) <= {"get_user", "search_user"}


def test_apostrophe_in_email_is_escaped_for_the_search(app, monkeypatch):
    seen = []
    app.graph.users[VICTIM]["mail"] = "o'brien@example.com"

    async def search(email):
        seen.append(email)
        return app.graph.users[VICTIM]

    monkeypatch.setattr(app.graph, "search_user", search)
    assert login(app, oid=VICTIM, email="o'brien@example.com").status_code == 200
    assert seen[0] == "o''brien@example.com"


def test_graph_outage_fails_closed(app):
    app.graph.down = True
    response = login(app, oid=VICTIM, email="victim@example.com")
    assert response.status_code == 503
    assert "set-cookie" not in response.headers


@pytest.mark.parametrize("email", ["victim@example.com", "brand-new@example.com"])
def test_onboard_without_token_is_rejected(app, email):
    response = app.http.post("/api/onboard", json={"user": {"email": email, "name": "X"}})
    assert response.status_code == 401
    assert app.graph.calls == []


def test_onboard_with_owner_token_works(app):
    assert login(app, "/api/onboard", oid=VICTIM, email="victim@example.com").status_code == 200
