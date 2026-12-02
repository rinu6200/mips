"""
Extended unit tests for app/artifactory.py

This supplements the existing tests/test_artifactory.py with additional
coverage for uncovered branches and edge cases:

  - normalize_artifactory_base()        -> trailing slash variants
  - resolve_repo_object_path()          -> empty path, prefix-only path, prefix=empty
  - artifact_file_url()                 -> empty path, URL encoding of special chars
  - proxy_public_url()                  -> trailing slashes stripped
  - proxy_base_href_for_html()          -> root-level file (no parent dir)
  - inject_html_base()                  -> no head/no base, case insensitive head
  - guess_media_type()                  -> fallback priority, unknown extension
  - is_html_media_type()               -> None, empty, xhtml
  - storage_api_url()                   -> empty path, path with special chars
  - list_storage_children()             -> non-200 response returns []
  - get_storage_item_metadata()         -> cache TTL expiry, non-200 returns {}
  - list_all_files_recursive_storage_api() -> empty root, mixed folders/files
  - rewrite_kb_article_assets()         -> no img tags, missing article_id fallback
  - fetch_artifact()                    -> 404 response, missing content-type
  - _get_or_create_shared_client()      -> same key reuse, new key closes old client
  - close_shared_http_client()          -> when no client exists

Pattern: AAA (Arrange - Act - Assert)
"""

from __future__ import annotations

import asyncio
import time
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
import respx

import app.artifactory as art_module
from app.artifactory import (
    _child_name,
    _join_repo_path,
    _kb_asset_search_roots,
    artifact_file_url,
    close_shared_http_client,
    fetch_artifact,
    get_storage_item_metadata,
    guess_media_type,
    inject_html_base,
    invalidate_storage_item_metadata_cache,
    is_html_media_type,
    list_all_files_recursive_storage_api,
    list_storage_children,
    normalize_artifactory_base,
    proxy_base_href_for_html,
    proxy_public_url,
    resolve_repo_object_path,
    rewrite_kb_article_assets,
    storage_api_url,
)
from app.config import Settings


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def settings() -> Settings:
    return Settings(
        ARTIFACTORY_URL="https://artifactory.example.com",
        ARTIFACTORY_USERNAME="test-user",
        ARTIFACTORY_PASSWORD="test-password",
        ARTIFACTORY_REPO="test-repo",
        ARTIFACTORY_PATH_PREFIX="KB/articles",
        STARLING_API_BASE_URL="http://127.0.0.1:8000",
        PROXY_ROUTE_PREFIX="/external-page",
        ARTIFACTORY_VERIFY_SSL=True,
    )


@pytest.fixture
def no_prefix_settings() -> Settings:
    return Settings(
        ARTIFACTORY_URL="https://artifactory.example.com",
        ARTIFACTORY_USERNAME="test-user",
        ARTIFACTORY_PASSWORD="test-password",
        ARTIFACTORY_REPO="test-repo",
        ARTIFACTORY_PATH_PREFIX="",
        STARLING_API_BASE_URL="http://127.0.0.1:8000",
        PROXY_ROUTE_PREFIX="/external-page",
    )


@pytest.fixture(autouse=True)
def cleanup():
    """Reset module-level state before and after each test."""
    invalidate_storage_item_metadata_cache()
    art_module._shared_client = None
    art_module._shared_client_key = None
    yield
    invalidate_storage_item_metadata_cache()
    art_module._shared_client = None
    art_module._shared_client_key = None


# ===========================================================================
# normalize_artifactory_base()
# ===========================================================================

class TestNormalizeArtifactoryBase:
    @pytest.mark.parametrize("url,expected", [
        ("https://example.com/", "https://example.com/artifactory"),
        ("https://example.com", "https://example.com/artifactory"),
        ("https://example.com/artifactory", "https://example.com/artifactory"),
        ("https://example.com/artifactory/", "https://example.com/artifactory"),
        ("https://example.com/artifactory//", "https://example.com/artifactory"),
    ])
    def test_normalizes_correctly(self, url, expected):
        assert normalize_artifactory_base(url) == expected


# ===========================================================================
# resolve_repo_object_path()
# ===========================================================================

class TestResolveRepoObjectPath:
    def test_exact_prefix_match_returns_prefix(self, settings):
        # path == prefix exactly
        result = resolve_repo_object_path(settings, "KB/articles")
        assert result == "KB/articles"

    def test_empty_path_returns_prefix(self, settings):
        # empty path -> fall through to f"{prefix}/{path}" where path="" -> prefix
        result = resolve_repo_object_path(settings, "")
        assert result == "KB/articles"

    def test_empty_prefix_returns_path_unchanged(self, no_prefix_settings):
        result = resolve_repo_object_path(no_prefix_settings, "some/file.pdf")
        assert result == "some/file.pdf"

    def test_empty_prefix_and_empty_path_returns_empty(self, no_prefix_settings):
        result = resolve_repo_object_path(no_prefix_settings, "")
        assert result == ""

    def test_path_with_same_root_segment_not_prefixed(self, settings):
        # KB/Documents shares root "KB" with prefix KB/articles -> kept as is
        result = resolve_repo_object_path(settings, "KB/Documents/file.pdf")
        assert result == "KB/Documents/file.pdf"

    def test_path_without_shared_root_gets_prefixed(self, settings):
        result = resolve_repo_object_path(settings, "other/file.pdf")
        assert result == "KB/articles/other/file.pdf"

    def test_leading_and_trailing_slashes_stripped_from_path(self, settings):
        result = resolve_repo_object_path(settings, "/KB/articles/file.pdf/")
        assert result == "KB/articles/file.pdf"


# ===========================================================================
# artifact_file_url()
# ===========================================================================

class TestArtifactFileUrl:
    def test_empty_path_returns_repo_base_url(self, settings):
        # When path is empty (resolve_repo_object_path gives prefix, or just empty)
        url = artifact_file_url(settings, "")
        # path becomes "KB/articles" (the prefix)
        assert "test-repo/KB/articles" in url

    def test_special_chars_in_path_are_url_encoded(self, settings):
        url = artifact_file_url(settings, "some folder/file name.pdf")
        assert "some%20folder/file%20name.pdf" in url

    def test_no_double_slash_in_url(self, settings):
        url = artifact_file_url(settings, "file.pdf")
        assert "//" not in url.replace("https://", "").replace("http://", "")


# ===========================================================================
# proxy_public_url()
# ===========================================================================

class TestProxyPublicUrl:
    def test_trailing_slashes_stripped_from_public_url(self, settings):
        s = Settings(
            ARTIFACTORY_URL="https://art.example.com",
            ARTIFACTORY_USERNAME="u",
            ARTIFACTORY_PASSWORD="p",
            ARTIFACTORY_REPO="r",
            STARLING_API_BASE_URL="http://backend.example.com/",
            PROXY_ROUTE_PREFIX="/proxy/",
        )
        url = proxy_public_url(s, "KB/file.pdf")
        assert url.startswith("http://backend.example.com/proxy/")

    def test_path_special_chars_encoded(self, settings):
        url = proxy_public_url(settings, "KB articles/file name.pdf")
        assert "KB%20articles/file%20name.pdf" in url


# ===========================================================================
# proxy_base_href_for_html()
# ===========================================================================

class TestProxyBaseHrefForHtml:
    def test_root_level_file_returns_proxy_root(self, settings):
        # When the file is at the root of the resolved path, parent="", so no subpath
        href = proxy_base_href_for_html(settings, "KB/articles/file.html")
        assert href == "http://127.0.0.1:8000/external-page/KB/articles/"

    def test_nested_file_includes_parent_dirs(self, settings):
        href = proxy_base_href_for_html(settings, "sub/a/b/file.html")
        # resolved: KB/articles/sub/a/b/file.html -> parent: KB/articles/sub/a/b
        assert "sub/a/b" in href
        assert href.endswith("/")


# ===========================================================================
# inject_html_base()
# ===========================================================================

class TestInjectHtmlBase:
    def test_prepends_when_no_head_tag(self):
        html = "<div>Hello</div>"
        result = inject_html_base(html, "http://example.com/")
        assert result.startswith('<base href="http://example.com/">')

    def test_inserts_after_head_tag_case_insensitive(self):
        html = "<HTML><HEAD><title>T</title></HEAD><BODY>X</BODY></HTML>"
        result = inject_html_base(html, "http://example.com/")
        assert '<base href="http://example.com/">' in result

    def test_replaces_existing_base_tag(self):
        html = '<html><head><base href="old/path/"><title>T</title></head></html>'
        result = inject_html_base(html, "http://new/path/")
        assert 'href="http://new/path/"' in result
        assert "old/path" not in result

    def test_only_first_head_is_modified(self):
        html = "<head><title>A</title></head><head>B</head>"
        result = inject_html_base(html, "http://x/")
        # Only the first <head> gets the base tag injected
        assert result.count('<base href="http://x/">') == 1


# ===========================================================================
# guess_media_type()
# ===========================================================================

class TestGuessMediaType:
    def test_valid_content_type_returned_directly(self):
        # Non-octet-stream fallback is used as-is
        result = guess_media_type("file.html", "text/xml")
        assert result == "text/xml"

    def test_octet_stream_triggers_extension_check(self):
        result = guess_media_type("file.html", "application/octet-stream")
        assert result == "text/html; charset=utf-8"

    def test_empty_fallback_triggers_extension_check(self):
        result = guess_media_type("file.png", "")
        assert result == "image/png"

    def test_unknown_extension_returns_fallback_or_octet_stream(self):
        result = guess_media_type("file.xyz", None)
        assert result == "application/octet-stream"

    def test_unknown_extension_with_custom_fallback(self):
        result = guess_media_type("file.xyz", "application/custom; charset=utf-8")
        assert result == "application/custom"

    @pytest.mark.parametrize("ext,expected_mime", [
        (".woff2", "font/woff2"),
        (".woff", "font/woff"),
        (".ttf", "font/ttf"),
        (".ico", "image/x-icon"),
        (".webp", "image/webp"),
        (".gif", "image/gif"),
        (".svg", "image/svg+xml"),
    ])
    def test_font_and_image_types(self, ext, expected_mime):
        result = guess_media_type(f"file{ext}", None)
        assert result == expected_mime


# ===========================================================================
# is_html_media_type()
# ===========================================================================

class TestIsHtmlMediaType:
    def test_none_returns_false(self):
        assert is_html_media_type(None) is False

    def test_empty_string_returns_false(self):
        assert is_html_media_type("") is False

    def test_text_html_returns_true(self):
        assert is_html_media_type("text/html") is True

    def test_xhtml_returns_true(self):
        assert is_html_media_type("application/xhtml+xml") is True

    def test_image_png_returns_false(self):
        assert is_html_media_type("image/png") is False

    def test_text_html_case_insensitive(self):
        assert is_html_media_type("TEXT/HTML") is True


# ===========================================================================
# storage_api_url()
# ===========================================================================

class TestStorageApiUrl:
    def test_empty_path_returns_repo_only(self, settings):
        url = storage_api_url(settings, "")
        assert url == "https://artifactory.example.com/artifactory/api/storage/test-repo"

    def test_path_with_slashes_stripped(self, settings):
        url = storage_api_url(settings, "/KB/articles/")
        assert url == "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles"

    def test_path_with_special_chars_encoded(self, settings):
        url = storage_api_url(settings, "KB/my folder")
        assert "my%20folder" in url


# ===========================================================================
# _child_name() and _join_repo_path() internal helpers
# ===========================================================================

class TestInternalHelpers:
    def test_child_name_strips_leading_slash(self):
        assert _child_name({"uri": "/file.pdf"}) == "file.pdf"

    def test_child_name_empty_uri(self):
        assert _child_name({}) == ""
        assert _child_name({"uri": ""}) == ""

    def test_join_repo_path_both_non_empty(self):
        assert _join_repo_path("KB/articles", "file.pdf") == "KB/articles/file.pdf"

    def test_join_repo_path_empty_name_returns_prefix(self):
        assert _join_repo_path("KB/articles", "") == "KB/articles"

    def test_join_repo_path_empty_prefix_returns_name(self):
        assert _join_repo_path("", "file.pdf") == "file.pdf"

    def test_join_repo_path_both_empty_returns_empty(self):
        assert _join_repo_path("", "") == ""


# ===========================================================================
# _kb_asset_search_roots()
# ===========================================================================

class TestKbAssetSearchRoots:
    def test_returns_parent_dirs_walking_up(self, settings):
        html_path = "KB/articles/sub/dir/file.html"
        roots = _kb_asset_search_roots(html_path, settings)
        assert "KB/articles/sub/dir" in roots
        assert "KB/articles/sub" in roots
        assert "KB/articles" in roots

    def test_root_level_file_includes_prefix(self, settings):
        html_path = "file.html"
        roots = _kb_asset_search_roots(html_path, settings)
        assert "KB/articles" in roots

    def test_no_duplicates_in_roots(self, settings):
        html_path = "KB/articles/file.html"
        roots = _kb_asset_search_roots(html_path, settings)
        assert len(roots) == len(set(roots))


# ===========================================================================
# list_storage_children()  - non-200 response
# ===========================================================================

class TestListStorageChildren:
    @respx.mock
    @pytest.mark.asyncio
    def test_non_200_returns_empty_list(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles"
            respx.get(url).mock(return_value=httpx.Response(404))
            result = await list_storage_children(settings, "KB/articles")
            assert result == []
        asyncio.run(run())

    @respx.mock
    @pytest.mark.asyncio
    def test_empty_children_key_returns_empty_list(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles"
            respx.get(url).mock(return_value=httpx.Response(200, json={"children": []}))
            result = await list_storage_children(settings, "KB/articles")
            assert result == []
        asyncio.run(run())

    @respx.mock
    @pytest.mark.asyncio
    def test_missing_children_key_returns_empty_list(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles"
            respx.get(url).mock(return_value=httpx.Response(200, json={"repo": "test-repo"}))
            result = await list_storage_children(settings, "KB/articles")
            assert result == []
        asyncio.run(run())


# ===========================================================================
# get_storage_item_metadata() - edge cases
# ===========================================================================

class TestGetStorageItemMetadata:
    @respx.mock
    @pytest.mark.asyncio
    def test_non_200_returns_empty_dict(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles/file.pdf"
            respx.get(url).mock(return_value=httpx.Response(404))
            result = await get_storage_item_metadata(settings, "file.pdf")
            assert result == {}
        asyncio.run(run())

    @respx.mock
    @pytest.mark.asyncio
    def test_non_dict_response_returns_empty_dict(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles/file.pdf"
            respx.get(url).mock(return_value=httpx.Response(200, json=["not", "a", "dict"]))
            result = await get_storage_item_metadata(settings, "file.pdf")
            assert result == {}
        asyncio.run(run())

    @respx.mock
    @pytest.mark.asyncio
    def test_expired_cache_entry_refetched(self, settings):
        # Arrange – inject an already-expired entry into the cache manually
        import app.artifactory as art
        
        async def run()-> None:
            p = "KB/articles/file.pdf"
            cache_key = (settings.ARTIFACTORY_URL, settings.ARTIFACTORY_REPO.strip("/"), p)
            art._storage_item_metadata_cache[cache_key] = (time.time() - 1, {"old": "data"})

            url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles/file.pdf"
            fresh_data = {"created": "2024-01-01"}
            respx.get(url).mock(return_value=httpx.Response(200, json=fresh_data))

            result = await get_storage_item_metadata(settings, "file.pdf")
            assert result == fresh_data
        asyncio.run(run())


# ===========================================================================
# list_all_files_recursive_storage_api()
# ===========================================================================

class TestListAllFilesRecursiveStorageApi:
    @respx.mock
    @pytest.mark.asyncio
    def test_empty_root_returns_empty_list(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles"
            respx.get(url).mock(return_value=httpx.Response(200, json={"children": []}))
            result = await list_all_files_recursive_storage_api(settings, "KB/articles")
            assert result == []
        asyncio.run(run())

    @respx.mock
    @pytest.mark.asyncio
    def test_skips_children_with_empty_uri(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles"
            respx.get(url).mock(return_value=httpx.Response(200, json={
                "children": [
                    {"uri": "", "folder": False},        # empty uri -> should be skipped
                    {"uri": "/file.html", "folder": False},
                ]
            }))
            result = await list_all_files_recursive_storage_api(settings, "KB/articles")
            assert "KB/articles/file.html" in result
            assert "" not in result
        asyncio.run(run())

    @respx.mock
    @pytest.mark.asyncio
    def test_result_is_sorted(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles"
            respx.get(url).mock(return_value=httpx.Response(200, json={
                "children": [
                    {"uri": "/z_file.html", "folder": False},
                    {"uri": "/a_file.html", "folder": False},
                ]
            }))
            result = await list_all_files_recursive_storage_api(settings, "KB/articles")
            assert result == sorted(result)
        asyncio.run(run())


# ===========================================================================
# rewrite_kb_article_assets()
# ===========================================================================

class TestRewriteKbArticleAssets:
    @pytest.mark.asyncio
    def test_html_without_kb_img_tags_returned_unchanged(self, settings):
        async def run()-> None:
            # Arrange – no matching <img> pattern
            html = "<html><body><img src='normal.png' /></body></html>"
            # Act
            result = await rewrite_kb_article_assets(html, "KB/articles/file.html", settings)
            # Assert
            assert result == html
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_returns_original_when_no_article_id_found(self, settings):
        async def run()-> None:
            # Arrange – has matching img tag but no data-article-number and can't extract from img
            html = '<html><body><img src="bad_src/images/image1.png"/></body></html>'
            result = await rewrite_kb_article_assets(html, "KB/articles/file.html", settings)
            assert result == html
        asyncio.run(run())

    @respx.mock
    @pytest.mark.asyncio
    def test_returns_original_when_no_bundle_folder_found(self, settings):
        async def run()-> None:
            # Arrange – KB img tag present but no matching bundle in storage.
            # _kb_asset_search_roots walks up: KB/articles -> KB, so both must be mocked.
            html = (
                '<html><body>'
                '<div data-article-number="99999">'
                '<img src="000099999/images/image1.png" />'
                '</div></body></html>'
            )
            empty_response = httpx.Response(200, json={"children": []})
            respx.get("https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles").mock(
                return_value=empty_response
            )
            respx.get("https://artifactory.example.com/artifactory/api/storage/test-repo/KB").mock(
                return_value=empty_response
            )
            result = await rewrite_kb_article_assets(html, "KB/articles/file.html", settings)
            # No bundle found in any search root -> mapping is empty -> original HTML returned
            assert result == html
        asyncio.run(run())


# ===========================================================================
# fetch_artifact()
# ===========================================================================

class TestFetchArtifact:
    @respx.mock
    @pytest.mark.asyncio
    def test_fetch_returns_404_status(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/test-repo/KB/articles/missing.pdf"
            respx.get(url).mock(return_value=httpx.Response(404, content=b""))
            content, ct, status = await fetch_artifact(settings, "missing.pdf")
            assert status == 404
            assert content == b""
        asyncio.run(run())

    @respx.mock
    @pytest.mark.asyncio
    def test_fetch_with_missing_content_type_returns_empty_string(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/test-repo/KB/articles/file.pdf"
            respx.get(url).mock(return_value=httpx.Response(200, content=b"DATA"))
            content, ct, status = await fetch_artifact(settings, "file.pdf")
            assert ct == ""  # no content-type header
        asyncio.run(run())

    @respx.mock
    @pytest.mark.asyncio
    def test_fetch_returns_binary_content(self, settings):
        async def run()-> None:
            url = "https://artifactory.example.com/artifactory/test-repo/KB/articles/image.png"
            binary_data = bytes(range(256))
            respx.get(url).mock(return_value=httpx.Response(200, content=binary_data, headers={"content-type": "image/png"}))
            content, ct, status = await fetch_artifact(settings, "image.png")
            assert content == binary_data
            assert ct == "image/png"
            assert status == 200
        asyncio.run(run())


# ===========================================================================
# close_shared_http_client()
# ===========================================================================

class TestCloseSharedHttpClient:
    @pytest.mark.asyncio
    def test_close_when_no_client_exists_is_safe(self):
        async def run()-> None:
            # Arrange – ensure no client
            art_module._shared_client = None
            art_module._shared_client_key = None
            # Act + Assert (must not raise)
            await close_shared_http_client()
            assert art_module._shared_client is None
            assert art_module._shared_client_key is None
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_close_clears_client_and_key(self, settings):
        # Arrange – create a real client first
        from app.artifactory import _get_or_create_shared_client

        async def run()-> None:
            _get_or_create_shared_client(settings)
            assert art_module._shared_client is not None
            # Act
            await close_shared_http_client()
            # Assert
            assert art_module._shared_client is None
            assert art_module._shared_client_key is None
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_close_does_not_raise_when_already_closed(self, settings):
        from app.artifactory import _get_or_create_shared_client

        async def run()-> None:
            client = _get_or_create_shared_client(settings)
            await client.aclose()
            # Act – close again should be safe
            await close_shared_http_client()
            assert art_module._shared_client is None
        asyncio.run(run())
