"""
Unit tests for utils/integration_auth.py

Tokens are minted locally with a throwaway RSA key; the JWKS lookup is replaced by
a fake that serves the matching public key, so no network access is needed.
"""
from __future__ import annotations

import time
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

import utils.integration_auth as ia
from config.settings import settings

TENANT = "11111111-1111-1111-1111-111111111111"
AUDIENCE = "22222222-2222-2222-2222-222222222222"
BOOMI = "33333333-3333-3333-3333-333333333333"
OTHER_CLIENT = "44444444-4444-4444-4444-444444444444"
ROLE = "ProductMaster.Write"
ISSUER = f"https://login.microsoftonline.com/{TENANT}/v2.0"

_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_ATTACKER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_REAL_GET_JWKS_CLIENT = ia._get_jwks_client  # captured before the autouse fixture patches it


class _FakeJwksClient:
    """Serves the test public key; optionally raises to simulate failures."""

    def __init__(self, error: Exception | None = None):
        self.error = error

    def get_signing_key_from_jwt(self, token):
        if self.error:
            raise self.error
        return SimpleNamespace(key=_KEY.public_key())


@pytest.fixture(autouse=True)
def configured(monkeypatch):
    monkeypatch.setattr(settings, "INTEGRATION_TENANT_ID", TENANT)
    monkeypatch.setattr(settings, "INTEGRATION_API_AUDIENCE", AUDIENCE)
    monkeypatch.setattr(settings, "INTEGRATION_ALLOWED_CLIENT_IDS", f" {BOOMI} , ")
    monkeypatch.setattr(settings, "INTEGRATION_REQUIRED_ROLE", ROLE)
    monkeypatch.setattr(ia, "_get_jwks_client", lambda config: _FakeJwksClient())


def _claims(**overrides):
    now = int(time.time())
    claims = {
        "aud": AUDIENCE,
        "iss": ISSUER,
        "tid": TENANT,
        "azp": BOOMI,
        "azpacr": "1",
        "oid": "55555555-5555-5555-5555-555555555555",
        "roles": [ROLE],
        "iat": now,
        "nbf": now,
        "exp": now + 3600,
        "ver": "2.0",
    }
    for key, value in overrides.items():
        if value is _DROP:
            claims.pop(key, None)
        else:
            claims[key] = value
    return claims


_DROP = object()


def _token(key=_KEY, algorithm="RS256", **overrides):
    return jwt.encode(_claims(**overrides), key, algorithm=algorithm, headers={"kid": "test-kid"})


@pytest.fixture
def client():
    app = FastAPI()

    @app.post("/protected")
    def protected(caller: ia.IntegrationClient = Depends(ia.require_integration_client)):
        return {"client_id": caller.client_id, "roles": list(caller.roles)}

    return TestClient(app)


def _post(client, token=None, scheme="Bearer"):
    headers = {"Authorization": f"{scheme} {token}"} if token is not None else {}
    return client.post("/protected", headers=headers)


# --------------------------------------------------------------------------- success


def test_valid_token_is_accepted(client):
    resp = _post(client, _token())

    assert resp.status_code == 200
    assert resp.json() == {"client_id": BOOMI, "roles": [ROLE]}


def test_allowlist_match_is_case_insensitive(client):
    resp = _post(client, _token(azp=BOOMI.upper()))

    assert resp.status_code == 200


def test_expired_token_within_leeway_is_accepted(client):
    now = int(time.time())
    resp = _post(client, _token(exp=now - 30))

    assert resp.status_code == 200


# --------------------------------------------------------------------------- 401


def test_missing_header_returns_401(client):
    resp = _post(client)

    assert resp.status_code == 401
    assert resp.headers["WWW-Authenticate"] == "Bearer"


def test_non_bearer_scheme_returns_401(client):
    resp = _post(client, "abc", scheme="Basic")

    assert resp.status_code == 401


def test_garbage_token_returns_401(client):
    resp = _post(client, "not-a-jwt")

    assert resp.status_code == 401


@pytest.mark.parametrize(
    "overrides",
    [
        {"aud": "api://some-other-api"},
        {"aud": OTHER_CLIENT},
        {"iss": "https://login.microsoftonline.com/99999999-9999-9999-9999-999999999999/v2.0"},
        {"iss": f"https://sts.windows.net/{TENANT}/"},  # v1 token
        {"tid": "99999999-9999-9999-9999-999999999999"},
        {"exp": int(time.time()) - 3600},
        {"nbf": int(time.time()) + 3600},
        {"scp": "user_impersonation"},
        {"tid": _DROP},
        {"azp": _DROP},
        {"exp": _DROP},
    ],
    ids=[
        "aud-uri", "aud-other-guid", "iss-other-tenant", "iss-v1",
        "tid-mismatch", "expired", "not-yet-valid", "delegated-scp",
        "no-tid", "no-azp", "no-exp",
    ],
)
def test_invalid_claims_return_401(client, overrides):
    resp = _post(client, _token(**overrides))

    assert resp.status_code == 401


def test_token_signed_by_another_key_returns_401(client):
    resp = _post(client, _token(key=_ATTACKER_KEY))

    assert resp.status_code == 401


def test_hs256_token_returns_401(client):
    resp = _post(client, _token(key="a-shared-secret-of-at-least-32-bytes!!", algorithm="HS256"))

    assert resp.status_code == 401


def test_alg_none_token_returns_401(client):
    unsigned = jwt.encode(_claims(), None, algorithm="none")

    resp = _post(client, unsigned)

    assert resp.status_code == 401


def test_unknown_signing_key_returns_401(client, monkeypatch):
    monkeypatch.setattr(
        ia, "_get_jwks_client", lambda config: _FakeJwksClient(jwt.PyJWKClientError("kid not found"))
    )

    resp = _post(client, _token())

    assert resp.status_code == 401


# --------------------------------------------------------------------------- 403


@pytest.mark.parametrize("roles", [[], ["Something.Else"], _DROP, "ProductMaster.Write"])
def test_missing_role_returns_403(client, roles):
    resp = _post(client, _token(roles=roles))

    assert resp.status_code == 403


def test_client_not_in_allowlist_returns_403(client):
    resp = _post(client, _token(azp=OTHER_CLIENT))

    assert resp.status_code == 403


# --------------------------------------------------------------------------- 503


@pytest.mark.parametrize(
    "setting", ["INTEGRATION_TENANT_ID", "INTEGRATION_API_AUDIENCE", "INTEGRATION_ALLOWED_CLIENT_IDS"]
)
def test_unconfigured_returns_503(client, monkeypatch, setting):
    monkeypatch.setattr(settings, setting, None)

    resp = _post(client, _token())

    assert resp.status_code == 503


def test_unreachable_signing_keys_return_503(client, monkeypatch):
    monkeypatch.setattr(
        ia,
        "_get_jwks_client",
        lambda config: _FakeJwksClient(jwt.PyJWKClientConnectionError("timeout")),
    )

    resp = _post(client, _token())

    assert resp.status_code == 503


# --------------------------------------------------------------------------- key source


def test_jwks_url_comes_from_configured_tenant_not_token(monkeypatch):
    monkeypatch.setattr(ia, "_jwks_clients", {})
    config = ia.load_integration_config()

    built = _REAL_GET_JWKS_CLIENT(config)

    assert built.uri == f"https://login.microsoftonline.com/{TENANT}/discovery/v2.0/keys"
    assert _REAL_GET_JWKS_CLIENT(config) is built  # cached per tenant


def test_config_parses_allowlist():
    config = ia.load_integration_config()

    assert config.allowed_client_ids == frozenset({BOOMI.lower()})
    assert config.issuer == ISSUER
