import asyncio
import pytest
import respx
import httpx
from app.config import Settings
from app.artifactory import (
    invalidate_storage_item_metadata_cache,
    close_shared_http_client,
    normalize_artifactory_base,
    resolve_repo_object_path,
    artifact_file_url,
    proxy_public_url,
    proxy_base_href_for_html,
    inject_html_base,
    guess_media_type,
    is_html_media_type,
    storage_api_url,
    list_storage_children,
    get_storage_item_metadata,
    list_all_files_recursive_storage_api,
    rewrite_kb_article_assets,
    fetch_artifact,
)

@pytest.fixture
def test_settings():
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

@pytest.fixture(autouse=True)
def cleanup_artifactory_globals():
    invalidate_storage_item_metadata_cache()
    yield
    invalidate_storage_item_metadata_cache()
    
    # Safely close client synchronously
    import app.artifactory
    import asyncio
    if app.artifactory._shared_client:
        try:
            loop = asyncio.get_event_loop()
            if loop.is_running():
                loop.create_task(app.artifactory._shared_client.aclose())
            else:
                loop.run_until_complete(app.artifactory._shared_client.aclose())
        except Exception:
            # Fallback if no loop is available or in a closed state
            try:
                asyncio.run(app.artifactory._shared_client.aclose())
            except Exception:
                pass
        app.artifactory._shared_client = None
        app.artifactory._shared_client_key = None

def test_normalize_artifactory_base():
    assert normalize_artifactory_base("https://example.com/") == "https://example.com/artifactory"
    assert normalize_artifactory_base("https://example.com/artifactory") == "https://example.com/artifactory"
    assert normalize_artifactory_base("https://example.com/artifactory/") == "https://example.com/artifactory"

def test_resolve_repo_object_path(test_settings):
    # Rule 1: path already starts with prefix
    assert resolve_repo_object_path(test_settings, "KB/articles/file.pdf") == "KB/articles/file.pdf"
    assert resolve_repo_object_path(test_settings, "/KB/articles/file.pdf") == "KB/articles/file.pdf"
    
    # Rule 2: path already looks repo-absolute (same top-level segment as prefix, e.g. KB)
    assert resolve_repo_object_path(test_settings, "KB/Documents/file.pdf") == "KB/Documents/file.pdf"
    
    # Rule 3: prepend prefix
    assert resolve_repo_object_path(test_settings, "file.pdf") == "KB/articles/file.pdf"
    assert resolve_repo_object_path(test_settings, "other/sub/file.pdf") == "KB/articles/other/sub/file.pdf"

    # Empty prefix handling
    empty_settings = Settings(
        ARTIFACTORY_URL="https://artifactory.example.com",
        ARTIFACTORY_USERNAME="test-user",
        ARTIFACTORY_PASSWORD="test-password",
        ARTIFACTORY_REPO="test-repo",
        ARTIFACTORY_PATH_PREFIX="",
    )
    assert resolve_repo_object_path(empty_settings, "file.pdf") == "file.pdf"

def test_artifact_file_url(test_settings):
    url = artifact_file_url(test_settings, "file.pdf")
    assert url == "https://artifactory.example.com/artifactory/test-repo/KB/articles/file.pdf"
    
    url_spaces = artifact_file_url(test_settings, "some folder/file.pdf")
    assert url_spaces == "https://artifactory.example.com/artifactory/test-repo/KB/articles/some%20folder/file.pdf"

def test_proxy_public_url(test_settings):
    url = proxy_public_url(test_settings, "KB/articles/file.pdf")
    assert url == "http://127.0.0.1:8000/external-page/KB/articles/file.pdf"
    
    url_spaces = proxy_public_url(test_settings, "KB/articles/some folder/file.pdf")
    assert url_spaces == "http://127.0.0.1:8000/external-page/KB/articles/some%20folder/file.pdf"

def test_proxy_base_href_for_html(test_settings):
    href = proxy_base_href_for_html(test_settings, "file.html")
    assert href == "http://127.0.0.1:8000/external-page/KB/articles/"
    
    href_nested = proxy_base_href_for_html(test_settings, "sub/dir/file.html")
    assert href_nested == "http://127.0.0.1:8000/external-page/KB/articles/sub/dir/"

def test_inject_html_base():
    base = "http://localhost:8000/proxy/"
    
    # Case 1: head exists
    html = "<html><head><title>Test</title></head><body>Hello</body></html>"
    expected = '<html><head><base href="http://localhost:8000/proxy/"><title>Test</title></head><body>Hello</body></html>'
    assert inject_html_base(html, base) == expected
    
    # Case 2: base already exists
    html_existing = '<html><head><base href="old"><title>Test</title></head><body>Hello</body></html>'
    expected_existing = '<html><head><base href="http://localhost:8000/proxy/"><title>Test</title></head><body>Hello</body></html>'
    assert inject_html_base(html_existing, base) == expected_existing
    
    # Case 3: no head tag, should prepend
    html_no_head = "<body>Hello</body>"
    expected_no_head = '<base href="http://localhost:8000/proxy/"><body>Hello</body>'
    assert inject_html_base(html_no_head, base) == expected_no_head

def test_guess_media_type():
    assert guess_media_type("file.html", None) == "text/html; charset=utf-8"
    assert guess_media_type("file.htm", "application/octet-stream") == "text/html; charset=utf-8"
    assert guess_media_type("file.css", None) == "text/css; charset=utf-8"
    assert guess_media_type("file.js", None) == "text/javascript; charset=utf-8"
    assert guess_media_type("file.json", None) == "application/json; charset=utf-8"
    assert guess_media_type("file.svg", None) == "image/svg+xml"
    assert guess_media_type("file.png", None) == "image/png"
    assert guess_media_type("file.jpg", None) == "image/jpeg"
    assert guess_media_type("file.jpeg", None) == "image/jpeg"
    assert guess_media_type("file.gif", None) == "image/gif"
    assert guess_media_type("file.webp", None) == "image/webp"
    assert guess_media_type("file.ico", None) == "image/x-icon"
    assert guess_media_type("file.pdf", None) == "application/pdf"
    assert guess_media_type("file.woff2", None) == "font/woff2"
    assert guess_media_type("file.woff", None) == "font/woff"
    assert guess_media_type("file.ttf", None) == "font/ttf"
    assert guess_media_type("file.xyz", "application/custom") == "application/custom"
    assert guess_media_type("file.xyz", None) == "application/octet-stream"

def test_is_html_media_type():
    assert is_html_media_type("text/html") is True
    assert is_html_media_type("application/xhtml+xml") is True
    assert is_html_media_type("text/html; charset=utf-8") is True
    assert is_html_media_type("image/png") is False
    assert is_html_media_type(None) is False

def test_storage_api_url(test_settings):
    assert storage_api_url(test_settings, "") == "https://artifactory.example.com/artifactory/api/storage/test-repo"
    assert storage_api_url(test_settings, "KB/articles/file.pdf") == "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles/file.pdf"

# Path-traversal validation tests (artifact_file_url / storage_api_url / PathTraversalError)
# live in tests/app/test_artifactory_path_traversal.py -- kept out of this file because its
# module-level @respx.mock usage currently fails to collect in this environment (pre-existing
# respx version mismatch), which would make those tests uncollectable too.

@respx.mock
@pytest.mark.asyncio
def test_list_storage_children(test_settings):
    async def run()-> None:
        url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles"
        mock_data = {
            "children": [
                {"uri": "/file1.pdf", "folder": False},
                {"uri": "/subdir", "folder": True}
            ]
        }
        respx.get(url).mock(return_value=httpx.Response(200, json=mock_data))
        
        children = await list_storage_children(test_settings, "KB/articles")
        assert len(children) == 2
        assert children[0]["uri"] == "/file1.pdf"
        assert children[0]["folder"] is False
        assert children[1]["folder"] is True
    asyncio.run(run())

@respx.mock
@pytest.mark.asyncio
def test_get_storage_item_metadata(test_settings):
    async def run()-> None:
        url = "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles/file.pdf"
        mock_data = {
            "created": "2023-10-27T10:00:00.000Z",
            "size": "1024"
        }
        respx.get(url).mock(return_value=httpx.Response(200, json=mock_data))
        
        # 1. Fetch metadata (cache miss)
        meta = await get_storage_item_metadata(test_settings, "file.pdf")
        assert meta == mock_data
        
        # 2. Fetch metadata again (should hit cache)
        respx.clear()
        meta2 = await get_storage_item_metadata(test_settings, "file.pdf")
        assert meta2 == mock_data
    asyncio.run(run())

@respx.mock
@pytest.mark.asyncio
def test_list_all_files_recursive_storage_api(test_settings):
    async def run()-> None:
        # Root: KB/articles
        respx.get("https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles").mock(
            return_value=httpx.Response(200, json={
                "children": [
                    {"uri": "/file1.pdf", "folder": False},
                    {"uri": "/sub", "folder": True}
                ]
            })
        )
        
        # Subdir: KB/articles/sub
        respx.get("https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles/sub").mock(
            return_value=httpx.Response(200, json={
                "children": [
                    {"uri": "/file2.pdf", "folder": False}
                ]
            })
        )
        
        files = await list_all_files_recursive_storage_api(test_settings, "KB/articles")
        assert files == ["KB/articles/file1.pdf", "KB/articles/sub/file2.pdf"]
    asyncio.run(run())

@respx.mock
@pytest.mark.asyncio
def test_fetch_artifact(test_settings):
    async def run()-> None:
        url = "https://artifactory.example.com/artifactory/test-repo/KB/articles/file.pdf"
        respx.get(url).mock(return_value=httpx.Response(200, content=b"PDF-DATA", headers={"content-type": "application/pdf"}))
        
        content, ct, status = await fetch_artifact(test_settings, "file.pdf")
        assert content == b"PDF-DATA"
        assert ct == "application/pdf"
        assert status == 200
    asyncio.run(run())

@respx.mock
@pytest.mark.asyncio
def test_rewrite_kb_article_assets(test_settings):
    async def run()-> None:
        html = (
            '<html><body>'
            '<div data-article-number="12345">'
            '<img src="000012345/images/image1.png" alt="Test Image 1" />'
            '<img src="000012345/images/image2.pdf" alt="Test PDF Asset" />'
            '</div>'
            '</body></html>'
        )
        
        # Search root: KB/articles
        respx.get("https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles").mock(
            return_value=httpx.Response(200, json={
                "children": [
                    {"uri": "/article_12345", "folder": True}
                ]
            })
        )
        
        # List bundle folder: KB/articles/article_12345
        respx.get("https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles/article_12345").mock(
            return_value=httpx.Response(200, json={
                "children": [
                    {"uri": "/images", "folder": True}
                ]
            })
        )
        
        # List images folder: KB/articles/article_12345/images
        respx.get("https://artifactory.example.com/artifactory/api/storage/test-repo/KB/articles/article_12345/images").mock(
            return_value=httpx.Response(200, json={
                "children": [
                    {"uri": "/image1.png", "folder": False},
                    {"uri": "/image2.pdf", "folder": False}
                ]
            })
        )
        
        rewritten = await rewrite_kb_article_assets(html, "KB/articles/index.html", test_settings)
        
        assert 'src="http://127.0.0.1:8000/external-page/KB/articles/article_12345/images/image1.png"' in rewritten
        assert '<embed type="application/pdf" src="http://127.0.0.1:8000/external-page/KB/articles/article_12345/images/image2.pdf"' in rewritten
    asyncio.run(run())
