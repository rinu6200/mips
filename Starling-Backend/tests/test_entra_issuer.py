"""Issuer and signing-key checks for Entra access tokens."""

import time
from unittest.mock import patch

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from utils import token_verification
from utils.token_verification import parse_entra_issuer, verify_access_token

_TENANT = "f1eba327-86cb-4f56-a228-6db8e6769887"
_OTHER_TENANT = "11111111-2222-3333-4444-555555555555"
_AUDIENCE = "api-client-id"


def test_parse_entra_issuer_builds_jwks_from_trusted_hosts():
    workforce = parse_entra_issuer(f"https://login.microsoftonline.com/{_TENANT}/v2.0")
    assert workforce.tenant_id == _TENANT
    assert workforce.jwks_uri == (
        f"https://login.microsoftonline.com/{_TENANT}/discovery/v2.0/keys"
    )

    ciam = parse_entra_issuer(f"https://starlingext.ciamlogin.com/{_TENANT}/v2.0")
    assert ciam.jwks_uri == (
        f"https://starlingext.ciamlogin.com/{_TENANT}/discovery/v2.0/keys"
    )

    v1 = parse_entra_issuer(f"https://sts.windows.net/{_TENANT}/")
    assert v1.tenant_id == _TENANT
    assert v1.jwks_uri == (
        f"https://login.microsoftonline.com/{_TENANT}/discovery/v2.0/keys"
    )


@pytest.mark.parametrize(
    "issuer",
    [
        "https://evil.example/v2.0",
        f"https://evil.example/{_TENANT}/v2.0",
        f"https://login.microsoftonline.com.{_TENANT}.evil.example/{_TENANT}/v2.0",
        f"https://login.microsoftonline.com.evil.example/{_TENANT}/v2.0",
        f"https://notlogin.microsoftonline.com/{_TENANT}/v2.0",
        f"https://foo.bar.ciamlogin.com/{_TENANT}/v2.0",
        f"https://evil.ciamlogin.com.attacker.example/{_TENANT}/v2.0",
        f"https://user:pass@login.microsoftonline.com/{_TENANT}/v2.0",
        f"https://login.microsoftonline.com/{_TENANT}/v2.0?x=1",
        f"https://login.microsoftonline.com/{_TENANT}/v2.0/extra",
        f"http://login.microsoftonline.com/{_TENANT}/v2.0",
        "https://login.microsoftonline.com/common/v2.0",
    ],
)
def test_parse_entra_issuer_rejects_untrusted_authorities(issuer: str):
    with pytest.raises(ValueError, match="trusted Entra authority"):
        parse_entra_issuer(issuer)


def _token(issuer: str, tenant_id: str, audience: str = _AUDIENCE) -> str:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    payload = {
        "iss": issuer,
        "tid": tenant_id,
        "aud": audience,
        "idtyp": "app",
        "roles": ["App-API-Access"],
        "nbf": int(time.time()),
        "exp": int(time.time()) + 3600,
    }
    encoded = jwt.encode(payload, private_key, algorithm="RS256")
    return encoded, private_key.public_key()


class _SigningKey:
    def __init__(self, key):
        self.key = key


class _JwksClient:
    def __init__(self, uri: str, cache_keys: bool = True):
        self.uri = uri

    def get_signing_key_from_jwt(self, token: str):
        return _SigningKey(self.public_key)


def test_verify_access_token_accepts_configured_tenant(monkeypatch: pytest.MonkeyPatch):
    issuer = f"https://{_TENANT}.ciamlogin.com/{_TENANT}/v2.0"
    token, public_key = _token(issuer, _TENANT)
    monkeypatch.setattr(token_verification.settings, "EXTERNAL_AZURE_TENANT_ID", _TENANT)
    monkeypatch.setattr(token_verification.settings, "NEXT_PUBLIC_AZURE_TENANT_ID", None)
    token_verification.jwks_clients.clear()
    created: list[str] = []

    class _RecordingClient(_JwksClient):
        def __init__(self, uri: str, cache_keys: bool = True):
            super().__init__(uri, cache_keys)
            created.append(uri)

    _RecordingClient.public_key = public_key
    with patch.object(token_verification, "PyJWKClient", _RecordingClient):
        payload = verify_access_token(token, _AUDIENCE)

    assert payload["iss"] == issuer
    assert created == [f"https://{_TENANT}.ciamlogin.com/{_TENANT}/discovery/v2.0/keys"]


def test_verify_access_token_rejects_attacker_jwks_host(monkeypatch: pytest.MonkeyPatch):
    issuer = f"https://evil.example/{_TENANT}/v2.0"
    token, _public_key = _token(issuer, _TENANT)
    monkeypatch.setattr(token_verification.settings, "EXTERNAL_AZURE_TENANT_ID", _TENANT)
    token_verification.jwks_clients.clear()

    def _forbid(*_args, **_kwargs):
        raise AssertionError("JWKS client must not be created for an untrusted issuer")

    with patch.object(token_verification, "PyJWKClient", _forbid):
        with pytest.raises(ValueError, match="Untrusted token issuer"):
            verify_access_token(token, _AUDIENCE)


def test_verify_access_token_rejects_other_entra_tenant(monkeypatch: pytest.MonkeyPatch):
    issuer = f"https://login.microsoftonline.com/{_OTHER_TENANT}/v2.0"
    token, _public_key = _token(issuer, _OTHER_TENANT)
    monkeypatch.setattr(token_verification.settings, "EXTERNAL_AZURE_TENANT_ID", _TENANT)
    monkeypatch.setattr(token_verification.settings, "NEXT_PUBLIC_AZURE_TENANT_ID", None)
    token_verification.jwks_clients.clear()

    def _forbid(*_args, **_kwargs):
        raise AssertionError("JWKS client must not be created for an unsupported tenant")

    with patch.object(token_verification, "PyJWKClient", _forbid):
        with pytest.raises(ValueError, match="Untrusted token issuer"):
            verify_access_token(token, _AUDIENCE)


def test_verify_access_token_rejects_tid_that_disagrees_with_issuer(
    monkeypatch: pytest.MonkeyPatch,
):
    issuer = f"https://login.microsoftonline.com/{_TENANT}/v2.0"
    token, public_key = _token(issuer, _OTHER_TENANT)
    monkeypatch.setattr(token_verification.settings, "EXTERNAL_AZURE_TENANT_ID", _TENANT)
    token_verification.jwks_clients.clear()

    class _SignedClient(_JwksClient):
        pass

    # The tenant is checked on the verified payload, so the signature must be valid here.
    _SignedClient.public_key = public_key
    with patch.object(token_verification, "PyJWKClient", _SignedClient):
        with pytest.raises(ValueError, match="Untrusted token tenant"):
            verify_access_token(token, _AUDIENCE)
