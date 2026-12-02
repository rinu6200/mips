import pytest
import json
import time
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi import HTTPException
from fastapi.testclient import TestClient
from application import app
from app.config import get_settings
import routes.knowledgebase as kb

client = TestClient(app)
settings = get_settings()

@pytest.fixture(autouse=True)
def mock_kb_auth():
    with patch("routes.knowledgebase.validate_user_session", return_value={"email": "admin@mips.com", "groups": [kb._ADMIN_GROUP_ID]}):
        yield


# ============================================================================
# Pure Helpers
# ============================================================================

def test_kb_helpers():
    # 1. _link_stylesheet_is_print_only
    assert kb._link_stylesheet_is_print_only('<link rel="stylesheet" media="print" href="print.css">') is True
    assert kb._link_stylesheet_is_print_only('<link rel="stylesheet" media="screen" href="screen.css">') is False

    # 2. _unwrap_outer_print_media_block
    css_print = "@media print { body { color: black; } }"
    unwrapped = kb._unwrap_outer_print_media_block(css_print)
    assert "body { color: black; }" in unwrapped

    css_plain = "body { color: red; }"
    assert kb._unwrap_outer_print_media_block(css_plain) == css_plain

    # 3. _is_valid_view_id
    assert kb._is_valid_view_id("2f6aa56cb89ca74f") is True
    assert kb._is_valid_view_id("000001") is True
    assert kb._is_valid_view_id("bad!id") is False
    assert kb._is_valid_view_id("") is False

    # 4. _short_view_id_for_path
    vid = kb._short_view_id_for_path("Knowledgebase/Documents/Doc1.html")
    assert len(vid) == 16

    # 5. _normalize_article_number
    assert kb._normalize_article_number("000123", "path/000123.html") == "000123"
    assert kb._normalize_article_number(None, "Knowledgebase/Articles/Product/000456.html") == "000456"

    # 6. _extract_article_path_parts
    p_name, a_type = kb._extract_article_path_parts("Knowledgebase/Articles/MIPS_Core/HowTo/0001.html")
    assert "MIPS" in p_name or "Core" in p_name or "Articles" in p_name


# ============================================================================
# Catalog & Cache Endpoints
# ============================================================================

def test_kb_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200


@patch("routes.knowledgebase.get_catalog_html_and_all", new_callable=AsyncMock)
def test_kb_list_pages(mock_catalog):
    mock_catalog.return_value = (
        ["Knowledgebase/Documents/DocA.html", "Knowledgebase/Articles/ArtB.html"],
        ["Knowledgebase/Documents/DocA.html", "Knowledgebase/Documents/DocA.css"],
        "disk"
    )

    # 1. Simple list
    res = client.get("/api/pages")
    assert res.status_code == 200
    data = res.json()
    assert len(data["html"]) == 2

    # 2. With prefix
    res_prefix = client.get("/api/pages?prefix=Knowledgebase/Documents")
    assert res_prefix.status_code == 200
    assert len(res_prefix.json()["html"]) == 1

    # 3. Require assets
    res_assets = client.get("/api/pages?require_assets=true")
    assert res_assets.status_code == 200


def test_kb_catalog_refresh():
    with patch("routes.knowledgebase.invalidate_catalog_cache"), \
         patch("routes.knowledgebase._invalidate_all_render_cache_entries", return_value=3), \
         patch("routes.knowledgebase._invalidate_all_disk_cache_entries", return_value=5):
        res = client.post("/api/catalog/refresh")
        assert res.status_code == 200
        assert res.json()["status"] == "ok"


def test_kb_cache_invalidate_endpoints():
    # Invalidate path
    with patch("routes.knowledgebase._invalidate_render_cache_entry", return_value=True), \
         patch("routes.knowledgebase._invalidate_disk_cache_entry", return_value=True):
        res = client.post("/api/cache/invalidate?path=Knowledgebase/Doc.html")
        assert res.status_code == 200
        assert res.json()["status"] == "ok"

    # Invalidate path empty error
    res_err = client.post("/api/cache/invalidate?path=")
    assert res_err.status_code == 400

    # Invalidate all
    with patch("routes.knowledgebase._invalidate_all_render_cache_entries", return_value=1), \
         patch("routes.knowledgebase._invalidate_all_disk_cache_entries", return_value=2):
        res_all = client.post("/api/cache/invalidate-all")
        assert res_all.status_code == 200
        assert res_all.json()["status"] == "ok"


# ============================================================================
# Document & Article Metadata Endpoints
# ============================================================================

@patch("routes.knowledgebase.get_catalog_html_and_all", new_callable=AsyncMock)
def test_kb_documents_and_articles_metadata(mock_catalog):
    mock_catalog.return_value = (
        ["Knowledgebase/Documents/ProductA/Manual.html"],
        ["Knowledgebase/Documents/ProductA/Manual.html", "Knowledgebase/Documents/ProductA/Manual.css"],
        "disk"
    )
    kb._documents_metadata_cache.clear()
    kb._documents_scan_cache.clear()

    # /api/documents -> _list_document_metadata_impl scans via _scoped_document_catalog,
    # which calls list_all_files_recursive_storage_api (a flat list), not
    # get_catalog_html_and_all -- the mock above only covers /api/articles below.
    with patch(
        "routes.knowledgebase.list_all_files_recursive_storage_api",
        new_callable=AsyncMock,
        return_value=["Knowledgebase/Documents/ProductA/Manual.html", "Knowledgebase/Documents/ProductA/Manual.css"],
    ), patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock, return_value=(b"<html><head><title>Test Manual</title></head><body>Content</body></html>", "text/html", 200)):
        res_docs = client.get("/api/documents?prefix=Knowledgebase/Documents")
        assert res_docs.status_code == 200
        assert len(res_docs.json()["items"]) >= 1

        # /api/articles
        res_arts = client.get("/api/articles?require_assets=false&prefer_content_pages=false")
        assert res_arts.status_code == 200

    kb._documents_metadata_cache.clear()
    kb._documents_scan_cache.clear()


# ============================================================================
# View ID & External Page Endpoints
# ============================================================================

@pytest.mark.asyncio
async def test_kb_external_page_proxy():
    # 1. HTML page render
    with patch("routes.knowledgebase._build_merged_view_html", new_callable=AsyncMock, return_value="<html><body>Rendered</body></html>"), \
         patch("routes.knowledgebase._resolve_rendered_html_target", new_callable=AsyncMock, return_value=("Doc.html", b"", "text/html", 200)):
        res = await kb._view_rendered_html_for_path("Doc.html", settings)
        assert res.status_code == 200
        assert b"Rendered" in res.body

    # 2. Non-html artifact fetch
    with patch("routes.knowledgebase._resolve_rendered_html_target", new_callable=AsyncMock, return_value=("Doc.pdf", b"pdf content", "application/pdf", 200)):
        res_pdf = await kb._view_rendered_html_for_path("Doc.pdf", settings)
        assert res_pdf.status_code == 200
        assert res_pdf.body == b"pdf content"

    # 3. 404 from artifactory
    with patch("routes.knowledgebase._resolve_rendered_html_target", new_callable=AsyncMock, return_value=("missing.bin", b"", "text/plain", 404)):
        with pytest.raises(HTTPException) as exc:
            await kb._view_rendered_html_for_path("missing.bin", settings)
        assert exc.value.status_code == 404


def test_kb_view_and_download_id_routes():
    # 1. Invalid view id
    res_inv = client.get("/api/view-id/invalid!id")
    assert res_inv.status_code == 400

    res_inv_dl = client.get("/api/download-id/invalid!id")
    assert res_inv_dl.status_code == 400

    # 2. Unknown view id
    with patch("routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock, return_value=None):
        res_unknown = client.get("/api/view-id/2f6aa56cb89ca74f")
        assert res_unknown.status_code == 404

    # 3. Valid view id
    from fastapi import Response
    with patch("routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock, return_value="Knowledgebase/Doc.html"), \
         patch("routes.knowledgebase._view_rendered_html_for_path", new_callable=AsyncMock, return_value=Response(content=b"OK", media_type="text/html")), \
         patch("routes.knowledgebase._download_rendered_html_for_path", new_callable=AsyncMock, return_value=Response(content=b"DL", media_type="text/html")):
        
        res_view = client.get("/api/view-id/2f6aa56cb89ca74f")
        assert res_view.status_code == 200
        assert res_view.content == b"OK"

        res_dl = client.get("/api/download-id/2f6aa56cb89ca74f")
        assert res_dl.status_code == 200
        assert res_dl.content == b"DL"


def test_kb_get_document_details():
    # 1. Invalid view id
    res_inv = client.get("/api/documents/invalid!id")
    assert res_inv.status_code == 400

    # 2. Unknown view id
    with patch("routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock, return_value=None):
        res_unknown = client.get("/api/documents/2f6aa56cb89ca74f")
        assert res_unknown.status_code == 404

    # 3. Doxygen sub-page (e.g. the "Modules" tab) has its own generic <title> --
    # the endpoint should return the bundle's index.html ("Main Page") title instead,
    # so the displayed title/browser tab stays constant across every page in the bundle.
    bundle_dir = "Knowledgebase/Documents/ASIP DESIGNER/U-2023.06/chkrs_cpp_api"
    modules_path = f"{bundle_dir}/modules.html"
    index_path = f"{bundle_dir}/index.html"

    async def fetch_bundle_page(_settings, path, **_kwargs):
        if path == modules_path:
            return b"<html><head><title>Modules</title></head><body></body></html>", "text/html", 200
        if path == index_path:
            return (
                b"<html><head><title>Checkers C++ API reference documentation version "
                b"ASIP-U-2023.06-SP1</title></head><body></body></html>",
                "text/html",
                200,
            )
        return None, "", 404

    with patch(
        "routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock, return_value=modules_path
    ), patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock, side_effect=fetch_bundle_page):
        res_html = client.get("/api/documents/2f6aa56cb89ca74f")
        assert res_html.status_code == 200
        data = res_html.json()
        assert data["title"] == "Checkers C++ API reference documentation version ASIP-U-2023.06-SP1"
        assert data["product"] == "ASIP DESIGNER"
        assert data["release"] == "U-2023.06"
        assert data["document_type"] == "HTML"

    # 3b. The index page itself isn't redirected to anything (it already is the "Main
    # Page") and a page with no index.html sibling keeps showing its own real title.
    with patch(
        "routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock, return_value=index_path
    ), patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock, side_effect=fetch_bundle_page):
        res_index = client.get("/api/documents/2f6aa56cb89ca74f")
        assert res_index.json()["title"] == "Checkers C++ API reference documentation version ASIP-U-2023.06-SP1"

    lone_path = "Knowledgebase/Documents/ASIP DESIGNER/U-2023.06/standalone.html"

    async def fetch_lone_page(_settings, path, **_kwargs):
        if path == lone_path:
            return b"<html><head><title>Standalone Page</title></head><body></body></html>", "text/html", 200
        return None, "", 404  # no index.html/.htm sibling in this folder

    with patch(
        "routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock, return_value=lone_path
    ), patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock, side_effect=fetch_lone_page):
        res_lone = client.get("/api/documents/2f6aa56cb89ca74f")
        assert res_lone.json()["title"] == "Standalone Page"

    # 4. PDF document -- no HTML <title> to read, so title falls back to a
    # readable filename stem; product/release still come from the path.
    pdf_path = "Knowledgebase/Documents/ASIP DESIGNER/U-2023.06/chkrs_interf-manual.pdf"
    with patch(
        "routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock, return_value=pdf_path
    ):
        res_pdf = client.get("/api/documents/179d21e60559a806")
        assert res_pdf.status_code == 200
        data = res_pdf.json()
        assert data["title"] == "chkrs interf-manual"
        assert data["product"] == "ASIP DESIGNER"
        assert data["release"] == "U-2023.06"
        assert data["document_type"] == "PDF"


# ============================================================================
# Additional Knowledgebase Link Extraction, Asset Inlining & Rendering Tests
# ============================================================================

@pytest.mark.asyncio
async def test_kb_list_internal_links_by_view_id():
    html_sample = (
        '<html><body>'
        '<h1>Source Doc</h1>'
        '<a href="target.html" data-view-id="1234567812345678">Target Link</a>'
        '<a href="other.pdf">PDF Link</a>'
        '<a href="#section">Anchor</a>'
        '</body></html>'
    )
    target_sample = '<html><head><title>Target Article</title></head><body>Content</body></html>'

    async def mock_resolve(vid, s):
        if vid == "2f6aa56cb89ca74f":
            return "Knowledgebase/Source.html"
        elif vid == "1234567812345678":
            return "Knowledgebase/Target.html"
        return None

    async def mock_build_html(path, s):
        if "Source" in path:
            return html_sample
        return target_sample

    with patch("routes.knowledgebase._resolve_article_path_from_view_id", side_effect=mock_resolve), \
         patch("routes.knowledgebase._build_merged_view_html", side_effect=mock_build_html):

        res = client.get("/api/view-id/2f6aa56cb89ca74f/links")
        assert res.status_code == 200
        data = res.json()
        assert "links" in data
        assert len(data["links"]) >= 1
        assert data["links"][0]["target_view_id"] == "1234567812345678"


@pytest.mark.asyncio
async def test_kb_inline_assets_and_helpers():
    html_input = (
        '<html><head>'
        '<link rel="stylesheet" href="style.css">'
        '<script src="script.js"></script>'
        '</head><body>'
        '<img src="photo.png">'
        '<a href="relative.html">Relative</a>'
        '</body></html>'
    )

    async def mock_fetch_asset(s, path):
        if path.endswith(".css"):
            return (b"body { color: blue; }", "text/css")
        elif path.endswith(".js"):
            return (b"console.log('hi');", "application/javascript")
        elif path.endswith(".png"):
            return (b"\x89PNG\r\n\x1a\n", "image/png")
        return (None, "")

    async def mock_fetch_art(path, *args, **kwargs):
        return (b"p { margin: 0; }", "text/css", 200)

    with patch("routes.knowledgebase._fetch_asset_safe", side_effect=mock_fetch_asset), \
         patch("routes.knowledgebase.fetch_artifact", side_effect=mock_fetch_art):
        inlined = await kb._inline_assets(html_input, "Knowledgebase/Doc.html", settings)
        assert "<style" in inlined
        assert "console.log" in inlined

    # _append_article_bundle_css & js
    manifest = ["Knowledgebase/Articles/Prod/Art1/extra.css", "Knowledgebase/Articles/Prod/Art1/menu.js"]
    html_with_css = await kb._append_article_bundle_css(
        "<html><head></head><body></body></html>",
        "Knowledgebase/Articles/Prod/Art1/Doc.html",
        settings,
        manifest,
        set()
    )
    assert isinstance(html_with_css, str)

    html_with_js = await kb._append_article_bundle_js(
        "<html><body></body></html>",
        "Knowledgebase/Articles/Prod/Art1/Doc.html",
        settings,
        manifest,
        set()
    )
    assert isinstance(html_with_js, str)

    # _expand_css_text_imports
    css_with_import = '@import url("imported.css"); p { margin: 0; }'
    expanded = await kb._expand_css_text_imports(
        css_with_import,
        "Knowledgebase/style.css",
        settings
    )
    assert "margin: 0" in expanded

    # _rewrite_internal_html_hrefs_to_merged_view
    rewritten = kb._rewrite_internal_html_hrefs_to_merged_view(
        '<a href="other.html">Other</a>',
        "Knowledgebase/Doc.html",
        settings
    )
    assert 'data-view-id=' in rewritten or '/api/view-id/' in rewritten or 'href=' in rewritten

    links = (
        '<a href="#section">Hash</a>'
        '<a href="mailto:user@example.com">Mail</a>'
        '<a href="/api/view-id/ABCDEF0123456789">Existing</a>'
        '<a href="other.html?mode=1">Query</a>'
        '<a href="chapter.html#page/next.html">Topic</a>'
    )
    rewritten_links = kb._rewrite_internal_html_hrefs_to_merged_view(
        links,
        "Knowledgebase/Doc.html",
        settings
    )
    assert 'href="#section"' in rewritten_links
    assert 'href="mailto:user@example.com"' in rewritten_links
    assert 'href="abcdef0123456789" data-view-id="abcdef0123456789"' in rewritten_links
    assert rewritten_links.count("data-view-id=") == 3


@pytest.mark.asyncio
async def test_kb_inline_assets_limits_wrong_types_and_pdf():
    html_input = (
        '<html><head><link rel="stylesheet" media="print" href="/proxy/style.css">'
        '<script src="/proxy/large.js"></script></head><body>'
        '<img src="/proxy/text.png">'
        '<embed src="/proxy/manual.pdf" type="application/pdf">'
        '<img src="relative.png"></body></html>'
    )
    refs = {
        "/proxy/style.css": ("repo/style.css", True),
        "/proxy/large.js": ("repo/large.js", True),
        "/proxy/text.png": ("repo/text.png", True),
        "/proxy/manual.pdf": ("repo/manual.pdf", True),
        "relative.png": ("repo/relative.png", False),
    }

    async def fetch_asset(_settings, path):
        return {
            "repo/style.css": (b"@media print { p { color: black; } }", "text/css"),
            "repo/large.js": (b"x" * 101, "application/javascript"),
            "repo/text.png": (b"text", "text/plain"),
            "repo/manual.pdf": (b"%PDF-1.0", "application/pdf"),
            "repo/relative.png": (None, ""),
        }[path]

    with patch("routes.knowledgebase._resolve_asset_ref", side_effect=lambda _s, _p, ref: refs[ref]), \
         patch("routes.knowledgebase._repo_path_from_proxy_src", side_effect=lambda _s, ref: refs[ref][0]), \
         patch("routes.knowledgebase._fetch_asset_safe", side_effect=fetch_asset), \
         patch("routes.knowledgebase._expand_css_text_imports", new_callable=AsyncMock, side_effect=lambda css, *_args: css), \
         patch("routes.knowledgebase._INLINE_MAX_ASSET_BYTES", 100):
        output = await kb._inline_assets(html_input, "Knowledgebase/Doc.html", settings, for_download=True)

    assert '<style type="text/css" media="screen, print">' in output
    assert "color: black" in output
    assert "large.js" not in output
    assert "text.png" not in output
    assert "data:application/pdf;base64," in output
    assert 'src="relative.png"' in output


@pytest.mark.asyncio
async def test_kb_inline_assets_skips_unusable_proxy_assets_and_obeys_job_limits():
    html_input = (
        '<link rel="icon" href="/proxy/icon.ico">'
        '<link rel="stylesheet" href="/proxy/missing.css">'
        '<script src="/proxy/missing.js"></script>'
        '<img src="/proxy/text.png">'
        '<img src="/proxy/large.png">'
        '<embed src="/proxy/not-a-pdf.pdf" type="application/pdf">'
        '<img src="relative.png">'
    )
    refs = {
        "/proxy/missing.css": ("repo/missing.css", True),
        "/proxy/missing.js": ("repo/missing.js", True),
        "/proxy/text.png": ("repo/text.png", True),
        "/proxy/large.png": ("repo/large.png", True),
        "/proxy/not-a-pdf.pdf": ("repo/not-a-pdf.pdf", True),
        "relative.png": (None, False),
    }

    async def fetch_asset(_settings, path):
        return {
            "repo/missing.css": (None, ""),
            "repo/missing.js": (None, ""),
            "repo/text.png": (b"text", "text/plain"),
            "repo/large.png": (b"larger-than-limit", "image/png"),
            "repo/not-a-pdf.pdf": (b"not pdf content", "text/plain"),
        }[path]

    with patch("routes.knowledgebase._resolve_asset_ref", side_effect=lambda _s, _p, ref: refs[ref]), \
         patch("routes.knowledgebase._repo_path_from_proxy_src", side_effect=lambda _s, ref: refs[ref][0]), \
         patch("routes.knowledgebase._fetch_asset_safe", side_effect=fetch_asset), \
         patch("routes.knowledgebase.guess_media_type", return_value="text/plain"), \
         patch("routes.knowledgebase._INLINE_MAX_ASSET_BYTES", 4), \
         patch("routes.knowledgebase._INLINE_PDF_MAX_BYTES", 100):
        output = await kb._inline_assets(html_input, "Knowledgebase/Doc.html", settings)

    assert "/proxy/missing.css" not in output
    assert "/proxy/missing.js" not in output
    assert "/proxy/text.png" not in output
    assert "/proxy/large.png" not in output
    assert "/proxy/not-a-pdf.pdf" not in output
    assert 'src="relative.png"' in output
    assert "/proxy/icon.ico" in output


# ============================================================================
# Additional Deep Coverage for routes/knowledgebase.py
# ============================================================================

def test_kb_manifest_cached_index_items():
    # 1. Manifest file is None
    with patch("app.config.Settings.manifest_file", return_value=None):
        assert kb._get_cached_index_items_from_manifest() is None

    # 2. Manifest file exists and parses properly
    mock_file = MagicMock()
    manifest_data = {
        "files": [
            "Knowledgebase/Articles/ProductA/000100.html",
            "Knowledgebase/Articles/ProductB/readme.txt",
            "OtherFolder/file.html",
        ]
    }
    mock_file.read_text.return_value = json.dumps(manifest_data)
    with patch("app.config.Settings.manifest_file", return_value=mock_file), \
         patch.dict(kb._articles_index_items_cache, {}, clear=True):
        items, source = kb._get_cached_index_items_from_manifest()
        assert len(items) == 1
        assert items[0]["article_number"] == "000100"
        assert "manifest-fast-cached" in source

        # 3. Cache hit
        items_hit, _ = kb._get_cached_index_items_from_manifest()
        assert len(items_hit) == 1

    # 4. Manifest read exception handled gracefully
    mock_file_err = MagicMock()
    mock_file_err.read_text.side_effect = Exception("Read failed")
    with patch("app.config.Settings.manifest_file", return_value=mock_file_err), \
         patch.dict(kb._articles_index_items_cache, {}, clear=True):
        assert kb._get_cached_index_items_from_manifest() is None


def test_kb_stylesheet_and_html_injection_helpers():
    # _collect_stylesheet_href_refs
    html_sample = (
        '<link rel="stylesheet" href="main.css">'
        '<link rel="icon" href="fav.ico">'
        '<link rel="stylesheet" href="sub/theme.css">'
    )
    refs = kb._collect_stylesheet_href_refs(html_sample, "Knowledgebase/Doc.html", settings)
    assert any("main.css" in r for r in refs)

    # _insert_before_head_close
    html_head = "<html><head><title>Test</title></head><body></body></html>"
    inj_head = kb._insert_before_head_close(html_head, "<style>/* injected */</style>")
    assert "<style>/* injected */</style></head>" in inj_head

    html_body = "<html><body><h1>Hello</h1></body></html>"
    inj_body = kb._insert_before_head_close(html_body, "<style>/* injected */</style>")
    assert "<body><style>/* injected */</style>" in inj_body

    html_bare = "<div>Just a div</div>"
    inj_bare = kb._insert_before_head_close(html_bare, "<style>/* injected */</style>")
    assert inj_bare.startswith("<style>/* injected */</style>")

    # _sort_article_bundle_js_paths
    paths = [
        "bundle/pairs/pair10.js",
        "bundle/scripts/main.js",
        "bundle/pairs/pair2.js",
        "bundle/scripts/init.js",
    ]
    sorted_paths = kb._sort_article_bundle_js_paths(paths)
    assert sorted_paths[0] == "bundle/scripts/init.js"
    assert sorted_paths[1] == "bundle/scripts/main.js"
    assert sorted_paths[2] == "bundle/pairs/pair2.js"
    assert sorted_paths[3] == "bundle/pairs/pair10.js"


@pytest.mark.asyncio
async def test_kb_append_article_bundle_scripts_and_styles():
    test_settings = get_settings()
    article = "Knowledgebase/Articles/Guide.html"
    manifest = [
        "Knowledgebase/Articles/Guide/scripts/main.js",
        "Knowledgebase/Articles/Guide/pairs/pair10.js",
        "Knowledgebase/Articles/Guide/pairs/pair2.js",
        "Knowledgebase/Articles/Guide/scripts/already.js",
        "Knowledgebase/Articles/Guide/css/theme.css",
        "Knowledgebase/Articles/Guide/css/linked.css",
    ]

    async def fetch_js(_settings, path):
        if path.endswith("already.js"):
            return b"", "application/javascript", 200
        if path.endswith("pair10.js"):
            raise RuntimeError("offline")
        return path.encode(), "application/javascript", 200

    with patch("routes.knowledgebase.fetch_artifact", side_effect=fetch_js), patch.object(
        kb, "_BUNDLE_APPEND_MAX_TOTAL_BYTES", 10000
    ):
        appended = await kb._append_article_bundle_js(
            "<html><body>Article</body></html>",
            article,
            test_settings,
            manifest + [None],
            {"Knowledgebase/Articles/Guide/scripts/already.js"},
        )

    assert appended.index("scripts/main.js") < appended.index("pairs/pair2.js")
    assert "pairs/pair10.js" not in appended
    assert appended.index("pairs/pair2.js") < appended.lower().index("</body>")

    async def fetch_css(_settings, path):
        if path.endswith("linked.css"):
            return None, "text/css", 404
        return b"body { color: red; }", "text/css", 200

    with patch("routes.knowledgebase.fetch_artifact", side_effect=fetch_css):
        styled = await kb._append_article_bundle_css(
            "<html><head></head><body></body></html>",
            article,
            test_settings,
            manifest,
            {"Knowledgebase/Articles/Guide/css/linked.css"},
        )

    assert "body { color: red; }" in styled
    assert styled.index("<style") < styled.index("</head>")

    assert await kb._append_article_bundle_js(
        "<html></html>", "Knowledgebase/Documents/readme.html", test_settings, manifest, set()
    ) == "<html></html>"
    assert await kb._append_article_bundle_css(
        "<html></html>", "Knowledgebase/Documents/readme.html", test_settings, manifest, set()
    ) == "<html></html>"


def test_kb_bundle_asset_detection_and_view_id_cache():
    test_settings = get_settings()
    assert not kb._has_bundle_assets("Guide", ["Guide/scripts/app.js"])
    assert not kb._has_bundle_assets("Guide.html", ["Guide/readme.txt"])
    assert kb._has_bundle_assets("Guide.html", ["Guide/images/chart.svg"])

    key = kb._short_view_id_cache_key(test_settings)
    kb._short_view_id_cache.pop(key, None)
    first = "Knowledgebase/Articles/Guide.html"
    second = "Knowledgebase/Articles/Other.html"
    kb._remember_short_view_id_paths(test_settings, [first, " ", None])
    kb._remember_short_view_id_paths(test_settings, [second, first])

    mapping = kb._short_view_id_cache[key][1]
    assert mapping[kb._short_view_id_for_path(first)] == first
    assert mapping[kb._short_view_id_for_path(second)] == second
    kb._short_view_id_cache.pop(key, None)


@pytest.mark.asyncio
async def test_kb_document_metadata_handles_catalog_failures_and_row_fallbacks():
    test_settings = get_settings()
    kb._documents_metadata_cache.clear()
    kb._documents_scan_cache.clear()
    paths = [
        "Knowledgebase/Documents/Guide.html",
        "Knowledgebase/Documents/Guide/Chapter.html",
        "Knowledgebase/Documents/Loose_Name.html",
    ]
    with patch("routes.knowledgebase.list_all_files_recursive_storage_api", new_callable=AsyncMock, return_value=paths), \
         patch(
             "routes.knowledgebase.fetch_artifact",
             new_callable=AsyncMock,
             side_effect=[
                 (b'<html><body data-article-number="123456" data-product="P"></body></html>', "text/html", 200),
                 (None, "", 404),
             ],
         ):
        result = await kb._list_document_metadata_impl(
            prefix="Knowledgebase/Documents",
            page=1,
            page_size=1000,
            require_assets=False,
            prefer_content_pages=False,
            settings=test_settings,
        )

    assert result["count"] == 3
    live = next(item for item in result["items"] if item["path"].endswith("Guide.html"))
    assert live["document_number"] == "123456"
    assert live["product"] == "P"
    fallback = next(item for item in result["items"] if item["path"].endswith("Loose_Name.html"))
    assert fallback["title"] == "Loose Name"
    assert fallback["metadata_source"] == "manifest-fallback"

    kb._documents_metadata_cache.clear()
    kb._documents_scan_cache.clear()
    with patch(
        "routes.knowledgebase.list_all_files_recursive_storage_api",
        new_callable=AsyncMock,
        side_effect=RuntimeError("catalog unavailable"),
    ):
        failed_catalog = await kb._list_document_metadata_impl(
            prefix="Knowledgebase/Documents",
            page=1,
            page_size=10,
            require_assets=False,
            prefer_content_pages=False,
            settings=test_settings,
        )
    assert failed_catalog["count"] == 0
    assert failed_catalog["items"] == []
    kb._documents_scan_cache.clear()


@pytest.mark.asyncio
async def test_kb_document_metadata_uses_bundle_wrapper_and_cache():
    test_settings = get_settings()
    kb._documents_metadata_cache.clear()
    kb._documents_scan_cache.clear()
    wrapper = "Knowledgebase/Documents/Guide.html"
    chapter_one = "Knowledgebase/Documents/Guide/01.html"
    chapter_two = "Knowledgebase/Documents/Guide/02.html"
    paths = [wrapper, chapter_one, chapter_two]
    all_files = paths + [
        "Knowledgebase/Documents/Guide/01.css",
        "Knowledgebase/Documents/Guide/02.js",
    ]

    async def fetch_metadata(_settings, path, **_kwargs):
        if path == wrapper:
            return (
                b'<html><head><title>Guide Wrapper</title></head><body data-article-number="654321" data-product="Core"></body></html>',
                "text/html",
                200,
            )
        if path == chapter_one:
            return b"<html><head><title>Chapter One</title></head><body>Text</body></html>", "text/html", 200
        if path == chapter_two:
            return None, "", 404
        return None, "", 404

    # _list_document_metadata_impl scans via _scoped_document_catalog, which calls
    # list_all_files_recursive_storage_api (a flat list), not get_catalog_html_and_all.
    with patch(
        "routes.knowledgebase.list_all_files_recursive_storage_api", new_callable=AsyncMock, return_value=all_files
    ) as catalog, patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock, side_effect=fetch_metadata):
        result = await kb._list_document_metadata_impl(
            prefix="Knowledgebase/Documents",
            page=1,
            page_size=1000,
            require_assets=True,
            prefer_content_pages=True,
            settings=test_settings,
        )
        cached = await kb._list_document_metadata_impl(
            prefix="Knowledgebase/Documents",
            page=1,
            page_size=1000,
            require_assets=True,
            prefer_content_pages=True,
            settings=test_settings,
        )

    assert result == cached
    assert catalog.await_count == 1
    assert result["count"] == 1
    item = result["items"][0]
    assert item["path"] == wrapper
    assert item["document_number"] == "654321"
    assert item["product"] == "Core"
    assert item["title"] == "Guide Wrapper"

    kb._documents_metadata_cache.clear()
    kb._documents_scan_cache.clear()


@pytest.mark.asyncio
async def test_kb_view_id_resolution_fallbacks():
    test_settings = get_settings()

    # 1. In-memory cache hit
    key = kb._short_view_id_cache_key(test_settings)
    kb._short_view_id_cache[key] = (time.time() + 60, {"vid123": "Knowledgebase/Articles/Test.html"})
    found = await kb._resolve_article_path_from_view_id("vid123", test_settings)
    assert found == "Knowledgebase/Articles/Test.html"

    # 2. Cache miss -> resolve_article_view_id succeeds
    kb._short_view_id_cache.clear()
    with patch("routes.articles_index.resolve_article_view_id", new_callable=AsyncMock, return_value="Knowledgebase/FromIndex.html"):
        found2 = await kb._resolve_article_path_from_view_id("vid_idx", test_settings)
        assert found2 == "Knowledgebase/FromIndex.html"

    # 3. resolve_article_view_id raises exception -> falls back to manifest
    mock_mf = MagicMock()
    mock_mf.read_text.return_value = json.dumps({"files": ["Knowledgebase/Articles/FromManifest.html"]})
    with patch("routes.articles_index.resolve_article_view_id", new_callable=AsyncMock, side_effect=Exception("Failed")), \
         patch("app.config.Settings.manifest_file", return_value=mock_mf):
        target_vid = kb._short_view_id_for_path("Knowledgebase/Articles/FromManifest.html")
        found3 = await kb._resolve_article_path_from_view_id(target_vid, test_settings)
        assert found3 == "Knowledgebase/Articles/FromManifest.html"

    kb._short_view_id_cache.clear()
    catalog_path = "Knowledgebase/Articles/FromCatalog.html"
    with patch("routes.articles_index.resolve_article_view_id", new_callable=AsyncMock, return_value=None), \
         patch("app.config.Settings.manifest_file", return_value=None), \
         patch(
             "routes.knowledgebase.get_catalog_html_and_all",
             new_callable=AsyncMock,
             return_value=([], ["/Other/ignored.html", f"/{catalog_path}", catalog_path], "catalog"),
         ):
        catalog_vid = kb._short_view_id_for_path(catalog_path)
        found4 = await kb._resolve_article_path_from_view_id(catalog_vid, test_settings)
    assert found4 == catalog_path


def test_kb_download_link_rewriters():
    test_settings = get_settings()
    test_settings.STARLING_API_BASE_URL = "https://backend.mips.com"

    # _absolutize_view_id_links_for_download
    html_raw = (
        '<a href="/api/view-id/1234567812345678">Link 1</a>'
        '<a href="/api/view-rendered/Knowledgebase/Articles/doc.html?q=1#sec">Legacy Link</a>'
    )
    abs_html = kb._absolutize_view_id_links_for_download(html_raw, test_settings)
    assert "https://backend.mips.com/api/view-id/1234567812345678" in abs_html
    assert "https://backend.mips.com" in abs_html

    # _materialize_data_view_id_links_for_download
    html_data_vid = '<a href="#" data-view-id="1234567812345678">Data View</a>'
    mat_html = kb._materialize_data_view_id_links_for_download(html_data_vid, test_settings)
    assert 'href="https://backend.mips.com' in mat_html


def test_kb_scroll_fix_and_cleanup():
    # _strip_inlined_script_blocks_for_view only removes WebWorks' own TOC-hijack
    # script (matched by its sessionStorage signature) -- not every <script> block,
    # which previously also disabled unrelated legitimate JS (e.g. DataTables) sharing
    # the page with a WebWorks wrapper.
    html_with_hijack_script = (
        "<div>Text</div>"
        "<script type='text/javascript'>window.sessionStorage['WebWorks_Connect_Data'] = 1;</script>"
    )
    stripped = kb._strip_inlined_script_blocks_for_view(html_with_hijack_script)
    assert "<script" not in stripped
    assert "Text" in stripped

    html_with_unrelated_script = "<div>Text</div><script type='text/javascript'>alert(1);</script>"
    unchanged = kb._strip_inlined_script_blocks_for_view(html_with_unrelated_script)
    assert "<script" in unchanged
    assert "alert(1)" in unchanged

    # _inject_merged_view_scroll_fix
    html_no_head = "<div>Body content</div>"
    injected = kb._inject_merged_view_scroll_fix(html_no_head)
    assert "starling-merged-view-layout-v2" in injected

    # Already has fix
    assert kb._inject_merged_view_scroll_fix(injected) == injected

    # _strip_offline_unwanted_markup
    unwanted = (
        '<div>Content</div>'
        '<script src="https://c.disquscdn.com/embed.js"></script>'
        '<div id="disqus_thread"></div>'
        '<iframe src="https://platform.twitter.com/widgets.js"></iframe>'
    )
    cleaned = kb._strip_offline_unwanted_markup(unwanted)
    assert "disquscdn" not in cleaned
    assert "disqus_thread" not in cleaned
    assert "twitter" not in cleaned


def test_kb_repo_path_from_proxy_src():
    test_settings = get_settings()
    test_settings.STARLING_API_BASE_URL = "https://backend.mips.com"
    test_settings.PROXY_ROUTE_PREFIX = "/external-page"

    # data: URI returns None
    assert kb._repo_path_from_proxy_src(test_settings, "data:image/png;base64,...") is None

    # Full public url
    src_full = "https://backend.mips.com/external-page/Knowledgebase/Images/pic.png"
    assert kb._repo_path_from_proxy_src(test_settings, src_full) == "Knowledgebase/Images/pic.png"

    # Relative path
    src_rel = "/external-page/Knowledgebase/Docs/guide.html?param=1"
    assert kb._repo_path_from_proxy_src(test_settings, src_rel) == "Knowledgebase/Docs/guide.html"


@pytest.mark.asyncio
async def test_kb_fetch_asset_safe_and_css_imports():
    test_settings = get_settings()

    # 1. _fetch_asset_safe: exception
    with patch("routes.knowledgebase.fetch_artifact", side_effect=Exception("Timeout")):
        c, ct = await kb._fetch_asset_safe(test_settings, "path.css")
        assert c is None
        assert ct == ""

    # 2. _fetch_asset_safe: 404
    with patch("routes.knowledgebase.fetch_artifact", return_value=(None, "", 404)):
        c, ct = await kb._fetch_asset_safe(test_settings, "missing.css")
        assert c is None

    # 3. _fetch_asset_safe: 200
    with patch("routes.knowledgebase.fetch_artifact", return_value=(b"body { margin: 0; }", "text/css", 200)):
        c, ct = await kb._fetch_asset_safe(test_settings, "ok.css")
        assert c == b"body { margin: 0; }"
        assert ct == "text/css"

    # 4. _expand_css_text_imports: depth > 14
    css_deep = await kb._expand_css_text_imports("deep", "path.css", test_settings, depth=15)
    assert css_deep == "deep"

    # 5. _expand_css_text_imports: external URL
    css_ext = '@import "https://fonts.googleapis.com/css"; body { color: red; }'
    expanded_ext = await kb._expand_css_text_imports(css_ext, "path.css", test_settings)
    assert "external @import" in expanded_ext


@pytest.mark.asyncio
async def test_kb_rendered_html_target_and_disk_cache():
    test_settings = get_settings()

    # 1. index.html missing -> resolves sibling
    with patch("routes.knowledgebase.fetch_artifact", side_effect=[
        (None, "", 404),
        (b"<html><body>Sibling content</body></html>", "text/html", 200),
    ]), patch("routes.knowledgebase.list_all_files_recursive_storage_api", new_callable=AsyncMock, return_value=["Knowledgebase/Docs/Chapter1.html"]):
        tgt, content, ctype, status = await kb._resolve_rendered_html_target("Knowledgebase/Docs/index.html", test_settings)
        assert "Chapter1.html" in tgt
        assert status == 200

    # 2. _build_merged_view_html: disk cache hit
    with patch("routes.knowledgebase._get_cached_merged_html_from_disk", return_value="<html><head></head><body>Cached disk HTML</body></html>"):
        html = await kb._build_merged_view_html("Knowledgebase/Cached.html", test_settings)
        assert "Cached disk HTML" in html


@pytest.mark.asyncio
async def test_kb_proxy_external_page_endpoints():
    test_settings = get_settings()

    # 1. Empty path -> 404
    with pytest.raises(HTTPException) as exc_empty:
        await kb._view_rendered_html_for_path("", test_settings)
    assert exc_empty.value.status_code == 404

    # 2. Non-HTML asset (binary / image)
    with patch("routes.knowledgebase._resolve_rendered_html_target", new_callable=AsyncMock, return_value=("Knowledgebase/Images/logo.png", b"\x89PNG\r\n\x1a\n", "image/png", 200)):
        res_png = await kb._view_rendered_html_for_path("Knowledgebase/Images/logo.png", test_settings)
        assert res_png.status_code == 200
        assert res_png.media_type == "image/png"

    # 3. Artifactory 404
    with patch("routes.knowledgebase._resolve_rendered_html_target", new_callable=AsyncMock, return_value=("missing.png", None, "", 404)):
        with pytest.raises(HTTPException) as exc_404:
            await kb._view_rendered_html_for_path("Knowledgebase/missing.png", test_settings)
        assert exc_404.value.status_code == 404

    # 4. Artifactory 500 -> 502
    with patch("routes.knowledgebase._resolve_rendered_html_target", new_callable=AsyncMock, return_value=("error.png", None, "", 500)):
        with pytest.raises(HTTPException) as exc_502:
            await kb._view_rendered_html_for_path("Knowledgebase/error.png", test_settings)
        assert exc_502.value.status_code == 502


@pytest.mark.asyncio
async def test_kb_download_and_view_rendered_endpoints():
    test_settings = get_settings()

    # 1. Download rendered html
    with patch("routes.knowledgebase._resolve_rendered_html_target", new_callable=AsyncMock, return_value=("Knowledgebase/Art.html", b"<html><body>Art</body></html>", "text/html", 200)), \
         patch("routes.knowledgebase._build_merged_view_html", new_callable=AsyncMock, return_value="<html><body>Rendered Download</body></html>"):
        res_dl = await kb._download_rendered_html_for_path("Knowledgebase/Art.html", test_settings)
        assert res_dl.status_code == 200
        assert "attachment" in res_dl.headers.get("content-disposition", "")
        assert b"Rendered Download" in res_dl.body

    # 2. View rendered html
    with patch("routes.knowledgebase._resolve_rendered_html_target", new_callable=AsyncMock, return_value=("Knowledgebase/Art.html", b"<html><body>Art</body></html>", "text/html", 200)), \
         patch("routes.knowledgebase._build_merged_view_html", new_callable=AsyncMock, return_value="<html><body>Rendered View</body></html>"):
        res_vw = await kb._view_rendered_html_for_path("Knowledgebase/Art.html", test_settings)
        assert res_vw.status_code == 200
        assert "attachment" not in res_vw.headers.get("content-disposition", "")
        assert b"Rendered View" in res_vw.body

