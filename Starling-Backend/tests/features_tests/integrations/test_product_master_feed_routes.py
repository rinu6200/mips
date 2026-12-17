"""
Route tests for POST /api/integrations/product-master (receive-and-acknowledge stage).

Only the agreed envelope is tested; the Product field set is not final yet.
"""
from __future__ import annotations

import json
import time
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

import features.integrations.routes as routes_module
import utils.integration_auth as ia
from application import app
from config.settings import settings

URL = "/api/integrations/product-master"
CALLER = ia.IntegrationClient(client_id="boomi-client", object_id="sp-oid", roles=("ProductMaster.Write",))


def _event(**overrides):
    event = {
        "CorrelationId": "c0ffee00-0000-4000-8000-000000000001",
        "SourceSystem": "Teamcenter",
        "TargetSystem": "Starling",
        "EventType": "ProductMasterChanged",
        "EventTimestamp": "2026-11-24T09:15:00Z",
        "Product": {
            "ProductId": "M10000001",
            "Name": "Example",
            "Attributes": {"Price": 1250},
            "FeatureVersions": [{"FeatureVersionId": "FND001", "Features": []}],
            "Components": [{"ComponentId": "C001"}],
        },
    }
    event.update(overrides)
    return event


@pytest.fixture
def authed_client():
    app.dependency_overrides[ia.require_integration_client] = lambda: CALLER
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(ia.require_integration_client, None)


# --------------------------------------------------------------------------- 202


def test_valid_event_is_accepted(authed_client):
    resp = authed_client.post(URL, json=_event())

    assert resp.status_code == 202
    body = resp.json()
    assert body["status"] == "Accepted"
    assert body["correlationId"] == "c0ffee00-0000-4000-8000-000000000001"
    assert body["productId"] == "M10000001"
    assert body["receivedAt"].endswith("Z")


def test_unknown_fields_are_accepted_while_payload_is_not_final(authed_client):
    event = _event(SomethingNew="x")
    event["Product"]["BrandNewField"] = {"nested": True}

    resp = authed_client.post(URL, json=event)

    assert resp.status_code == 202


def test_optional_envelope_fields_may_be_omitted(authed_client):
    event = _event()
    for key in ("SourceSystem", "TargetSystem", "EventTimestamp"):
        event.pop(key)

    resp = authed_client.post(URL, json=event)

    assert resp.status_code == 202


def test_values_are_trimmed(authed_client):
    resp = authed_client.post(URL, json=_event(CorrelationId="  abc  "))

    assert resp.json()["correlationId"] == "abc"


# --------------------------------------------------------------------------- 400


@pytest.mark.parametrize(
    "overrides, field",
    [
        ({"CorrelationId": ""}, "CorrelationId"),
        ({"CorrelationId": None}, "CorrelationId"),
        ({"EventType": "ProductDeleted"}, "EventType"),
        ({"EventTimestamp": "yesterday"}, "EventTimestamp"),
        ({"Product": {}}, "Product.ProductId"),
        ({"Product": {"ProductId": "   "}}, "Product.ProductId"),
        ({"Product": "M10000001"}, "Product"),
    ],
)
def test_invalid_envelope_returns_400_with_field(authed_client, overrides, field):
    resp = authed_client.post(URL, json=_event(**overrides))

    assert resp.status_code == 400
    body = resp.json()
    assert body["status"] == "Rejected"
    assert field in [err["field"] for err in body["errors"]]


def test_missing_product_returns_400_and_echoes_correlation_id(authed_client):
    event = _event()
    event.pop("Product")

    resp = authed_client.post(URL, json=event)

    assert resp.status_code == 400
    assert resp.json()["correlationId"] == "c0ffee00-0000-4000-8000-000000000001"


def test_invalid_json_returns_400(authed_client):
    resp = authed_client.post(URL, content=b"{not json", headers={"Content-Type": "application/json"})

    assert resp.status_code == 400
    assert resp.json()["errors"][0]["message"] == "Body must be UTF-8 encoded JSON"


def test_non_utf8_body_returns_400(authed_client):
    resp = authed_client.post(URL, content="{}".encode("utf-16"))

    assert resp.status_code == 400


def test_json_array_returns_400(authed_client):
    resp = authed_client.post(URL, json=[_event()])

    assert resp.status_code == 400
    assert resp.json()["errors"][0]["message"] == "Body must be a JSON object"


# --------------------------------------------------------------------------- 413 / 500


def test_oversized_body_returns_413(authed_client, monkeypatch):
    monkeypatch.setattr(routes_module, "MAX_BODY_BYTES", 100)

    resp = authed_client.post(URL, json=_event())

    assert resp.status_code == 413


def test_oversized_body_without_content_length_returns_413(authed_client, monkeypatch):
    monkeypatch.setattr(routes_module, "MAX_BODY_BYTES", 100)

    def chunks():
        yield json.dumps(_event()).encode()

    resp = authed_client.post(URL, content=chunks())

    assert resp.status_code == 413


def test_unexpected_error_returns_500_with_reference(authed_client, monkeypatch):
    def boom(event, caller):
        raise RuntimeError("secret internals")

    monkeypatch.setattr(routes_module, "accept_product_master_event", boom)

    resp = authed_client.post(URL, json=_event())

    assert resp.status_code == 500
    body = resp.json()
    assert body["status"] == "Error"
    assert body["correlationId"] == "c0ffee00-0000-4000-8000-000000000001"
    assert body["reference"]
    assert "secret internals" not in resp.text


# --------------------------------------------------------------------------- real auth wiring


TENANT = "11111111-1111-1111-1111-111111111111"
AUDIENCE = "22222222-2222-2222-2222-222222222222"
BOOMI = "33333333-3333-3333-3333-333333333333"
_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def real_auth_client(monkeypatch):
    monkeypatch.setattr(settings, "INTEGRATION_TENANT_ID", TENANT)
    monkeypatch.setattr(settings, "INTEGRATION_API_AUDIENCE", AUDIENCE)
    monkeypatch.setattr(settings, "INTEGRATION_ALLOWED_CLIENT_IDS", BOOMI)
    monkeypatch.setattr(settings, "INTEGRATION_REQUIRED_ROLE", "ProductMaster.Write")
    fake_jwks = SimpleNamespace(get_signing_key_from_jwt=lambda token: SimpleNamespace(key=_KEY.public_key()))
    monkeypatch.setattr(ia, "_get_jwks_client", lambda config: fake_jwks)
    return TestClient(app)


def _token(**overrides):
    now = int(time.time())
    claims = {
        "aud": AUDIENCE,
        "iss": f"https://login.microsoftonline.com/{TENANT}/v2.0",
        "tid": TENANT,
        "azp": BOOMI,
        "roles": ["ProductMaster.Write"],
        "nbf": now,
        "exp": now + 3600,
    }
    claims.update(overrides)
    return jwt.encode(claims, _KEY, algorithm="RS256", headers={"kid": "k"})


def test_real_auth_accepts_valid_token(real_auth_client):
    resp = real_auth_client.post(URL, json=_event(), headers={"Authorization": f"Bearer {_token()}"})

    assert resp.status_code == 202


def test_real_auth_without_token_returns_401(real_auth_client):
    resp = real_auth_client.post(URL, json=_event())

    assert resp.status_code == 401


def test_session_cookie_is_not_accepted_instead_of_token(real_auth_client):
    real_auth_client.cookies.set("user_session", "anything")

    resp = real_auth_client.post(URL, json=_event())

    assert resp.status_code == 401


def test_auth_runs_before_body_validation(real_auth_client):
    resp = real_auth_client.post(URL, content=b"{not json", headers={"Content-Type": "application/json"})

    assert resp.status_code == 401


def test_wrong_role_returns_403(real_auth_client):
    resp = real_auth_client.post(
        URL, json=_event(), headers={"Authorization": f"Bearer {_token(roles=['Other'])}"}
    )

    assert resp.status_code == 403


def test_unconfigured_returns_503(real_auth_client, monkeypatch):
    monkeypatch.setattr(settings, "INTEGRATION_API_AUDIENCE", None)

    resp = real_auth_client.post(URL, json=_event(), headers={"Authorization": f"Bearer {_token()}"})

    assert resp.status_code == 503
