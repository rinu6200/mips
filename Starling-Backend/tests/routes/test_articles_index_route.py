import json
import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi import HTTPException
from fastapi.testclient import TestClient
from application import app
from app.config import get_settings
import routes.articles_index as articles_index

client = TestClient(app)


@pytest.fixture(autouse=True)
def clear_caches():
    articles_index._aggregated_metadata_cache.clear()
    yield
    articles_index._aggregated_metadata_cache.clear()
    app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def authenticated():
    """Default for every test: a valid session, so these tests don't need to know about
    auth at all -- this file is testing the listing logic, not the auth gate itself."""
    with patch(
        "routes.articles_index.validate_user_session",
        return_value={"email": "test@example.com"},
    ):
        yield


def _metadata_record(article_number, article_type="How To", title="Title", published="2025-01-01T00:00:00.000+0000"):
    return {
        "ArticleNumber": article_number,
        "Title": title,
        "Article_Type__c": article_type,
        "Product_L1_Name__c": "Test Product",
        "LastPublishedDate": published,
    }


def _mock_storage_children(folders_by_path: dict[str, list[dict]]):
    """Build an async side_effect matching list_storage_children(settings, folder_path)."""

    async def _side_effect(_settings, folder_path):
        return folders_by_path.get(folder_path.strip("/"), [])

    return _side_effect


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_excludes_application_notes(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {
            "Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}],
            "Knowledgebase/Articles/ProductA/000001/attachments": [],
            "Knowledgebase/Articles/ProductA/000002/attachments": [],
        }
    )
    records = [
        _metadata_record("000001", article_type="How To"),
        _metadata_record("000002", article_type="Application Notes"),
    ]
    mock_fetch.return_value = (json.dumps(records).encode("utf-8"), "application/json", 200)

    response = client.get("/api/articles/index?prefix=Knowledgebase/Articles")
    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 1
    assert data["items"][0]["article_number"] == "000001"
    assert all(item["article_type"] != "Application Notes" for item in data["items"])


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_attachments_are_populated_from_subfolder(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {
            "Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}],
            "Knowledgebase/Articles/ProductA/000001/attachments": [
                {"uri": "/file.pdf", "folder": False},
            ],
        }
    )
    mock_fetch.return_value = (
        json.dumps([_metadata_record("000001")]).encode("utf-8"), "application/json", 200
    )

    response = client.get("/api/articles/index?prefix=Knowledgebase/Articles")
    assert response.status_code == 200
    data = response.json()
    assert data["items"][0]["attachments"] == [
        "Knowledgebase/Articles/ProductA/000001/attachments/file.pdf"
    ]


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_pagination_splits_results_and_reports_total_pages(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {"Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}]}
    )
    records = [_metadata_record(f"{i:06d}") for i in range(5)]
    mock_fetch.return_value = (json.dumps(records).encode("utf-8"), "application/json", 200)

    response = client.get("/api/articles/index?prefix=Knowledgebase/Articles&page=1&page_size=2")
    data = response.json()
    assert data["count"] == 5
    assert data["page"] == 1
    assert data["total_pages"] == 3
    assert len(data["items"]) == 2

    response2 = client.get("/api/articles/index?prefix=Knowledgebase/Articles&page=3&page_size=2")
    assert len(response2.json()["items"]) == 1


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_attachments_only_fetched_for_current_page(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {"Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}]}
    )
    records = [_metadata_record(f"{i:06d}") for i in range(5)]
    mock_fetch.return_value = (json.dumps(records).encode("utf-8"), "application/json", 200)

    client.get("/api/articles/index?prefix=Knowledgebase/Articles&page=1&page_size=2")

    attachment_calls = [
        call for call in mock_list_children.call_args_list if "/attachments" in call.args[1]
    ]
    assert len(attachment_calls) == 2


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_out_of_range_page_returns_empty_without_error(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {"Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}]}
    )
    mock_fetch.return_value = (
        json.dumps([_metadata_record("000001")]).encode("utf-8"), "application/json", 200
    )

    response = client.get("/api/articles/index?prefix=Knowledgebase/Articles&page=99&page_size=10")
    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 1
    assert data["items"] == []


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_view_id_is_the_article_number(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {"Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}]}
    )
    records = [_metadata_record(f"{i:06d}") for i in range(5)]
    mock_fetch.return_value = (json.dumps(records).encode("utf-8"), "application/json", 200)

    data = client.get("/api/articles/index?prefix=Knowledgebase/Articles&page=1&page_size=2").json()

    assert all(item["view_id"] == item["article_number"] for item in data["items"])


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_search_filters_results_by_title_product_or_number(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {"Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}]}
    )
    records = [
        _metadata_record("000001", title="OpenOCD setup"),
        _metadata_record("000002", title="MetaWare install"),
        _metadata_record("000003", title="Using openocd with GDB"),
    ]
    mock_fetch.return_value = (json.dumps(records).encode("utf-8"), "application/json", 200)

    data = client.get("/api/articles/index?prefix=Knowledgebase/Articles&search=OpenOCD").json()

    assert data["count"] == 2
    assert {item["article_number"] for item in data["items"]} == {"000001", "000003"}


@patch("routes.knowledgebase.get_catalog_html_and_all", new_callable=AsyncMock)
@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
async def test_view_id_resolves_from_article_metadata_without_catalog_scan(
    mock_list_children, mock_fetch, mock_catalog
):
    from routes.knowledgebase import _resolve_article_path_from_view_id, _short_view_id_cache

    _short_view_id_cache.clear()
    mock_list_children.side_effect = _mock_storage_children(
        {"Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}]}
    )
    mock_fetch.return_value = (
        json.dumps([_metadata_record("000007")]).encode("utf-8"), "application/json", 200
    )
    path = "Knowledgebase/Articles/ProductA/000007.html"
    settings = MagicMock(ARTIFACTORY_URL="u", ARTIFACTORY_REPO="r", ARTIFACTORY_PATH_PREFIX="")
    settings.manifest_file.return_value = None

    resolved = await _resolve_article_path_from_view_id("000007", settings)

    assert resolved == path
    mock_catalog.assert_not_awaited()
    _short_view_id_cache.clear()


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_malformed_metadata_file_does_not_fail_the_request(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {"Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}]}
    )
    mock_fetch.return_value = (b"not valid json {", "application/json", 200)

    response = client.get("/api/articles/index?prefix=Knowledgebase/Articles")
    assert response.status_code == 200
    assert response.json()["count"] == 0


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_article_details_returns_single_article_metadata(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {
            "Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}],
            "Knowledgebase/Articles/ProductA/000001/attachments": [
                {"uri": "/file.pdf", "folder": False},
            ],
        }
    )
    records = [_metadata_record("000001", title="Setup guide"), _metadata_record("000002")]
    mock_fetch.return_value = (json.dumps(records).encode("utf-8"), "application/json", 200)

    response = client.get("/api/articles/000001")

    assert response.status_code == 200
    data = response.json()
    assert data["article_number"] == "000001"
    assert data["view_id"] == "000001"
    assert data["title"] == "Setup guide"
    assert data["attachments"] == ["Knowledgebase/Articles/ProductA/000001/attachments/file.pdf"]


@patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock)
@patch("routes.articles_index.list_storage_children", new_callable=AsyncMock)
def test_article_details_unknown_number_returns_404(mock_list_children, mock_fetch):
    mock_list_children.side_effect = _mock_storage_children(
        {"Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}]}
    )
    mock_fetch.return_value = (
        json.dumps([_metadata_record("000001")]).encode("utf-8"), "application/json", 200
    )

    response = client.get("/api/articles/999999")

    assert response.status_code == 404


def test_article_details_route_does_not_shadow_index_route():
    with patch("routes.articles_index.fetch_artifact", new_callable=AsyncMock) as mock_fetch, patch(
        "routes.articles_index.list_storage_children", new_callable=AsyncMock
    ) as mock_list_children:
        mock_list_children.side_effect = _mock_storage_children(
            {"Knowledgebase/Articles": [{"uri": "/ProductA", "folder": True}]}
        )
        mock_fetch.return_value = (
            json.dumps([_metadata_record("000001")]).encode("utf-8"), "application/json", 200
        )
        response = client.get("/api/articles/index?prefix=Knowledgebase/Articles")

    assert response.status_code == 200
    assert "items" in response.json()


def test_no_session_cookie_returns_401(authenticated):
    with patch(
        "routes.articles_index.validate_user_session",
        side_effect=HTTPException(status_code=401, detail="Authentication required"),
    ):
        response = client.get("/api/articles/index?prefix=Knowledgebase/Articles")

    assert response.status_code == 401


def test_article_details_no_session_cookie_returns_401(authenticated):
    with patch(
        "routes.articles_index.validate_user_session",
        side_effect=HTTPException(status_code=401, detail="Authentication required"),
    ):
        response = client.get("/api/articles/000001")

    assert response.status_code == 401
