"""Isolated group creation tests: no application startup or external credentials."""

import ast
from pathlib import Path
import re
from types import SimpleNamespace
from typing import Any, Dict, List, Literal, Optional
from unittest.mock import AsyncMock, MagicMock

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from pydantic import BaseModel
import pytest


@pytest.fixture
def creation():
    # Load the actual route/model/helpers without importing the admin module's
    # application-wide Graph, Jira and DynamoDB singleton initializers.
    source = Path(__file__).parents[1] / "routes" / "admin.py"
    names = {
        "CreateGroupRequest", "_normalize_group_identifier",
        "_normalize_available_domains", "_scoped_rate_limit_identifier",
        "_build_partner_group_display_name", "_build_group_description", "create_group",
    }
    tree = ast.parse(source.read_text())
    tree.body = [node for node in tree.body if getattr(node, "name", None) in names]
    repo = MagicMock()
    repo.get_group_by_site_id.return_value = None
    http_client = MagicMock()

    async def post(url, *, json, headers):
        return SimpleNamespace(status_code=201, json=lambda: {"id": "new-group", **json})

    http_client.post = AsyncMock(side_effect=post)
    context = AsyncMock()
    context.__aenter__.return_value = http_client
    namespace = {
        "BaseModel": BaseModel, "Optional": Optional, "List": List,
        "Dict": Dict, "Any": Any, "Literal": Literal, "re": re,
        "Request": Request, "HTTPException": HTTPException,
        "router": APIRouter(), "logger": MagicMock(),
        "get_client_ip": lambda request: "test",
        "rate_limit": MagicMock(return_value=True),
        "get_admin_context": AsyncMock(return_value={"role": "super_admin", "mail": "admin@example.com"}),
        "get_partner_groups_repo": lambda: repo,
        "external_graph_client": SimpleNamespace(
            base_url="https://graph.invalid", get_app_token=AsyncMock(return_value="test-token")),
        "httpx": SimpleNamespace(AsyncClient=MagicMock(return_value=context)),
    }
    exec(compile(tree, str(source), "exec"), namespace)
    app = FastAPI()
    app.include_router(namespace["router"])
    with TestClient(app) as client:
        yield client, repo, http_client, namespace


def payload(**extra):
    return {
        "logoId": "Example Logo", "siteId": "Site 123", "logoName": "Example",
        "siteName": "Example Site", "allowedDomains": ["example.com"], **extra,
    }


@pytest.mark.parametrize("group_type", ["mips", "pyrenees"])
def test_creates_selected_group_type(creation, group_type):
    client, repo, http, _ = creation
    expected = f"partner-example-logo-{group_type}-site-123"
    response = client.post("/create-group", json=payload(groupType=group_type, displayName=expected))
    assert response.status_code == 200
    assert response.json()["group"]["displayName"] == expected
    assert http.post.call_args.kwargs["json"]["displayName"] == expected
    assert repo.upsert_group.call_args.kwargs["metadata"]["siteId"] == "site-123"


@pytest.mark.parametrize("extra", [{}, {"groupType": ""}, {"groupType": None}, {"groupType": "other"}])
def test_requires_explicit_valid_type(creation, extra):
    client, repo, http, _ = creation
    assert client.post("/create-group", json=payload(**extra)).status_code == 422
    http.post.assert_not_called()
    repo.upsert_group.assert_not_called()


def test_rejects_mismatched_display_name(creation):
    client, _, http, _ = creation
    response = client.post("/create-group", json=payload(
        groupType="mips", displayName="partner-example-logo-pyrenees-site-123"))
    assert response.status_code == 400
    http.post.assert_not_called()


def test_preserves_super_admin_requirement(creation):
    client, _, http, namespace = creation
    namespace["get_admin_context"].return_value = {"role": "group_admin"}
    assert client.post("/create-group", json=payload(groupType="mips")).status_code == 403
    http.post.assert_not_called()


def test_preserves_site_uniqueness(creation):
    client, repo, http, _ = creation
    repo.get_group_by_site_id.return_value = {"id": "existing"}
    assert client.post("/create-group", json=payload(groupType="mips")).status_code == 400
    http.post.assert_not_called()


@pytest.mark.parametrize("group_type", ["mips", "pyrenees", "MIPS"])
def test_partner_metadata_parser_supports_both_types(group_type):
    # Parse without creating an AWS-backed repository instance.
    from services.partner_groups_repo import PartnerGroupsRepo

    repo = PartnerGroupsRepo.__new__(PartnerGroupsRepo)
    assert repo._parse_group_name(f"partner-acme-{group_type}-123") == {
        "logoId": "acme", "siteId": "123",
    }