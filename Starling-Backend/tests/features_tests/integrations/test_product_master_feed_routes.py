"""
Route tests for POST /api/integrations/product-master.

The payloads follow Teamcenter's "Teamcenter to Starling payload" document (2026-12-17).
The table write is faked here; see tests/services/test_product_repo.py for the write itself.
"""
from __future__ import annotations

import json
import time
from types import SimpleNamespace
from unittest.mock import MagicMock

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

import features.integrations.routes as routes_module
import features.integrations.services.product_master_feed_service as feed_service
import utils.integration_auth as ia
from application import app
from config.settings import settings
from features.integrations.schemas import TeamcenterProduct
from features.integrations.services.product_master_mapping import (
    NEW_COMPONENT_DEFAULTS,
    NEW_FEATURE_DEFAULTS,
    NEW_PRODUCT_DEFAULTS,
    unsaved_fields,
)

URL = "/api/integrations/product-master"
CALLER = ia.IntegrationClient(client_id="boomi-client", object_id="sp-oid", roles=("ProductMaster.Write",))


def _component(**overrides):
    component = {
        "ProductID": "M10000102",
        "ISCComponentID": "M10000102-L",
        "ISCComponentName": "Example LIC",
        "ISCLicenseType": "License",
        "LastDateModified": "2026-12-17T08:36:14Z",
    }
    component.update(overrides)
    return component


COMPONENTS = [_component()]
def _feature_version(**overrides):
    version = {
        "ProductID": "M10000102",
        "FeatureVersionID": "F10000017",
        "FeatureVersionRevID": "01",
        "FeatureVersionName": "Isc_Feature_Version_09_12_01",
        "Features": [{"FeaturesName": "Feature_09_12_02", "Quantity": "2"}],
    }
    version.update(overrides)
    return version


FEATURE_VERSIONS = [_feature_version()]


def _product(**overrides):
    product = {
        "ProductID": "M10000102",
        "RevID": "01",
        "ObjectName": "F300A0uy_098",
        "LastStatus": "Arm0Released",
        "ECCN": "3D991",
        "CreationDate": "2026-12-07T10:06:36Z",
        "LastModDate": "2026-12-17T08:36:14Z",
        "BaseAddOn": "Base Product",
        "LastModUser": "kkarthi1",
        "Price": "12345.000000",
        "Currency": "",
        "ProductType": "IP",
        "LCAStatus": "Working status",
        "LCAReason": "LCA reason",
        "LCAEndDate": "",
        "ValuePoolCls": "",
        "SalesAppr": "Sales Approval Req`d",
        "SalesStatus": "General Availability (GA)",
        "SalesInstruction": "This is sales instruction 1.",
        "ASILCompliant": "ASIL Random D",
        "CountryofOrigin": "",
        "UnitGroup": "",
        "DefaultUnit": "",
        "ProductFamily": "ARC-V Family",
        "ProductCategory": "ARC-V",
        "BusinessUnit": "IP",
        "DomainName": "MIPS",
    }
    product.update(overrides)
    return product


def _event(**overrides):
    request = {
        "ExternalSource": "Teamcenter",
        "TargetSystem": "Starling",
        "Time": "2026-12-17T10:32:28Z",
        "Product": _product(),
        "Components": COMPONENTS,
        "FeatureVersions": FEATURE_VERSIONS,
    }
    request.update(overrides)
    return {"Request": request}


@pytest.fixture(autouse=True)
def repo(monkeypatch):
    """Stands in for the Product Master table, so no test can reach DynamoDB."""
    fake = MagicMock()
    fake.apply_feed_update.return_value = "Updated"
    monkeypatch.setattr(feed_service, "_master_repo", lambda: fake)
    return fake


@pytest.fixture(autouse=True)
def bom(monkeypatch):
    """Stands in for the BOM table."""
    fake = MagicMock()
    fake.apply_feed_update.return_value = "Updated"
    monkeypatch.setattr(feed_service, "_bom_repo", lambda: fake)
    return fake


@pytest.fixture(autouse=True)
def bof(monkeypatch):
    """Stands in for the BOF table."""
    fake = MagicMock()
    fake.apply_feed_update.return_value = "Updated"
    monkeypatch.setattr(feed_service, "_bof_repo", lambda: fake)
    return fake


@pytest.fixture
def authed_client():
    app.dependency_overrides[ia.require_integration_client] = lambda: CALLER
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(ia.require_integration_client, None)


# --------------------------------------------------------------------------- product saved


@pytest.mark.parametrize("outcome", ["Created", "Updated", "Ignored"])
def test_product_message_returns_200_with_outcome(authed_client, repo, outcome):
    repo.apply_feed_update.return_value = outcome

    resp = authed_client.post(URL, json=_event(Components=[], FeatureVersions=[]))

    assert resp.status_code == 200
    body = resp.json()
    assert set(body) == {"status", "message", "errors"}
    assert body["status"] == outcome
    assert body["message"] == feed_service._PRODUCT_MESSAGES[outcome]
    assert body["errors"] == []


def test_full_message_reports_product_components_and_features(authed_client):
    resp = authed_client.post(URL, json=_event())

    assert resp.json()["message"] == (
        "Product updated. Components: 0 created, 1 updated, 0 ignored. "
        "Features: 0 created, 1 updated, 0 ignored."
    )


def test_unmapped_fields_with_values_are_reported_for_logging():
    product = TeamcenterProduct.model_validate(_product())

    assert unsaved_fields(product) == ["DomainName", "LCAStatus", "LastStatus", "RevID"]


def test_product_fields_are_mapped_and_empty_ones_left_out(authed_client, repo):
    authed_client.post(URL, json=_event())

    call = repo.apply_feed_update.call_args.kwargs
    assert call["product_id"] == "M10000102"
    assert call["message_time"] == "2026-12-17T10:32:28"
    assert call["columns"] == {
        "Name": "F300A0uy_098",
        "ExportControl_ECCN": "3D991",
        "Created": "2026-12-07T10:06:36",
        "Modified": "2026-12-17T08:36:14",
        "Modified By": "kkarthi1",
        "Base_Add-on": "Base Product",
        "Price": "12345",
        "ProductType": "IP",
        "LCAReason": "LCA reason",
        "SalesApproval": "Sales Approval Req'd",
        "SalesStatus": "General Availability (GA)",
        "SalesInstructions": "This is sales instruction 1.",
        "IP_ASILCompliant": "ASIL Random D",
        "Family": "ARC-V Family",
        "Line": "ARC-V",
        "MIPS_Business_Unit": "IP",
    }


def test_null_and_missing_fields_are_left_out(authed_client, repo):
    product = _product(ECCN=None)
    del product["Price"]

    assert authed_client.post(URL, json=_event(Product=product)).status_code == 200

    columns = repo.apply_feed_update.call_args.kwargs["columns"]
    assert "ExportControl_ECCN" not in columns
    assert "Price" not in columns


@pytest.mark.parametrize(
    "field, sent, column, stored",
    [
        ("Price", "0.010000", "Price", "0.01"),
        ("Price", "100", "Price", "100"),
        ("Price", 1250, "Price", "1250"),
        ("Price", "0.000000", "Price", "0"),
        ("LCAEndDate", "2027-06-30T00:00:00Z", "LCAEndDate", "6/30/2027"),
        ("LastModDate", "2026-12-17T10:00:00Z", "Modified", "2026-12-17T10:00:00"),
        ("LastModDate", "2026-12-17T10:00:00+02:00", "Modified", "2026-12-17T08:00:00"),
        ("CreationDate", "2026-12-17T10:00:00.123Z", "Created", "2026-12-17T10:00:00"),
    ],
)
def test_values_are_stored_in_the_table_format(authed_client, repo, field, sent, column, stored):
    authed_client.post(URL, json=_event(Product=_product(**{field: sent})))

    assert repo.apply_feed_update.call_args.kwargs["columns"][column] == stored


def test_product_only_message_with_blank_price(authed_client, repo):
    event = _event(Product=_product(Price=""), Components=[], FeatureVersions=[])

    resp = authed_client.post(URL, json=event)

    assert resp.json()["message"] == "Product updated."
    assert repo.apply_feed_update.call_args.kwargs["message_time"] == "2026-12-17T10:32:28"
    assert "Price" not in repo.apply_feed_update.call_args.kwargs["columns"]


def test_new_product_defaults_cover_every_column_the_page_shows():
    assert len(NEW_PRODUCT_DEFAULTS) == 49  # 50 columns less the ProductId key
    assert NEW_PRODUCT_DEFAULTS["IsDeleted"] == "N"
    assert NEW_PRODUCT_DEFAULTS["Lifecycle"] == ""


@pytest.mark.parametrize("sent", [None, "TC-123"])
def test_correlation_id_if_still_sent_is_ignored(authed_client, repo, sent):
    resp = authed_client.post(URL, json=_event(CorrelationId=sent))

    assert resp.status_code == 200
    assert set(resp.json()) == {"status", "message", "errors"}
    repo.apply_feed_update.assert_called_once()


# --------------------------------------------------------------------------- 202, nothing saved


@pytest.mark.parametrize("features", [[], None])
def test_feature_versions_without_features_are_acknowledged_only(authed_client, repo, bom, bof, features):
    event = _event(Product={}, Components=[], FeatureVersions=[_feature_version(Features=features)])

    resp = authed_client.post(URL, json=event)

    assert resp.status_code == 202
    assert resp.json() == {"status": "Accepted", "message": "Received. No data was changed.", "errors": []}
    repo.apply_feed_update.assert_not_called()
    bom.apply_feed_update.assert_not_called()
    bof.apply_feed_update.assert_not_called()


# --------------------------------------------------------------------------- features saved


@pytest.mark.parametrize("sections", [{"Product": {}, "Components": []}, {"Product": None, "Components": None}])
def test_feature_versions_only_message_writes_one_bof_row_per_feature(authed_client, repo, bom, bof, sections):
    versions = [
        _feature_version(Features=[
            {"FeaturesName": "Feature_A", "Quantity": "2"},
            {"FeaturesName": "Feature_B", "Quantity": ""},
        ]),
        _feature_version(FeatureVersionName="", Features=[{"FeaturesName": "Feature_C", "Quantity": 0}]),
    ]
    bof.apply_feed_update.side_effect = ["Created", "Created", "Created"]

    resp = authed_client.post(URL, json=_event(FeatureVersions=versions, **sections))

    assert resp.status_code == 200
    assert resp.json() == {
        "status": "Created",
        "message": "Features: 3 created, 0 updated, 0 ignored.",
        "errors": [],
    }
    repo.apply_feed_update.assert_not_called()
    bom.apply_feed_update.assert_not_called()
    a, b, c = (call.kwargs for call in bof.apply_feed_update.call_args_list)
    assert a == {
        "material": "M10000102",
        "feature_name": "Feature_A",
        "columns": {"Version_Description": "Isc_Feature_Version_09_12_01", "Qty": 2},
        "defaults": NEW_FEATURE_DEFAULTS,
        "message_time": "2026-12-17T10:32:28",
    }
    # A blank quantity is left out, so an existing row keeps its Qty; 0 is a real value.
    assert b["columns"] == {"Version_Description": "Isc_Feature_Version_09_12_01"}
    assert c["columns"] == {"Qty": 0}


def test_new_feature_rows_are_blank_for_everything_teamcenter_does_not_send():
    assert "Qty" not in NEW_FEATURE_DEFAULTS
    assert len(NEW_FEATURE_DEFAULTS) == 15  # 18 columns less Material, Feature_Name and Qty
    assert set(NEW_FEATURE_DEFAULTS.values()) == {""}
    assert NEW_FEATURE_DEFAULTS["IsDeleted"] == ""
    assert NEW_FEATURE_DEFAULTS["Primary_Daemon"] == ""


def test_feature_version_ids_are_not_saved_but_reported_for_logging():
    from features.integrations.schemas import TeamcenterFeatureVersion

    version = TeamcenterFeatureVersion.model_validate(_feature_version())

    assert unsaved_fields(version) == ["FeatureVersionID", "FeatureVersionRevID"]


def test_same_feature_under_different_products_is_allowed(authed_client, bof):
    versions = [_feature_version(), _feature_version(ProductID="M10000999")]

    resp = authed_client.post(URL, json=_event(FeatureVersions=versions))

    assert resp.status_code == 200
    assert bof.apply_feed_update.call_count == 2


def test_duplicate_feature_for_one_product_returns_400_and_saves_nothing(authed_client, repo, bom, bof):
    versions = [
        _feature_version(),
        _feature_version(FeatureVersionID="F2", Features=[{"FeaturesName": "Other"}, {"FeaturesName": "Feature_09_12_02"}]),
    ]

    resp = authed_client.post(URL, json=_event(FeatureVersions=versions))

    assert resp.status_code == 400
    [error] = resp.json()["errors"]
    assert error["field"] == "Request.FeatureVersions"
    assert (
        "features 0.Features.0 and 1.Features.1 have the same ProductID M10000102 "
        "and FeaturesName Feature_09_12_02"
    ) in error["message"]
    repo.apply_feed_update.assert_not_called()
    bom.apply_feed_update.assert_not_called()
    bof.apply_feed_update.assert_not_called()


def test_failed_feature_write_returns_500(authed_client, bof):
    bof.apply_feed_update.side_effect = RuntimeError("secret internals")

    resp = authed_client.post(URL, json=_event())

    assert resp.status_code == 500
    assert "secret internals" not in resp.text


# --------------------------------------------------------------------------- components saved


def test_components_only_message_writes_one_bom_row_each(authed_client, repo, bom):
    second = _component(ISCComponentID="M10000102-M", ISCComponentName="", LastDateModified=None)
    bom.apply_feed_update.side_effect = ["Created", "Updated"]

    resp = authed_client.post(
        URL, json=_event(Product={}, Components=[_component(), second], FeatureVersions=[])
    )

    assert resp.status_code == 200
    assert resp.json() == {
        "status": "Updated",
        "message": "Components: 1 created, 1 updated, 0 ignored.",
        "errors": [],
    }
    repo.apply_feed_update.assert_not_called()
    first_call, second_call = (call.kwargs for call in bom.apply_feed_update.call_args_list)
    assert first_call == {
        "parent_product_id": "M10000102",
        "component_product_id": "M10000102-L",
        "columns": {"ComponentDescription": "Example LIC", "Modified": "2026-12-17T08:36:14"},
        "defaults": NEW_COMPONENT_DEFAULTS,
        "message_time": "2026-12-17T10:32:28",
    }
    # Empty or missing values are left out, so an existing row keeps what it has.
    assert second_call["component_product_id"] == "M10000102-M"
    assert second_call["columns"] == {}


def test_license_type_is_not_saved_but_reported_for_logging():
    from features.integrations.schemas import TeamcenterComponent

    component = TeamcenterComponent.model_validate(_component())

    assert unsaved_fields(component) == ["ISCLicenseType"]


def test_new_component_rows_get_no_quantity_until_teamcenter_sends_one():
    assert "ComponentProductQty" not in NEW_COMPONENT_DEFAULTS
    assert NEW_COMPONENT_DEFAULTS == {
        "ComponentDescription": "",
        "Modified": "",
        "Item_Number": "",
        "RecStatus": "Active",
        "IsDeleted": "N",
    }


def test_same_component_id_under_different_products_is_allowed(authed_client, bom):
    components = [_component(), _component(ProductID="M10000999")]

    resp = authed_client.post(URL, json=_event(Product={}, Components=components))

    assert resp.status_code == 200
    assert bom.apply_feed_update.call_count == 2


def test_duplicate_component_for_one_product_returns_400_and_saves_nothing(authed_client, repo, bom):
    components = [_component(), _component(ISCComponentID="X"), _component(ISCComponentName="Other name")]

    resp = authed_client.post(URL, json=_event(Components=components))

    assert resp.status_code == 400
    [error] = resp.json()["errors"]
    assert error["field"] == "Request.Components"
    assert "rows 0 and 2 have the same ProductID M10000102 and ISCComponentID M10000102-L" in error["message"]
    repo.apply_feed_update.assert_not_called()
    bom.apply_feed_update.assert_not_called()


@pytest.mark.parametrize(
    "outcomes, status",
    [
        ([], "Accepted"),
        (["Created"], "Created"),
        (["Created", "Created"], "Created"),
        (["Ignored", "Ignored"], "Ignored"),
        (["Updated"], "Updated"),
        (["Created", "Updated"], "Updated"),
        (["Created", "Ignored"], "Updated"),
    ],
)
def test_overall_status_of_a_message(outcomes, status):
    assert feed_service._overall_status(outcomes) == status


# --------------------------------------------------------------------------- 400


@pytest.mark.parametrize(
    "overrides, field",
    [
        ({"Time": None}, "Request.Time"),
        ({"Time": "yesterday"}, "Request.Time"),
        ({"Product": "M10000102"}, "Request.Product"),
        ({"Product": {"ObjectName": "No ID"}}, "Request.Product.ProductID"),
        ({"Product": _product(ProductID="   ")}, "Request.Product.ProductID"),
        ({"Product": _product(ObjectName="")}, "Request.Product.ObjectName"),
        ({"Product": _product(Price="12,345")}, "Request.Product.Price"),
        ({"Product": _product(Price="-1")}, "Request.Product.Price"),
        ({"Product": _product(Price="NaN")}, "Request.Product.Price"),
        ({"Time": "2026.12.17 10:32:28"}, "Request.Time"),
        ({"Time": "2026-12-17T10:32:28"}, "Request.Time"),
        ({"Time": "2026-12-17"}, "Request.Time"),
        ({"Product": _product(LastModDate="17/12/2026")}, "Request.Product.LastModDate"),
        ({"Product": _product(CreationDate="2026.12.07 10:06:36")}, "Request.Product.CreationDate"),
        ({"Product": _product(LCAEndDate="2027-06-30")}, "Request.Product.LCAEndDate"),
        ({"Product": _product(LCAEndDate="soon")}, "Request.Product.LCAEndDate"),
        ({"Product": _product(ECCN={"code": "3D991"})}, "Request.Product.ECCN"),
        ({"Components": "x"}, "Request.Components"),
        ({"Components": [_component(ISCComponentID="")]}, "Request.Components.0.ISCComponentID"),
        ({"Components": [{"ISCComponentID": "X"}]}, "Request.Components.0.ProductID"),
        ({"Components": [_component(LastDateModified="2026.12.17 08:36:14")]}, "Request.Components.0.LastDateModified"),
        ({"FeatureVersions": "x"}, "Request.FeatureVersions"),
        ({"FeatureVersions": [{"Features": []}]}, "Request.FeatureVersions.0.ProductID"),
        ({"FeatureVersions": [_feature_version(Features=[{"FeaturesName": ""}])]}, "Request.FeatureVersions.0.Features.0.FeaturesName"),
        ({"FeatureVersions": [_feature_version(Features=[{"FeaturesName": "F", "Quantity": "2.5"}])]}, "Request.FeatureVersions.0.Features.0.Quantity"),
        ({"FeatureVersions": [_feature_version(Features=[{"FeaturesName": "F", "Quantity": "-1"}])]}, "Request.FeatureVersions.0.Features.0.Quantity"),
        ({"FeatureVersions": [_feature_version(Features=[{"FeaturesName": "F", "Quantity": "two"}])]}, "Request.FeatureVersions.0.Features.0.Quantity"),
        ({"Product": {}, "Components": [], "FeatureVersions": []}, "Request"),
    ],
)
def test_invalid_message_returns_400_and_saves_nothing(authed_client, repo, overrides, field):
    resp = authed_client.post(URL, json=_event(**overrides))

    assert resp.status_code == 400
    body = resp.json()
    assert body["status"] == "Rejected"
    assert body["message"] == "The message failed validation. No data was changed."
    assert field in [err["field"] for err in body["errors"]]
    repo.apply_feed_update.assert_not_called()


def test_old_structure_without_request_wrapper_returns_400(authed_client, repo):
    resp = authed_client.post(URL, json=_event()["Request"])

    assert resp.status_code == 400
    assert [err["field"] for err in resp.json()["errors"]] == ["Request"]
    repo.apply_feed_update.assert_not_called()


def test_invalid_json_returns_400(authed_client):
    resp = authed_client.post(URL, content=b"{not json", headers={"Content-Type": "application/json"})

    assert resp.status_code == 400
    assert resp.json() == {"status": "Rejected", "message": "Body must be UTF-8 encoded JSON.", "errors": []}


def test_non_utf8_body_returns_400(authed_client):
    resp = authed_client.post(URL, content="{}".encode("utf-16"))

    assert resp.status_code == 400


def test_json_array_returns_400(authed_client):
    resp = authed_client.post(URL, json=[_event()])

    assert resp.status_code == 400
    assert resp.json() == {"status": "Rejected", "message": "Body must be a JSON object.", "errors": []}


# --------------------------------------------------------------------------- 413 / 500


def test_oversized_body_returns_413(authed_client, monkeypatch):
    monkeypatch.setattr(routes_module, "MAX_BODY_BYTES", 100)

    resp = authed_client.post(URL, json=_event())

    assert resp.status_code == 413
    assert resp.json() == {"status": "Rejected", "message": "Payload too large. The limit is 1 MB.", "errors": []}


def test_oversized_body_without_content_length_returns_413(authed_client, monkeypatch):
    monkeypatch.setattr(routes_module, "MAX_BODY_BYTES", 100)

    def chunks():
        yield json.dumps(_event()).encode()

    resp = authed_client.post(URL, content=chunks())

    assert resp.status_code == 413
    assert resp.json() == {"status": "Rejected", "message": "Payload too large. The limit is 1 MB.", "errors": []}


def test_failed_write_returns_500_with_reference(authed_client, repo):
    repo.apply_feed_update.side_effect = RuntimeError("secret internals")

    resp = authed_client.post(URL, json=_event())

    assert resp.status_code == 500
    body = resp.json()
    assert set(body) == {"status", "message", "errors"}
    assert body["status"] == "Error"
    assert body["message"].startswith("Unexpected error. Quote reference ")
    assert "secret internals" not in resp.text


def test_failed_component_write_returns_500(authed_client, bom):
    bom.apply_feed_update.side_effect = RuntimeError("secret internals")

    resp = authed_client.post(URL, json=_event())

    assert resp.status_code == 500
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

    assert resp.status_code == 200


def test_real_auth_without_token_returns_401(real_auth_client):
    resp = real_auth_client.post(URL, json=_event())

    assert resp.status_code == 401
    assert resp.headers["www-authenticate"] == "Bearer"
    assert resp.json() == {"status": "Rejected", "message": "Invalid or missing access token", "errors": []}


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
    assert resp.json() == {
        "status": "Rejected",
        "message": "Caller is not allowed to use this endpoint",
        "errors": [],
    }


def test_unconfigured_returns_503(real_auth_client, monkeypatch):
    monkeypatch.setattr(settings, "INTEGRATION_API_AUDIENCE", None)

    resp = real_auth_client.post(URL, json=_event(), headers={"Authorization": f"Bearer {_token()}"})

    assert resp.status_code == 503
    assert resp.json() == {
        "status": "Error",
        "message": "Integration authentication is unavailable",
        "errors": [],
    }


# --------------------------------------------------------------------------- same shape for routing errors


def test_unknown_integration_url_returns_404_in_standard_shape():
    resp = TestClient(app).post("/api/integrations/product-masterr", json=_event())

    assert resp.status_code == 404
    assert resp.json() == {"status": "Rejected", "message": "Not Found", "errors": []}


def test_wrong_method_returns_405_in_standard_shape():
    resp = TestClient(app).get(URL)

    assert resp.status_code == 405
    assert resp.json() == {"status": "Rejected", "message": "Method Not Allowed", "errors": []}


def test_other_endpoints_keep_the_default_error_shape():
    resp = TestClient(app).get("/api/no-such-endpoint")

    assert resp.status_code == 404
    assert resp.json() == {"detail": "Not Found"}
