"""INC1570589: forged tokens must be rejected before any signing key is fetched.

Uses real signatures. App modules are stubbed, so only PyJWT and pytest are needed.
"""
import importlib.util
import json
import pathlib
import sys
import time
import types
from urllib.parse import urlsplit

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

TENANT = "f1eba327-86cb-4f56-a228-6db8e6769887"
OTHER = "d102260f-ee57-4b55-9f78-79a3fb59a37a"
CLIENT = "c6f3b989-c301-4c44-9f8c-991c4e886a6f"
ISSUER = f"https://{TENANT}.ciamlogin.com/{TENANT}/v2.0"
KEYS_URL = f"https://{TENANT}.ciamlogin.com/{TENANT}/discovery/v2.0/keys"
SOURCE = pathlib.Path(__file__).resolve().parents[2] / "utils" / "token_verification.py"

MICROSOFT_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ATTACKER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _jwks(key):
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
    jwk.update(kid="k1", use="sig", alg="RS256")
    return {"keys": [jwk]}


@pytest.fixture
def env(monkeypatch):
    class Logger:
        def __getattr__(self, _):
            return lambda *a, **k: None

    settings = types.SimpleNamespace(
        ENVIRONMENT="production",
        EXTERNAL_AZURE_TENANT_ID=TENANT,
        NEXT_PUBLIC_AZURE_TENANT_ID=OTHER,
        EXTERNAL_AZURE_CLIENT_ID=CLIENT,
    )
    stubs = {
        "config": {},
        "config.settings": {"settings": settings},
        "utils": {},
        "utils.logger": {"logger": Logger()},
        "utils.graph_client": {
            "external_graph_client": None,
            "resolve_graph_client_and_user_for_email": None,
        },
    }
    for name, attrs in stubs.items():
        module = types.ModuleType(name)
        module.__dict__.update(attrs)
        monkeypatch.setitem(sys.modules, name, module)

    spec = importlib.util.spec_from_file_location("token_verification_under_test", SOURCE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    fetched = []

    def fetch(client):
        # Microsoft's hosts serve Microsoft's key. Any other host serves the attacker's key.
        fetched.append(client.uri)
        host = urlsplit(client.uri).hostname or ""
        microsoft = host == "login.microsoftonline.com" or host.endswith(".ciamlogin.com")
        return _jwks(MICROSOFT_KEY if microsoft else ATTACKER_KEY)

    monkeypatch.setattr(jwt.PyJWKClient, "fetch_data", fetch)
    return types.SimpleNamespace(mod=mod, settings=settings, fetched=fetched)


@pytest.fixture(params=["id_token", "access_token"])
def verify(request, env):
    if request.param == "id_token":
        return env.mod.verify_id_token
    return lambda token: env.mod.verify_access_token(token, aud=CLIENT)


def make(key=MICROSOFT_KEY, alg="RS256", drop=(), **over):
    now = int(time.time())
    claims = {
        "iss": ISSUER, "aud": CLIENT, "tid": TENANT, "oid": "o", "sub": "s",
        "iat": now - 5, "nbf": now - 5, "exp": now + 600, "email": "user@example.com",
    }
    claims.update(over)
    for name in drop:
        del claims[name]
    return jwt.encode(claims, key, algorithm=alg, headers={"kid": "k1"})


def test_genuine_token_accepted(env, verify):
    assert verify(make())["email"] == "user@example.com"
    assert env.fetched == [KEYS_URL]


@pytest.mark.parametrize("iss,tid", [
    (f"http://wallclip.me/s/{OTHER}/v2.0", OTHER),
    (f"http://3.19.221.74/s/{TENANT}/v2.0", TENANT),
    (f"https://login.microsoftonline.com/{OTHER}/v2.0", OTHER),
    (f"https://{TENANT}.ciamlogin.com.attacker.example/{TENANT}/v2.0", TENANT),
    (f"https://{TENANT}.ciamlogin.com@attacker.example/{TENANT}/v2.0", TENANT),
    (f"{ISSUER}/", TENANT),
])
def test_untrusted_issuer_rejected_without_fetching_keys(env, verify, iss, tid):
    with pytest.raises(ValueError):
        verify(make(key=ATTACKER_KEY, iss=iss, tid=tid))
    assert env.fetched == []


@pytest.mark.parametrize("iss", [
    f"https://login.microsoftonline.com/{OTHER}/v2.0",
    f"https://{OTHER}.ciamlogin.com/{OTHER}/v2.0",
    f"https://sts.windows.net/{OTHER}/",
])
def test_genuine_microsoft_token_from_another_tenant_rejected(env, verify, iss):
    """Properly signed by Microsoft, but for someone else's tenant."""
    with pytest.raises(ValueError):
        verify(make(iss=iss, tid=OTHER))
    assert env.fetched == []


def test_trusted_issuer_with_attacker_signature_rejected(verify):
    with pytest.raises(ValueError):
        verify(make(key=ATTACKER_KEY))


@pytest.mark.parametrize("alg,key", [("none", None), ("HS256", "x" * 64)])
def test_other_algorithms_rejected(verify, alg, key):
    with pytest.raises(ValueError):
        verify(make(key=key, alg=alg))


@pytest.mark.parametrize("over", [
    {"aud": "another-app"},
    {"tid": OTHER},
    {"exp": int(time.time()) - 3600},
    {"nbf": int(time.time()) + 3600},
])
def test_wrong_claims_rejected(verify, over):
    with pytest.raises(ValueError):
        verify(make(**over))


@pytest.mark.parametrize("claim", ["iss", "aud", "tid", "exp", "nbf"])
def test_missing_claims_rejected(verify, claim):
    with pytest.raises(ValueError):
        verify(make(drop=[claim]))


@pytest.mark.parametrize("iss", [
    f"https://login.microsoftonline.com/{TENANT}/v2.0",
    f"https://sts.windows.net/{TENANT}/",
])
def test_access_token_accepts_our_tenants_other_issuer_formats(env, iss):
    assert env.mod.verify_access_token(make(iss=iss), aud=CLIENT)["tid"] == TENANT
    assert env.fetched == [f"https://login.microsoftonline.com/{TENANT}/discovery/v2.0/keys"]


def test_missing_tenant_config_fails_closed(env, verify):
    env.settings.EXTERNAL_AZURE_TENANT_ID = None
    with pytest.raises(ValueError):
        verify(make())
    assert env.fetched == []
