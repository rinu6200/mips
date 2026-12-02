"""
Guards against re-introducing a full-testrepo scan (get_catalog_html_and_all) in the two
call sites that only ever need one article's own folder: the article bundle CSS/JS lookup
in _render_html_for_path, and the index.html sibling fallback in
_resolve_rendered_html_target. Both must use the scoped list_all_files_recursive_storage_api
instead.

Also covers view id validation: a view id is now either the legacy 16-hex-char path hash
(Documents, internal cross-reference links) or an article number (Articles, all digits) —
see _is_valid_view_id. These guard that both formats are accepted by every endpoint that
takes a view id, and that garbage is still rejected before any resolution/Artifactory work.
"""

import pytest
from unittest.mock import patch, AsyncMock

from fastapi.testclient import TestClient

import routes.knowledgebase as kb
from app.config import get_settings
from application import app

settings = get_settings()
client = TestClient(app)


@pytest.fixture(autouse=True)
def clear_render_cache():
    kb._render_cache.clear()
    yield
    kb._render_cache.clear()


@pytest.fixture(autouse=True)
def authenticated():
    """Default for every test: a valid session, so these tests don't need to know about
    auth at all -- this file is testing view id validation/scoping, not the auth gate itself."""
    with patch("routes.knowledgebase.validate_user_session", return_value={"email": "test@example.com"}):
        yield


@patch("routes.knowledgebase.get_catalog_html_and_all", new_callable=AsyncMock)
@patch("routes.knowledgebase.list_all_files_recursive_storage_api", new_callable=AsyncMock)
@patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock)
@pytest.mark.asyncio
async def test_article_download_scopes_bundle_lookup_to_article_folder(
    mock_fetch, mock_list_recursive, mock_full_catalog
):
    file_path = "Knowledgebase/Articles/ProductA/000001.html"
    mock_fetch.return_value = (b"<html><body>plain article, no refs</body></html>", "text/html", 200)
    mock_list_recursive.return_value = []

    await kb._render_html_for_path(file_path, settings, inline_assets=True, for_download=True)

    mock_full_catalog.assert_not_called()
    mock_list_recursive.assert_called_once_with(settings, "Knowledgebase/Articles/ProductA")


@patch("routes.knowledgebase.get_catalog_html_and_all", new_callable=AsyncMock)
@patch("routes.knowledgebase.list_all_files_recursive_storage_api", new_callable=AsyncMock)
@patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock)
@pytest.mark.asyncio
async def test_index_fallback_scopes_sibling_lookup_to_parent_folder(
    mock_fetch, mock_list_recursive, mock_full_catalog
):
    file_path = "Knowledgebase/Articles/ProductA/Guide/index.html"
    mock_fetch.side_effect = [
        (b"", "text/html", 404),
        (b"<html></html>", "text/html", 200),
    ]
    mock_list_recursive.return_value = [
        "Knowledgebase/Articles/ProductA/Guide/chapter1.html",
        "Knowledgebase/Articles/ProductA/Guide/chapter2.html",
        "Knowledgebase/Articles/ProductA/Guide/wwhdata/noise.html",
    ]

    target_path, _content, _content_type, status = await kb._resolve_rendered_html_target(
        file_path, settings
    )

    mock_full_catalog.assert_not_called()
    mock_list_recursive.assert_called_once_with(settings, "Knowledgebase/Articles/ProductA/Guide")
    assert target_path == "Knowledgebase/Articles/ProductA/Guide/chapter1.html"
    assert status == 200


@pytest.mark.parametrize(
    "sid, expected",
    [
        ("1e3292c11fb3bfad", True),  # legacy path hash
        ("000041248", True),  # article number
        ("41248", True),  # shorter article number
        ("not-an-id!", False),
        ("1e3292c11fb3bfa", False),  # hash one char short
        ("", False),
    ],
)
def test_is_valid_view_id(sid, expected):
    assert kb._is_valid_view_id(sid) is expected


@pytest.mark.parametrize(
    "path",
    [
        "/api/view-id/not-an-id!",
        "/api/download-id/not-an-id!",
        "/api/view-id/not-an-id!/links",
    ],
)
def test_invalid_view_id_rejected_before_resolution(path):
    with patch(
        "routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock
    ) as mock_resolve:
        response = client.get(path)

    assert response.status_code == 400
    mock_resolve.assert_not_called()


@patch("routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock)
def test_article_number_passes_validation_and_reaches_resolution(mock_resolve):
    mock_resolve.return_value = None  # unknown id -> 404, but only after passing validation

    response = client.get("/api/view-id/000041248")

    assert response.status_code == 404
    assert mock_resolve.call_args.args[0] == "000041248"
