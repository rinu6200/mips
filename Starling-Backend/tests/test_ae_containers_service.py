"""Unit tests for AeContainersService published-container listing."""

from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from ae_containers.schemas import AeContainerCreateRequest, AeContainerUpdateRequest
from ae_containers.service import AeContainersService
from configurator.ip_names import IpNamesRegistry


def _item(
    ip_id: str,
    version: str,
    *,
    status: str = "PUBLISHED",
    published_at: str | None = None,
    updated_at: str = "2026-01-01T00:00:00.000Z",
) -> dict:
    return {
        "PK": f"PRODUCT#{ip_id}",
        "SK": f"IMAGE_VERSION#{version}",
        "productId": ip_id,
        "imageVersion": version,
        "imageName": f"{ip_id}-img",
        "status": status,
        "publishedAt": published_at,
        "updatedAt": updated_at,
        "availableRegions": ["us-west-2"],
    }


@pytest.fixture
def ip_names() -> IpNamesRegistry:
    registry = MagicMock(spec=IpNamesRegistry)
    snap = MagicMock()
    snap.get_by_id.return_value = None
    registry.snapshot.return_value = snap
    return registry


def test_list_published_returns_all_versions_newest_first(ip_names: IpNamesRegistry):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        side_effect=lambda ip_id: {
            "ip2401": [
                _item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z"),
                _item("ip2401", "2.0.0", published_at="2026-03-01T00:00:00.000Z"),
                _item("ip2401", "0.9.0", status="DRAFT", published_at="2026-04-01T00:00:00.000Z"),
            ],
            "ip8527": [
                _item("ip8527", "3.0.0", published_at="2026-02-01T00:00:00.000Z"),
            ],
        }[ip_id]
    )

    out = svc.list_published(frozenset({"ip2401", "ip8527"}))
    assert [c.version for c in out] == ["2.0.0", "3.0.0", "1.0.0"]
    assert all(c.status == "PUBLISHED" for c in out)


def test_list_published_respects_max_results_by_ip(ip_names: IpNamesRegistry):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        side_effect=lambda ip_id: {
            "ip2401": [
                _item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z"),
                _item("ip2401", "2.0.0", published_at="2026-03-01T00:00:00.000Z"),
                _item("ip2401", "2.1.0", published_at="2026-04-01T00:00:00.000Z"),
            ],
            "ip8527": [
                _item("ip8527", "3.0.0", published_at="2026-02-01T00:00:00.000Z"),
                _item("ip8527", "3.1.0", published_at="2026-02-15T00:00:00.000Z"),
                _item("ip8527", "3.2.0", published_at="2026-05-01T00:00:00.000Z"),
            ],
        }[ip_id]
    )
    out = svc.list_published(frozenset({"ip2401", "ip8527"}), max_results_by_ip=2)
    assert [(c.ipId, c.version) for c in out] == [
        ("ip8527", "3.2.0"),
        ("ip2401", "2.1.0"),
        ("ip2401", "2.0.0"),
        ("ip8527", "3.1.0"),
    ]


def test_get_published_returns_all_for_ip(ip_names: IpNamesRegistry):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        return_value=[
            _item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z"),
            _item("ip2401", "2.0.0", published_at="2026-03-01T00:00:00.000Z"),
        ]
    )
    out = svc.get_published("ip2401", frozenset({"ip2401"}))
    assert [c.version for c in out] == ["2.0.0", "1.0.0"]


def test_get_published_max_results_by_ip_and_404(ip_names: IpNamesRegistry):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        return_value=[
            _item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z"),
            _item("ip2401", "2.0.0", published_at="2026-03-01T00:00:00.000Z"),
        ]
    )
    limited = svc.get_published("ip2401", frozenset({"ip2401"}), max_results_by_ip=1)
    assert [c.version for c in limited] == ["2.0.0"]

    with pytest.raises(HTTPException) as exc_info:
        svc.get_published("ip8527", frozenset({"ip2401"}))
    assert exc_info.value.status_code == 404


def test_list_published_filters_to_requested_status(ip_names: IpNamesRegistry):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        return_value=[
            _item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z"),
            _item("ip2401", "0.9.0", status="DRAFT", published_at="2026-04-01T00:00:00.000Z"),
        ]
    )

    out = svc.list_published(frozenset({"ip2401"}), statuses=frozenset({"DRAFT"}))
    assert [c.version for c in out] == ["0.9.0"]
    assert out[0].status == "DRAFT"


def test_list_published_filters_to_version(ip_names: IpNamesRegistry):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        return_value=[
            _item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z"),
            _item("ip2401", "2.0.0", published_at="2026-03-01T00:00:00.000Z"),
        ]
    )

    out = svc.list_published(frozenset({"ip2401"}), version="1.0.0")
    assert [c.version for c in out] == ["1.0.0"]


def test_get_published_404_when_version_is_missing(ip_names: IpNamesRegistry):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        return_value=[_item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z")]
    )

    with pytest.raises(HTTPException) as exc_info:
        svc.get_published("ip2401", frozenset({"ip2401"}), version="9.0.0")
    assert exc_info.value.status_code == 404


def test_get_published_404_when_requested_status_matches_nothing(ip_names: IpNamesRegistry):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        return_value=[_item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z")]
    )

    with pytest.raises(HTTPException) as exc_info:
        svc.get_published("ip2401", frozenset({"ip2401"}), statuses=frozenset({"DRAFT"}))
    assert exc_info.value.status_code == 404


def test_early_access_create_rejects_non_draft(ip_names: IpNamesRegistry):
    table = MagicMock()
    svc = AeContainersService(table, ip_names)
    body = AeContainerCreateRequest(
        ipId="ip2401",
        imageVersion="1.0.0",
        imageName="img",
        status="PUBLISHED",
    )

    with pytest.raises(HTTPException) as exc_info:
        svc.create(body, early_access=True)

    assert exc_info.value.status_code == 403
    table.put_item.assert_not_called()


def test_early_access_update_allows_draft_and_rejects_status_change(ip_names: IpNamesRegistry):
    table = MagicMock()
    table.get_item.return_value = {"Item": _item("ip2401", "1.0.0", status="DRAFT")}
    svc = AeContainersService(table, ip_names)

    updated = svc.update(
        "ip2401",
        "1.0.0",
        AeContainerUpdateRequest(displayName="Draft image"),
        early_access=True,
    )
    assert updated.status == "DRAFT"
    assert updated.displayName == "Draft image"
    table.put_item.assert_called_once()

    with pytest.raises(HTTPException) as status_change:
        svc.update(
            "ip2401",
            "1.0.0",
            AeContainerUpdateRequest(status="PUBLISHED"),
            early_access=True,
        )
    assert status_change.value.status_code == 403

    table.get_item.return_value = {"Item": _item("ip2401", "1.0.0", status="PUBLISHED")}
    with pytest.raises(HTTPException) as published:
        svc.update(
            "ip2401",
            "1.0.0",
            AeContainerUpdateRequest(displayName="Nope"),
            early_access=True,
        )
    assert published.value.status_code == 403


def _access_item(ip_id: str, version: str, *, published_at: str, image_tag: str, status: str = "PUBLISHED") -> dict:
    item = _item(ip_id, version, status=status, published_at=published_at)
    item.update(
        repositoryUri="111.dkr.ecr.us-west-2.amazonaws.com",
        imageName="atlas",
        imageTag=image_tag,
        aeVsix=f"{version}.vsix",
    )
    return item


def test_get_access_uses_requested_published_version(ip_names: IpNamesRegistry, monkeypatch: pytest.MonkeyPatch):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        return_value=[
            _access_item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z", image_tag="tag-1"),
            _access_item("ip2401", "2.0.0", published_at="2026-03-01T00:00:00.000Z", image_tag="tag-2"),
        ]
    )
    monkeypatch.setattr("ae_containers.service.settings.AE_ECR_ROLE_ARN", "arn:role")
    monkeypatch.setattr("ae_containers.service.settings.AE_ECR_ACCOUNT_ID", "111")
    vend = MagicMock(return_value={"username": "AWS", "password": "pw", "registry": "reg"})
    monkeypatch.setattr("ae_containers.service.ecr_vend.vend_pull_credentials", vend)

    out = svc.get_access("ip2401", "us-west-2", {"userId": "user-1", "allowedIpIds": frozenset({"ip2401"})}, "1.0.0")

    assert out.devcontainerInfo.image.endswith(":tag-1")
    assert "/opt/vscode-extensions/1.0.0.vsix" in out.devcontainerInfo.customizations.vscode.extensions
    vend.assert_called_once()


def test_get_access_without_version_uses_latest_published(ip_names: IpNamesRegistry, monkeypatch: pytest.MonkeyPatch):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        return_value=[
            _access_item("ip2401", "1.0.0", published_at="2026-01-01T00:00:00.000Z", image_tag="tag-1"),
            _access_item("ip2401", "2.0.0", published_at="2026-03-01T00:00:00.000Z", image_tag="tag-2"),
        ]
    )
    monkeypatch.setattr("ae_containers.service.settings.AE_ECR_ROLE_ARN", "arn:role")
    monkeypatch.setattr("ae_containers.service.settings.AE_ECR_ACCOUNT_ID", "111")
    monkeypatch.setattr(
        "ae_containers.service.ecr_vend.vend_pull_credentials",
        MagicMock(return_value={"username": "AWS", "password": "pw"}),
    )

    out = svc.get_access("ip2401", "us-west-2", {"allowedIpIds": frozenset({"ip2401"})})

    assert out.devcontainerInfo.image.endswith(":tag-2")


def test_get_access_404_when_version_is_not_published(ip_names: IpNamesRegistry):
    svc = AeContainersService(MagicMock(), ip_names)
    svc._query_items = MagicMock(  # type: ignore[method-assign]
        return_value=[
            _access_item(
                "ip2401",
                "0.9.0",
                status="DRAFT",
                published_at="2026-04-01T00:00:00.000Z",
                image_tag="tag-draft",
            )
        ]
    )

    with pytest.raises(HTTPException) as exc_info:
        svc.get_access("ip2401", "us-west-2", {"allowedIpIds": frozenset({"ip2401"})}, "0.9.0")
    assert exc_info.value.status_code == 404
