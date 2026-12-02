"""
Documents listing and details for bundled documentation (WebWorks guides, Doxygen manuals):

- Release-level index.htm(l) files are WebWorks Connect help-viewer shells (the release's
  documentation-set landing page). They stay listed, and open as a static landing page
  linking each guide's first page instead of the JS shell.
- A WebWorks guide page (<title>wwparcel.html) is listed as the first page of its own
  table of contents, not the alphabetically-first file in its folder.
- GET /api/documents/{view_id} titles a bundle sub-page with its bundle's title, but never
  borrows the release-level index's title for release-level documents.
"""

import pytest
from unittest.mock import patch, AsyncMock

from fastapi.testclient import TestClient

import routes.knowledgebase as kb
from app.config import get_settings
from application import app

settings = get_settings()
client = TestClient(app)

SCOPE = "Knowledgebase/Documents"
RELEASE = f"{SCOPE}/DesignWare Cores ARC Tools/U-2022.12"
GUIDE = f"{RELEASE}/C_C++_Language_Reference"


@pytest.fixture(autouse=True)
def clear_documents_caches():
    kb._documents_metadata_cache.clear()
    kb._documents_scan_cache.clear()
    kb._release_landing_cache.clear()
    yield
    kb._documents_metadata_cache.clear()
    kb._documents_scan_cache.clear()
    kb._release_landing_cache.clear()


@pytest.fixture(autouse=True)
def signed_in():
    # GET /api/documents/{view_id} checks the session cookie directly.
    with patch("routes.knowledgebase.validate_user_session", return_value={"email": "user@mips.com"}):
        yield


def _html(title, body=""):
    return f"<html><head><title>{title}</title></head><body>{body}</body></html>".encode("utf-8")


def _fetcher(pages):
    async def fetch(_settings, path, **_kwargs):
        if path in pages:
            return pages[path], "text/html", 200
        return None, "", 404

    return fetch


@pytest.mark.parametrize(
    "path, expected",
    [
        (f"{RELEASE}/index.html", True),
        (f"{SCOPE}/DesignWare Cores ARC Tools/Q-2020.03/index.htm", True),
        (f"{SCOPE}/ASIP DESIGNER/U-2023.06/chkrs_cpp_api/index.html", False),  # Doxygen main page
        (f"{RELEASE}/C_C++_Language_Reference.html", False),
    ],
)
def test_is_release_index_shell(path, expected):
    assert kb._is_release_index_shell(path) is expected


@patch("routes.knowledgebase._fetch_artifact_metadata_row", new_callable=AsyncMock)
@patch("routes.knowledgebase._scoped_document_catalog", new_callable=AsyncMock)
async def test_listing_keeps_release_shells_with_their_collection_title(mock_catalog, mock_row):
    shell = f"{RELEASE}/index.html"
    guide = f"{RELEASE}/Debugger_User_Guide.html"
    html = sorted([
        shell,
        guide,
        f"{RELEASE}/Debugger_User_Guide/aboutbk.01.01.html",
        # WebWorks per-guide index-of-terms page: no folder of its own, so it folds into
        # the release's shell row rather than becoming a row of its own.
        f"{RELEASE}/Debugger_User_Guide_ix.html",
    ])
    mock_catalog.return_value = (html, html, "artifactory:storage-api")
    titles = {shell: "ARC Software Tools", guide: "Debugger User Guide"}
    mock_row.side_effect = lambda _settings, path, _sem: (path, _html(titles[path]), "text/html", 200)

    resp = await kb._list_document_metadata_impl(
        prefix=SCOPE, page=1, page_size=10, require_assets=False, prefer_content_pages=True, settings=settings
    )

    assert {item["path"]: item["title"] for item in resp["items"]} == {
        shell: "ARC Software Tools",
        guide: "Debugger User Guide",
    }


SHELL_HTML = (
    "<html><head><title>ARChitect Online Documentation</title>"
    "<script>var Connect = {};</script></head><body>"
    '<div id="parcels"><ul>'
    '<li id="group:a" data-group-title="C_C++_Language_Reference">'
    '<a id="C_C++_Language_Reference:a" href="C_C++_Language_Reference.html" target="_self" '
    'title="C_C++_Language_Reference">C/C++</a></li>'
    '<li><a id="Debugger_User_Guide:b" href="Debugger_User_Guide.html" target="_self" '
    'title="Debugger_User_Guide">Debugger</a></li>'
    '<li><a href="#" title="Contents">&nbsp;</a></li>'
    "</ul></div></body></html>"
).encode("utf-8")


@patch("routes.knowledgebase._scoped_document_catalog", new_callable=AsyncMock)
async def test_release_shell_renders_as_a_landing_page_linking_each_guides_first_page(mock_catalog):
    shell = f"{RELEASE}/index.html"
    preface = f"{GUIDE}/preface.1.01.html"
    debugger = f"{RELEASE}/Debugger_User_Guide/aboutbk.01.01.html"
    html = [shell, f"{GUIDE}.html", f"{GUIDE}/extns.2.01.html", preface, f"{RELEASE}/Debugger_User_Guide.html", debugger]
    mock_catalog.return_value = (sorted(html), sorted(html), "artifactory:storage-api")
    pages = {
        shell: SHELL_HTML,
        f"{GUIDE}.html": _html("wwparcel.html", '<a href="C_C++_Language_Reference/preface.1.01.html">Preface</a>'),
        f"{RELEASE}/Debugger_User_Guide.html": _html(
            "wwparcel.html", '<a href="Debugger_User_Guide/aboutbk.01.01.html">About</a>'
        ),
    }

    with patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock, side_effect=_fetcher(pages)):
        page = await kb._release_shell_landing_html(shell, settings)

    assert "<title>ARChitect Online Documentation</title>" in page
    assert "<script" not in page
    preface_vid = kb._short_view_id_for_path(preface)
    debugger_vid = kb._short_view_id_for_path(debugger)
    assert f'<a href="{preface_vid}" data-view-id="{preface_vid}">C C++ Language Reference</a>' in page
    assert f'<a href="{debugger_vid}" data-view-id="{debugger_vid}">Debugger User Guide</a>' in page
    assert page.index("C C++ Language Reference") < page.index("Debugger User Guide")  # shell order
    assert "Contents" not in page


async def test_merged_view_serves_the_landing_page_for_a_release_shell():
    with patch(
        "routes.knowledgebase._release_shell_landing_html", new_callable=AsyncMock, return_value="<html>landing</html>"
    ) as mock_landing, patch("routes.knowledgebase._render_html_for_path", new_callable=AsyncMock) as mock_render:
        text = await kb._build_merged_view_html(f"{RELEASE}/index.html", settings)

    assert text == "<html>landing</html>"
    mock_landing.assert_awaited_once()
    mock_render.assert_not_awaited()


@patch("routes.knowledgebase._fetch_artifact_metadata_row", new_callable=AsyncMock)
@patch("routes.knowledgebase._scoped_document_catalog", new_callable=AsyncMock)
async def test_webworks_guide_is_listed_as_the_first_page_of_its_toc(mock_catalog, mock_row):
    wrapper = f"{GUIDE}.html"
    chapters = [f"{GUIDE}/extns.2.01.html", f"{GUIDE}/preface.1.01.html"]  # alphabetical first is chapter 2
    html = [wrapper, *chapters]
    mock_catalog.return_value = (html, html, "artifactory:storage-api")
    toc = '<a href="C_C++_Language_Reference/preface.1.01.html">Preface</a>' \
          '<a href="C_C++_Language_Reference/extns.2.01.html">Extensions</a>'
    mock_row.side_effect = lambda _settings, path, _sem: (path, _html("wwparcel.html", toc), "text/html", 200)

    resp = await kb._list_document_metadata_impl(
        prefix=SCOPE, page=1, page_size=10, require_assets=False, prefer_content_pages=True, settings=settings
    )

    assert [item["path"] for item in resp["items"]] == [f"{GUIDE}/preface.1.01.html"]
    assert resp["items"][0]["title"] == "C C++ Language Reference"


def test_document_details_titles_a_webworks_chapter_with_its_guide_name():
    chapter = f"{GUIDE}/preface.1.01.html"
    pages = {
        chapter: _html("Preface"),
        f"{GUIDE}.html": _html("wwparcel.html"),
        f"{RELEASE}/index.html": _html("ARC Software Tools"),
    }
    with patch(
        "routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock, return_value=chapter
    ), patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock, side_effect=_fetcher(pages)):
        data = client.get("/api/documents/2f6aa56cb89ca74f").json()

    assert data["title"] == "C C++ Language Reference"


def test_document_details_does_not_borrow_the_release_index_title():
    doc = f"{RELEASE}/Debugger_User_Guide.html"
    pages = {
        doc: _html("Debugger User Guide"),
        f"{RELEASE}/index.html": _html("ARC Software Tools"),
    }
    with patch(
        "routes.knowledgebase._resolve_article_path_from_view_id", new_callable=AsyncMock, return_value=doc
    ), patch("routes.knowledgebase.fetch_artifact", new_callable=AsyncMock, side_effect=_fetcher(pages)):
        data = client.get("/api/documents/2f6aa56cb89ca74f").json()

    assert data["title"] == "Debugger User Guide"
