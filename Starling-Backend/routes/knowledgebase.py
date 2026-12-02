
from __future__ import annotations

import asyncio
import base64
import bisect
import hashlib
import json
import logging
import posixpath
import re
import time
from html import escape as _html_escape, unescape as _html_unescape
from pathlib import Path
from typing import Any, Optional

from fastapi import Cookie, Depends, FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from urllib.parse import quote, urlparse, unquote

from app.artifactory import (
    fetch_artifact,
    guess_media_type,
    is_html_media_type,
    list_all_files_recursive_storage_api,
    list_storage_children,
    resolve_repo_object_path,
    rewrite_kb_article_assets,
)
from app.catalog import get_catalog_html_and_all, invalidate_catalog_cache
from app.config import Settings, get_settings
from utils.session import validate_user_session
from config.settings import settings as _global_settings
from app.merged_cache import (
    invalidate_all_cached_html,
    invalidate_cached_html,
    load_cached_html,
    store_cached_html,
)
from app.schemas_metadata import (
    DocumentDetailsResponse,
    DocumentMetadataResponse,
    InternalLinkItem,
    InternalLinksResponse,
)

# Same admin group (and fallback) used to gate the Admin Panel in routes/admin.py --
# kept in sync there rather than imported directly, to avoid coupling this router to
# admin.py's heavier external_graph_client-backed role resolution.
_ADMIN_GROUP_ID = _global_settings.ADMIN_GROUP_ID or "1c4ed51f-f724-4e51-ac82-3bd332876652"

_TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.I | re.S)
_log = logging.getLogger(__name__)
_BODY_TAG_RE = re.compile(r"<body\b([^>]*)>", re.I | re.S)
_DATA_ATTR_RE = re.compile(r'(data-[a-z0-9_-]+)="([^"]*)"', re.I)
_CSS_LINK_RE = re.compile(r"""<link[^>]+href\s*=\s*["']([^"']+)["'][^>]*>""", re.I)
_SCRIPT_SRC_RE = re.compile(r"""<script([^>]*?)\s+src\s*=\s*["']([^"']+)["']([^>]*)>\s*</script>""", re.I | re.S)
_IMG_SRC_RE = re.compile(r"""<img([^>]*?)\s+src\s*=\s*["']([^"']+)["']([^>]*?)>""", re.I | re.S)
# KB Documents: rewrite_kb_article_assets emits <embed type="application/pdf" src=".../external-page/...">
_EMBED_PDF_RE = re.compile(
    r"<embed\s+([^>]*?)\bsrc\s*=\s*[\"']([^\"']+)[\"']([^>]*?)>",
    re.I | re.S,
)
_A_HREF_RE = re.compile(r"""<a([^>]*?)\s+href\s*=\s*["']([^"']+)["']([^>]*)>""", re.I | re.S)
_A_FULL_TAG_RE = re.compile(
    r"""<a([^>]*?)\s+href\s*=\s*["']([^"']+)["']([^>]*)>(.*?)</a>""",
    re.I | re.S,
)

_SCRIPT_BLOCK_RE = re.compile(r"<script\b[^>]*>.*?</script>", re.I | re.S)
_WEBWORKS_HIJACK_SIGNATURE = "WebWorks_Connect_Data"
_WEBWORKS_HIJACK_SCRIPT_RE = re.compile(
    r"<script\b[^>]*>(?:(?!</script>).)*?" + re.escape(_WEBWORKS_HIJACK_SIGNATURE) + r"(?:(?!</script>).)*?</script>",
    re.I | re.S,
)
_WEBWORKS_ONLOAD_RE = re.compile(r'\s+onload\s*=\s*"OnLoad\(\);?"', re.I)


def _link_stylesheet_is_print_only(tag: str) -> bool:
    return bool(re.search(r'\bmedia\s*=\s*["\']print["\']', tag, re.I))


def _unwrap_outer_print_media_block(css: str) -> str:
    """
    Many WebWorks print.css files are a single @media print { ... } block. For offline
    viewing we want those rules on screen too; unwrap one outer @media print block.
    """
    s = css.strip()
    m = re.match(r"@media\s+print\s*", s, re.I)
    if not m:
        return css
    open_brace = s.find("{", m.start())
    if open_brace == -1:
        return css
    depth = 0
    for i in range(open_brace, len(s)):
        if s[i] == "{":
            depth += 1
        elif s[i] == "}":
            depth -= 1
            if depth == 0:
                return s[open_brace + 1 : i].strip()
    return css


def _is_stylesheet_link(tag: str, href: str) -> bool:
    """
    True for <link> tags that load CSS. WebWorks also emits rel="Prev"/"Next" with href=.html;
    those must not be treated as stylesheets or we waste the inline budget and inject HTML as CSS.
    """
    h = href.strip().split("?", 1)[0].lower()
    if h.endswith(".css"):
        return True
    if re.search(r'\brel\s*=\s*["\']stylesheet["\']', tag, re.I):
        return True
    tl = tag.lower()
    if 'type="text/css"' in tl or "type='text/css'" in tl:
        return True
    return False


_SNPS_ADOBE_BLOCK_RE = re.compile(
    r"<!--\s*SNPS Adobe placeholder\s*-->.*?<!--\s*End SNPS mod\s*-->",
    re.I | re.S,
)
_FONT_AWESOME_LINK_RE = re.compile(
    r'<link[^>]+href\s*=\s*["\'][^"\']*font-awesome[^"\']*["\'][^>]*>',
    re.I,
)
_ADOBE_INC_SCRIPT_RE = re.compile(
    r'<script[^>]+src\s*=\s*["\']/js/adobe_inc\.js["\'][^>]*>\s*</script>',
    re.I,
)

_STRIP_EXTERNAL_SCRIPT_BY_SRC_RE = re.compile(
    r"<script\b[^>]*\bsrc\s*=\s*[\"']([^\"']+)[\"'][^>]*>\s*</script>",
    re.I | re.S,
)
_EXTERNAL_SCRIPT_HOST_SNIPPETS: tuple[str, ...] = (
    "disqus.com",
    "disquscdn.com",
    "platform.linkedin.com",
    "linkedin.com/embed",
    "connect.facebook.net",
    "platform.twitter.com",
    "twitter.com/widgets",
    "apis.google.com/js/plusone",
    "translate.google.com",
    "googletagmanager.com",
    "google-analytics.com",
    "googlesyndication.com",
    "doubleclick.net",
    "widgets.twimg.com",
)

_DISQUS_THREAD_DIV_RE = re.compile(
    r"<div\b[^>]*\bid\s*=\s*[\"']disqus_thread[\"'][^>]*>.*?</div>",
    re.I | re.S,
)
_TRACKING_IFRAME_RE = re.compile(
    r"<iframe\b[^>]*\bsrc\s*=\s*[\"'][^\"']*(?:facebook\.com|twitter\.com|linkedin\.com/embed)[^\"']*[\"'][^>]*>\s*</iframe>",
    re.I | re.S,
)

_INLINE_MAX_ASSET_BYTES = 2 * 1024 * 1024
_INLINE_PDF_MAX_BYTES = 8 * 1024 * 1024
_INLINE_MAX_TOTAL_BYTES = 8 * 1024 * 1024
_INLINE_MAX_ASSET_COUNT = 128
_INLINE_DOWNLOAD_MAX_TOTAL_BYTES = 64 * 1024 * 1024
_INLINE_DOWNLOAD_MAX_ASSET_COUNT = 3000
_BUNDLE_APPEND_MAX_TOTAL_BYTES = 64 * 1024 * 1024
_RENDER_CACHE_TTL_SECONDS = 3600
_RENDER_CACHE_MAX_ENTRIES = 128
_ASSET_FETCH_TIMEOUT_SECONDS = 10.0
_CSS_IMPORT_FETCH_TIMEOUT_SECONDS = 15.0
_PRIMARY_HTML_FETCH_TIMEOUT_SECONDS = 60.0
# private: these responses are gated by validate_user_session() -- a shared/intermediate
# cache (CDN, proxy) must never store or serve them across different users. The browser's
# own cache for the requesting user is still allowed.
_MERGED_HTML_CACHE_CONTROL = "private, max-age=3600"
_VIEW_RENDERED_ID_ROUTE_PREFIX = "/api/view-id"
_INDEX_CACHE_TTL_SECONDS = 120
_INDEX_RESPONSE_CACHE_TTL_SECONDS = 30
_SHORT_VIEW_ID_TTL_SECONDS = 300
_render_cache: dict[tuple[str, bool, bool], tuple[float, str]] = {}
_articles_index_items_cache: dict[str, tuple[float, list[dict[str, Optional[str]]], str]] = {}
_articles_index_response_cache: dict[
    tuple[str, int, bool, bool, bool],
    tuple[float, dict[str, Any]],
] = {}
_short_view_id_cache: dict[str, tuple[float, dict[str, str]]] = {}


def _get_cached_render(file_path: str, inline_assets: bool, for_download: bool) -> Optional[str]:
    key = (file_path.strip("/"), inline_assets, for_download)
    ent = _render_cache.get(key)
    if not ent:
        return None
    expires_at, html = ent
    if expires_at <= time.time():
        _render_cache.pop(key, None)
        return None
    return html


def _set_cached_render(file_path: str, inline_assets: bool, for_download: bool, html: str) -> None:
    if len(_render_cache) >= _RENDER_CACHE_MAX_ENTRIES:
        # Drop one arbitrary entry to keep cache bounded in memory.
        _render_cache.pop(next(iter(_render_cache)))
    key = (file_path.strip("/"), inline_assets, for_download)
    _render_cache[key] = (time.time() + _RENDER_CACHE_TTL_SECONDS, html)


def _disk_cache_enabled(settings: Settings) -> bool:
    return bool(settings.MERGED_HTML_CACHE_ENABLED) and settings.merged_html_cache_backend_normalized() == "disk"


def _get_cached_merged_html_from_disk(settings: Settings, source_path: str) -> Optional[str]:
    if not _disk_cache_enabled(settings):
        return None
    return load_cached_html(
        settings.merged_html_cache_dir_path(),
        source_path,
        for_download=True,
    )


def _store_cached_merged_html_to_disk(settings: Settings, source_path: str, html: str) -> None:
    if not _disk_cache_enabled(settings):
        return
    store_cached_html(
        settings.merged_html_cache_dir_path(),
        source_path,
        for_download=True,
        html=html,
        ttl_seconds=settings.MERGED_HTML_CACHE_TTL_SECONDS,
    )


def _invalidate_render_cache_entry(source_path: str) -> int:
    key_path = source_path.strip("/")
    keys = [k for k in _render_cache.keys() if k[0] == key_path]
    for k in keys:
        _render_cache.pop(k, None)
    return len(keys)


def _invalidate_all_render_cache_entries() -> int:
    n = len(_render_cache)
    _render_cache.clear()
    return n


def _invalidate_disk_cache_entry(settings: Settings, source_path: str) -> int:
    if not _disk_cache_enabled(settings):
        return 0
    return invalidate_cached_html(settings.merged_html_cache_dir_path(), source_path)


def _invalidate_all_disk_cache_entries(settings: Settings) -> int:
    if not _disk_cache_enabled(settings):
        return 0
    return invalidate_all_cached_html(settings.merged_html_cache_dir_path())

def _cors_origins(settings: Settings) -> list[str]:
    return [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]


def _get_cached_index_items_from_manifest() -> Optional[tuple[list[dict[str, Optional[str]]], str]]:
    mf = _settings.manifest_file()
    if not mf:
        return None
    key = str(mf)
    now = time.time()
    hit = _articles_index_items_cache.get(key)
    if hit and hit[0] > now:
        return hit[1], hit[2]
    try:
        data = json.loads(mf.read_text(encoding="utf-8"))
        all_files = [p for p in (data.get("files") or []) if isinstance(p, str)]
        html_only = sorted(p.strip("/") for p in all_files if p.lower().endswith((".html", ".htm")))
        items: list[dict[str, Optional[str]]] = []
        for p in html_only:
            if not (p.startswith("Knowledgebase/Articles/") or p == "Knowledgebase/Articles"):
                continue
            product_from_path, type_from_path = _extract_article_path_parts(p)
            article_number = _normalize_article_number(None, p)
            fallback_title = _index_title_from_main_html(p, html_only)
            items.append(
                {
                    "article_number": article_number,
                    "product": product_from_path,
                    "article_type": type_from_path,
                    "path": p,
                    "title": fallback_title,
                    "view_id": _short_view_id_for_path(p),
                }
            )
        source = f"{mf}:manifest-fast-cached"
        _articles_index_items_cache[key] = (now + _INDEX_CACHE_TTL_SECONDS, items, source)
        return items, source
    except Exception as exc:
        _log.warning("Index manifest cache build failed: %s", exc, exc_info=True)
        return None


_settings = get_settings()
app = FastAPI(title="Artifactory proxy", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(_settings),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


def _prefix_has_direct_bundle_assets(dir_prefix: str, manifest_files: list[str]) -> bool:
    """True when manifest lists css/, scripts/, or pairs/ immediately under dir_prefix."""
    pl = dir_prefix.strip("/") + "/"
    for f in manifest_files:
        fs = f.strip("/")
        if not fs.startswith(pl):
            continue
        rest = fs[len(pl) :]
        if rest.startswith("pairs/") or rest.startswith("scripts/") or rest.startswith("css/"):
            return True
    return False


def _article_bundle_asset_prefix(file_path: str, manifest_files: list[str]) -> str:
    """
    Repo-relative prefix (with trailing slash) for WebWorks bundle assets next to HTML.
    Wrapper: .../Guide.html uses .../Guide/{css,scripts,pairs}/...
    Chapter: .../Guide/chapter.html uses .../Guide/{css,scripts,pairs}/...
    """
    p = file_path.strip("/")
    if not p.lower().endswith((".html", ".htm")):
        return ""
    parent = posixpath.dirname(p)
    stem = posixpath.splitext(posixpath.basename(p))[0]
    if not parent:
        cand = stem
        return f"{cand}/" if _prefix_has_direct_bundle_assets(cand, manifest_files) else ""
    cand_wrap = f"{parent}/{stem}"
    if _prefix_has_direct_bundle_assets(cand_wrap, manifest_files):
        return cand_wrap + "/"
    cand_nested = parent
    if _prefix_has_direct_bundle_assets(cand_nested, manifest_files):
        return cand_nested + "/"
    return ""


def _collect_script_src_refs(html: str, file_path: str, settings: Settings) -> set[str]:
    repo_html = resolve_repo_object_path(settings, file_path)
    out: set[str] = set()
    for m in _SCRIPT_SRC_RE.finditer(html):
        ref = _resolve_ref(repo_html, m.group(2))
        if ref:
            out.add(ref.strip("/"))
    return out


def _collect_stylesheet_href_refs(html: str, file_path: str, settings: Settings) -> set[str]:
    """Repo-relative paths from <link> stylesheets only (for merge / manifest append de-dupe)."""
    repo_html = resolve_repo_object_path(settings, file_path)
    out: set[str] = set()
    for m in _CSS_LINK_RE.finditer(html):
        tag = m.group(0)
        href = m.group(1)
        if not _is_stylesheet_link(tag, href):
            continue
        ref = _resolve_ref(repo_html, href)
        if ref:
            out.add(ref.strip("/"))
    return out


def _insert_before_head_close(html: str, chunk: str) -> str:
    low = html.lower()
    idx = low.rfind("</head>")
    if idx != -1:
        return html[:idx] + chunk + html[idx:]
    m = re.search(r"<body\b[^>]*>", html, re.I)
    if m:
        return html[: m.end()] + chunk + html[m.end() :]
    return chunk + html


def _sort_article_bundle_js_paths(paths: list[str]) -> list[str]:
    """scripts/*.js first (sorted), then pairs/pairN.js in numeric order."""
    non_pairs = sorted(p for p in paths if "/pairs/" not in p.lower())
    pair_paths = [p for p in paths if "/pairs/" in p.lower()]

    def pair_num(path: str) -> int:
        m = re.search(r"pair(\d+)\.js$", path, re.I)
        return int(m.group(1)) if m else 0

    pair_paths = sorted(pair_paths, key=pair_num)
    return non_pairs + pair_paths


async def _append_article_bundle_js(
    html: str,
    file_path: str,
    settings: Settings,
    manifest_files: list[str],
    already_inlined_script_refs: set[str],
) -> str:
    """
    Append JS files listed in the manifest under the article bundle that are not referenced
    from the HTML (e.g. pairs/pairN.js loaded dynamically by menu.js).
    """
    p = file_path.strip("/")
    if not p.startswith("Knowledgebase/Articles/"):
        return html

    prefix = _article_bundle_asset_prefix(file_path, manifest_files)
    if not prefix:
        return html

    pl = prefix.strip("/") + "/"
    candidates = [
        f.strip("/")
        for f in manifest_files
        if isinstance(f, str) and f.strip("/").startswith(pl) and f.lower().endswith(".js")
    ]
    to_fetch = [c for c in candidates if c not in already_inlined_script_refs]
    to_fetch = _sort_article_bundle_js_paths(to_fetch)
    if not to_fetch:
        return html

    sem = asyncio.Semaphore(24)

    async def fetch_one(repo_path: str) -> tuple[str, Optional[bytes]]:
        async with sem:
            try:
                content, _ctype, status = await fetch_artifact(settings, repo_path)
            except Exception:
                return repo_path, None
            if status != 200 or not content:
                return repo_path, None
            return repo_path, content

    fetched = await asyncio.gather(*[fetch_one(p) for p in to_fetch])
    total = 0
    blocks: list[str] = []
    for _repo_path, content in fetched:
        if not content:
            continue
        if total + len(content) > _BUNDLE_APPEND_MAX_TOTAL_BYTES:
            break
        total += len(content)
        js = content.decode("utf-8", errors="replace")
        blocks.append(f'<script type="text/javascript">\n{js}\n</script>\n')

    if not blocks:
        return html

    blob = "".join(blocks)
    low = html.lower()
    idx = low.rfind("</body>")
    if idx != -1:
        return html[:idx] + blob + html[idx:]
    return html + blob


async def _append_article_bundle_css(
    html: str,
    file_path: str,
    settings: Settings,
    manifest_files: list[str],
    already_linked_stylesheet_refs: set[str],
) -> str:
    """
    Append .css files from the manifest under the article bundle that are not linked from HTML
    (e.g. alternate skins or chapter-specific sheets never referenced from the wrapper).
    """
    p = file_path.strip("/")
    if not p.startswith("Knowledgebase/Articles/"):
        return html

    prefix = _article_bundle_asset_prefix(file_path, manifest_files)
    if not prefix:
        return html

    pl = prefix.strip("/") + "/"
    candidates = [
        f.strip("/")
        for f in manifest_files
        if isinstance(f, str) and f.strip("/").startswith(pl) and f.lower().endswith(".css")
    ]
    to_fetch = sorted(c for c in candidates if c not in already_linked_stylesheet_refs)
    if not to_fetch:
        return html

    sem = asyncio.Semaphore(24)

    async def fetch_one(repo_path: str) -> tuple[str, Optional[bytes]]:
        async with sem:
            try:
                content, _ctype, status = await fetch_artifact(settings, repo_path)
            except Exception:
                return repo_path, None
            if status != 200 or not content:
                return repo_path, None
            return repo_path, content

    fetched = await asyncio.gather(*[fetch_one(repo_path) for repo_path in to_fetch])
    total = 0
    parts: list[str] = []
    for repo_path, content in fetched:
        if not content:
            continue
        if total + len(content) > _BUNDLE_APPEND_MAX_TOTAL_BYTES:
            break
        total += len(content)
        css = content.decode("utf-8", errors="replace")
        css = await _expand_css_text_imports(css, repo_path, settings)
        parts.append(f"/* bundle: {repo_path} */\n{css}\n")

    if not parts:
        return html

    blob = "<style type=\"text/css\">\n" + "\n".join(parts) + "\n</style>\n"
    return _insert_before_head_close(html, blob)


def _prefix_slice(sorted_list: list[str], prefix: str) -> list[str]:
    """
    Entries of a SORTED, slash-stripped list that start with `prefix`, via binary search.
    Callers that scan a large file list once per candidate path (bundle matching below)
    turned into O(n^2) with a plain linear scan once Documents' file count hit the tens
    of thousands -- this makes each lookup O(log n + k) instead.
    """
    lo = bisect.bisect_left(sorted_list, prefix)
    hi = bisect.bisect_left(sorted_list, prefix + "￿")
    return sorted_list[lo:hi]


def _in_sorted(sorted_list: list[str], value: str) -> bool:
    """Membership check on a SORTED, slash-stripped list via binary search."""
    i = bisect.bisect_left(sorted_list, value)
    return i < len(sorted_list) and sorted_list[i] == value


def _has_bundle_assets(path: str, all_files_sorted: list[str]) -> bool:
    """
    True when HTML has a sibling asset folder with JS/CSS/images under
    '<html-without-ext>/'. `all_files_sorted` must already be sorted and
    slash-stripped (see _prefix_slice) -- this runs once per candidate file.
    """
    p = path.strip("/")
    dot = p.rfind(".")
    if dot <= 0:
        return False
    base = p[:dot] + "/"
    for fs in _prefix_slice(all_files_sorted, base):
        low = fs.lower()
        if low.endswith((".js", ".css", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".pdf")):
            return True
    return False


def _strip_html_extension(path: str) -> str:
    """Remove a trailing .html or .htm only (do not use rfind('.') — breaks names like file.1.01.html)."""
    pl = path.lower()
    if pl.endswith(".html"):
        return path[:-5]
    if pl.endswith(".htm"):
        return path[:-4]
    return path


def _bundle_first_content_html(path: str, all_html_sorted: list[str]) -> Optional[str]:
    """
    Return one canonical HTML path per WebWorks/Doxygen-style bundle for deduplication,
    preferring (in order): the bundle's outside wrapper file, an index.html/index.htm
    inside the bundle folder, then alphabetically-first as a last resort.

    Picking "alphabetically first" alone was wrong often enough to surface the wrong
    title to users -- e.g. annotated.html ("Class List") picked over index.html (the
    manual's real title) purely because "a" sorts before "i".

    - Wrapper foo/bar/Guide.html → itself (it's the bundle's real entry point; chapters
      live under foo/bar/Guide/, not the other way around).
    - Chapter foo/bar/Guide/topic.1.01.html → the outside wrapper foo/bar/Guide.html(.htm)
      if one exists, else index.html/.htm under foo/bar/Guide/, else first page alphabetically.

    Versioned filenames (e.g. *.1.01.html) must not use rfind('.') or every chapter dedupes to itself.
    `all_html_sorted` must already be sorted and slash-stripped (see _prefix_slice).
    """
    p = path.strip("/")
    if not p.lower().endswith((".html", ".htm")):
        return None

    def collect_under(prefix_dir: str) -> list[str]:
        pref = prefix_dir.strip("/") + "/"
        out = _prefix_slice(all_html_sorted, pref)
        filtered = [c for c in out if "/wwhdata/" not in c.lower() and "/search/" not in c.lower()]
        return filtered or out

    def pick_best(candidates: list[str]) -> str:
        for c in candidates:
            if posixpath.basename(c).lower() in ("index.html", "index.htm"):
                return c
        return sorted(candidates)[0]

    stem = _strip_html_extension(p)
    if collect_under(stem):
        return p

    wrapper = _bundle_wrapper_html(p, all_html_sorted)
    if wrapper:
        return wrapper

    parent = posixpath.dirname(p)
    if parent:
        candidates = collect_under(parent)
        if candidates:
            return pick_best(candidates)
    return None


def _bundle_wrapper_html(path: str, all_html_sorted: list[str]) -> Optional[str]:
    """
    For a chapter HTML like .../BundleName/chapter.html, return the sibling wrapper
    .../BundleName.html (or .htm) when that wrapper exists in the manifest.

    WebWorks bundles use a wrapper next to a folder of the same name (excluding the
    extension). Some product lines (e.g. DesignWare Cores ARC Tools) use a .htm wrapper
    rather than .html, so both must be checked -- checking only .html silently failed to
    find real wrappers for that product line.
    Without a manifest hit we return None so we do not guess wrong paths like
    .../ApplicationNotes.html for .../ApplicationNotes/Guide.html.
    `all_html_sorted` must already be sorted and slash-stripped (see _prefix_slice).
    """
    p = path.strip("/")
    if not p.lower().endswith((".html", ".htm")):
        return None
    parent = posixpath.dirname(p)
    bundle_dir = posixpath.basename(parent)
    gp = posixpath.dirname(parent)
    if not bundle_dir or not gp or gp in (".", ""):
        return None
    for ext in (".html", ".htm"):
        candidate = f"{gp}/{bundle_dir}{ext}".lstrip("/")
        if candidate.strip("/") == p.strip("/"):
            continue
        if _in_sorted(all_html_sorted, candidate.strip("/")):
            return candidate
    return None


def _first_toc_chapter(wrapper_path: str, wrapper_html: str, all_html_sorted: list[str]) -> Optional[str]:
    """
    First link in a WebWorks guide page's own table of contents that points into its
    bundle folder (.../Guide.htm -> .../Guide/preface.1.01.html) -- the guide's real
    first page. Alphabetical order picks arbitrary pages instead (Home.htm,
    extns.2.01.html, 4124LOE.html). `all_html_sorted` as for _prefix_slice.
    """
    pref = _strip_html_extension(wrapper_path.strip("/")) + "/"
    for m in _A_HREF_RE.finditer(wrapper_html):
        target = _resolve_ref(wrapper_path, m.group(2))
        if (
            target
            and target.startswith(pref)
            and target.lower().endswith((".html", ".htm"))
            and _in_sorted(all_html_sorted, target)
        ):
            return target
    return None


def _first_real_chapter_under(wrapper_path: str, all_html_sorted: list[str]) -> Optional[str]:

    stem = _strip_html_extension(wrapper_path.strip("/"))
    pref = stem + "/"
    candidates = [
        c
        for c in _prefix_slice(all_html_sorted, pref)
        if "/wwhdata/" not in c.lower() and "/search/" not in c.lower()
    ]
    if not candidates:
        return None
    for c in candidates:
        if posixpath.basename(c).lower() in ("index.html", "index.htm"):
            return c
    return sorted(candidates)[0]


def _index_title_from_main_html(path: str, all_html: list[str]) -> Optional[str]:
    """
    For index rows, prefer the title stem from the main/first HTML in the bundle.
    Falls back to wrapper path, then current path.
    """
    p = path.strip("/")
    main_html = _bundle_first_content_html(p, all_html) or _bundle_wrapper_html(p, all_html) or p
    stem = posixpath.splitext(posixpath.basename(main_html.strip("/")))[0]
    return stem.replace("_", " ").strip() or None


def _short_view_id_for_path(path: str) -> str:
    """Stable short id for a repo path used by /api/view-id/<id>."""
    normalized = path.strip("/")
    return hashlib.blake2b(normalized.encode("utf-8"), digest_size=8).hexdigest()


_VIEW_ID_HASH_RE = re.compile(r"^[0-9a-f]{16}$")
_VIEW_ID_ARTICLE_NUMBER_RE = re.compile(r"^\d+$")


def _is_valid_view_id(sid: str) -> bool:
    """A view id is either the legacy path hash (Documents) or an article number (Articles)."""
    return bool(_VIEW_ID_HASH_RE.match(sid) or _VIEW_ID_ARTICLE_NUMBER_RE.match(sid))


def _short_view_id_cache_key(settings: Settings) -> str:
    return f"{settings.ARTIFACTORY_URL}|{settings.ARTIFACTORY_REPO}|{settings.ARTIFACTORY_PATH_PREFIX}"


def _remember_short_view_id_paths(settings: Settings, paths: list[str]) -> None:
    """
    Warm/extend in-memory id->path map from already-known paths (e.g. index response),
    so /api/view-id and /api/download-id avoid expensive catalog work on first click.
    """
    key = _short_view_id_cache_key(settings)
    now = time.time()
    hit = _short_view_id_cache.get(key)
    mapping = dict(hit[1]) if hit and hit[0] > now else {}
    for p in paths:
        ps = (p or "").strip("/")
        if not ps:
            continue
        sid = _short_view_id_for_path(ps)
        if sid not in mapping:
            mapping[sid] = ps
    _short_view_id_cache[key] = (now + _SHORT_VIEW_ID_TTL_SECONDS, mapping)


async def _resolve_article_path_from_view_id(view_id: str, settings: Settings) -> Optional[str]:
    key = _short_view_id_cache_key(settings)
    now = time.time()
    hit = _short_view_id_cache.get(key)
    if hit and hit[0] > now:
        found = hit[1].get(view_id)
        if found:
            return found

    # Migrated articles: resolve from the cached total_articles.json listing before falling back
    # to the full recursive catalog scan (30s+ cold, past the frontend proxy timeout).
    # Local import: routes.articles_index imports from this module.
    from routes.articles_index import resolve_article_view_id

    try:
        found = await resolve_article_view_id(settings, view_id)
        if found:
            return found
    except Exception as exc:
        _log.warning("Article metadata lookup failed for view id %s: %s", view_id, exc, exc_info=True)

    # Fast path: resolve from local manifest file if available.
    mf = settings.manifest_file()
    if mf:
        try:
            data = json.loads(mf.read_text(encoding="utf-8"))
            files = [p for p in (data.get("files") or []) if isinstance(p, str)]
            mapping: dict[str, str] = {}
            for p in files:
                ps = p.strip("/")
                if not ps.startswith("Knowledgebase/") or not ps.lower().endswith((".html", ".htm", ".pdf")):
                    continue
                sid = _short_view_id_for_path(ps)
                if sid not in mapping:
                    mapping[sid] = ps
            _short_view_id_cache[key] = (now + _SHORT_VIEW_ID_TTL_SECONDS, mapping)
            found = mapping.get(view_id)
            if found:
                return found
        except Exception:
            pass

    _html_only, all_files, _src = await get_catalog_html_and_all(settings)
    mapping: dict[str, str] = {}
    for p in all_files:
        ps = p.strip("/")
        if not ps.startswith("Knowledgebase/") or not ps.lower().endswith((".html", ".htm", ".pdf")):
            continue
        sid = _short_view_id_for_path(ps)
        if sid not in mapping:
            mapping[sid] = ps
    _short_view_id_cache[key] = (now + _SHORT_VIEW_ID_TTL_SECONDS, mapping)
    return mapping.get(view_id)


@app.get("/api/pages")
async def list_html_pages(
    prefix: Optional[str] = None,
    require_assets: bool = False,
    prefer_content_pages: bool = False,
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, object]:
    validate_user_session(user_session)
    try:
        html_only, all_files, source = await get_catalog_html_and_all(settings)
    except Exception as exc:
        _log.warning("Catalog load failed for /api/pages: %s", exc, exc_info=True)
        html_only, all_files, source = [], [], None
    scoped_html_all = list(html_only)
    scope = (prefix or "").strip("/")
    if scope:
        html_only = [p for p in html_only if p.strip("/").startswith(scope + "/") or p.strip("/") == scope]
        scoped_html_all = [p for p in scoped_html_all if p.strip("/").startswith(scope + "/") or p.strip("/") == scope]
    all_files_sorted = sorted(f.strip("/") for f in all_files if isinstance(f, str))
    scoped_html_all_sorted = sorted(h.strip("/") for h in scoped_html_all if isinstance(h, str))
    if require_assets:
        html_only = [p for p in html_only if _has_bundle_assets(p, all_files_sorted)]
    if prefer_content_pages:
        mapped: list[str] = []
        seen: set[str] = set()
        for p in html_only:
            cp = _bundle_first_content_html(p, scoped_html_all_sorted) or p
            if cp not in seen:
                mapped.append(cp)
                seen.add(cp)
        html_only = mapped
    return {
        "html": html_only,
        "source": source,
        "prefix": scope,
        "require_assets": require_assets,
        "prefer_content_pages": prefer_content_pages,
    }


@app.post("/api/catalog/refresh")
async def refresh_catalog(
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, Any]:
    validate_user_session(user_session, allowed_groups=[_ADMIN_GROUP_ID])
    invalidate_catalog_cache()
    _articles_index_items_cache.clear()
    _articles_index_response_cache.clear()
    _short_view_id_cache.clear()
    _documents_metadata_cache.clear()
    _documents_scan_cache.clear()
    _release_landing_cache.clear()
    mem_deleted = _invalidate_all_render_cache_entries()
    disk_deleted = _invalidate_all_disk_cache_entries(settings)
    return {
        "status": "ok",
        "catalog_cache": "cleared",
        "merged_cache_mem_deleted": mem_deleted,
        "merged_cache_disk_deleted": disk_deleted,
    }


@app.post("/api/cache/invalidate")
async def invalidate_cache_for_path(
    path: str = Query(..., description="Repo path to invalidate, e.g. Knowledgebase/Documents/.../file.html"),
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, Any]:
    validate_user_session(user_session, allowed_groups=[_ADMIN_GROUP_ID])
    source_path = (path or "").strip().strip("/")
    if not source_path:
        raise HTTPException(status_code=400, detail="path is required")
    mem_deleted = _invalidate_render_cache_entry(source_path)
    disk_deleted = _invalidate_disk_cache_entry(settings, source_path)
    return {
        "status": "ok",
        "path": source_path,
        "merged_cache_mem_deleted": mem_deleted,
        "merged_cache_disk_deleted": disk_deleted,
    }


@app.post("/api/cache/invalidate-all")
async def invalidate_all_cache(
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, Any]:
    validate_user_session(user_session, allowed_groups=[_ADMIN_GROUP_ID])
    mem_deleted = _invalidate_all_render_cache_entries()
    disk_deleted = _invalidate_all_disk_cache_entries(settings)
    _short_view_id_cache.clear()
    _documents_metadata_cache.clear()
    _documents_scan_cache.clear()
    _release_landing_cache.clear()
    return {
        "status": "ok",
        "merged_cache_mem_deleted": mem_deleted,
        "merged_cache_disk_deleted": disk_deleted,
    }


_GENERIC_HTML_TITLE_RE = re.compile(r"^[\w.\-]+\.html?$", re.I)


def _clean_bundle_title(meta: dict[str, Optional[str]], path: str) -> dict[str, Optional[str]]:
    """
    Some WebWorks TOC/frame wrapper pages carry a placeholder <title> that's literally
    a bare filename (e.g. "wwparcel.htm") rather than the real document title -- these
    pages are navigation frames, not content. When that happens, fall back to a readable
    title derived from the actual file's own name instead of showing the placeholder.
    """
    title = (meta.get("title") or "").strip()
    if title and _GENERIC_HTML_TITLE_RE.match(title):
        stem = posixpath.splitext(posixpath.basename(path.strip("/")))[0]
        meta = dict(meta)
        meta["title"] = stem.replace("_", " ").strip() or None
    return meta


def _extract_document_metadata(html_text: str) -> dict[str, Optional[str]]:
    attrs: dict[str, str] = {}
    body_m = _BODY_TAG_RE.search(html_text)
    if body_m:
        attrs = {k.lower(): v for k, v in _DATA_ATTR_RE.findall(body_m.group(1))}
    t = _TITLE_RE.search(html_text)
    title = re.sub(r"\s+", " ", t.group(1)).strip() if t else None
    product = attrs.get("data-product-l1") or attrs.get("data-product") or attrs.get("data-product-l2")
    return {
        "document_number": attrs.get("data-article-number"),
        "title": title,
        "product": product,
        "document_type": attrs.get("data-article-type"),
    }


async def _fetch_lightweight_target_metadata(target_path: str, settings: Settings) -> dict[str, Optional[str]]:
    """
    Resolve a cross-reference link target's title/number/type without the full
    asset-inlining render -- the <title> tag and body data-* attributes live in the raw
    HTML, so pulling CSS/JS/images/PDFs/navtree shards and all just to read two tags was
    the actual bottleneck on /links: it ran one full merged-page render per unique link
    target, which for a page with dozens of cross-references (common in Doxygen output)
    made /links take tens of seconds to minutes.
    """
    if target_path.lower().endswith(".pdf"):
        return {}
    try:
        content, _ctype, status = await fetch_artifact(
            settings, target_path, timeout_seconds=_METADATA_ROW_FETCH_TIMEOUT_SECONDS
        )
    except Exception:
        return {}
    if status != 200 or not content:
        return {}
    html_text = content.decode("utf-8", errors="replace")
    _, path_article_type = _extract_article_path_parts(target_path)
    meta = _clean_bundle_title(_extract_document_metadata(html_text), target_path)
    meta["document_type"] = meta.get("document_type") or path_article_type
    return meta


def _extract_article_path_parts(path: str) -> tuple[Optional[str], Optional[str]]:
    """
    From path like:
      Knowledgebase/Articles/ASIPDESIGNERASIPPROGRAMMER/ApplicationNotes/ARC_Fixed_Point_User_Guide.html
    return:
      (ASIPDESIGNERASIPPROGRAMMER, ApplicationNotes)
    """
    seg = [s for s in path.strip("/").split("/") if s]
    for i in range(len(seg) - 1):
        if seg[i].lower() == "knowledgebase" and seg[i + 1].lower() == "articles":
            product = seg[i + 2] if i + 2 < len(seg) else None
            article_type = seg[i + 3] if i + 3 < len(seg) else None
            return product, article_type
    return None, None


def _normalize_article_number(document_number: Optional[str], path: str) -> Optional[str]:
    if document_number:
        return document_number.strip()
    m = re.search(r"\b(\d{6,})\b", path)
    if m:
        return m.group(1)
    # Deterministic fallback: stable 6-digit ID from path so UI never shows null.
    h = hashlib.sha1(path.strip("/").encode("utf-8")).hexdigest()
    num = int(h[:12], 16) % 1_000_000
    return f"{num:06d}"


def _clean_anchor_text(html_fragment: str) -> str:
    txt = re.sub(r"<[^>]+>", " ", html_fragment or "")
    return re.sub(r"\s+", " ", txt).strip()


def _resolve_ref(current_repo_html_path: str, ref: str) -> Optional[str]:
    r = (ref or "").strip()
    if not r or r.startswith("#"):
        return None
    low = r.lower()
    if low.startswith(("http://", "https://", "data:", "javascript:", "mailto:")):
        return None
    r = r.split("?", 1)[0].split("#", 1)[0]
    cur_dir = posixpath.dirname(current_repo_html_path.strip("/"))
    if r.startswith("/"):
        return r.lstrip("/")
    return posixpath.normpath(posixpath.join(cur_dir, r)).lstrip("/")


def _rewrite_internal_html_hrefs_to_merged_view(html: str, file_path: str, settings: Settings) -> str:
    """
    Keep article navigation on merged endpoint by rewriting internal HTML <a href> targets to
    /api/view-id/<id>. Leaves external/mailto/javascript/hash-only refs unchanged.
    """
    current_repo = resolve_repo_object_path(settings, file_path)

    def repl(m: re.Match[str]) -> str:
        pre, href, post = m.group(1), m.group(2), m.group(3)
        raw = (href or "").strip()
        if not raw or raw.startswith("#"):
            return m.group(0)

        # Normalize already-rewritten links (absolute or relative) to id-only anchors.
        parsed = urlparse(raw)
        path_only = (parsed.path or "").strip()
        m_id = re.match(r"^/api/view-id/([0-9a-f]{16})$", path_only, re.I)
        if m_id:
            vid = m_id.group(1).lower()
            return f'<a{pre} href="{vid}" data-view-id="{vid}"{post}>'

        low = raw.lower()
        if low.startswith(("http://", "https://", "data:", "javascript:", "mailto:")):
            return m.group(0)

        # Preserve query/fragment suffix after rewriting path.
        path_part = raw
        suffix = ""
        qidx = raw.find("?")
        hidx = raw.find("#")
        if qidx != -1 and (hidx == -1 or qidx < hidx):
            path_part = raw[:qidx]
            suffix = raw[qidx:]
        elif hidx != -1:
            path_part = raw[:hidx]
            suffix = raw[hidx:]

        resolved = _resolve_ref(current_repo, path_part)
        if not resolved or not resolved.lower().endswith((".html", ".htm", ".pdf")):
            return m.group(0)

        # Route hash-based topic links directly to the target short-id page.
        if suffix.lower().startswith("#page/"):
            page_ref = suffix[len("#page/") :].strip()
            page_resolved = _resolve_ref(resolved, page_ref)
            if page_resolved and page_resolved.lower().endswith((".html", ".htm")):
                vid = _short_view_id_for_path(page_resolved)
                return f'<a{pre} href="{vid}" data-view-id="{vid}"{post}>'

        vid = _short_view_id_for_path(resolved)
        return f'<a{pre} href="{vid}" data-view-id="{vid}"{post}>'

    return _A_HREF_RE.sub(repl, html)


def _absolutize_view_id_links_for_download(html: str, settings: Settings) -> str:
    """Convert view links to absolute backend URLs for downloaded files."""
    base = (settings.STARLING_API_BASE_URL or "").strip().rstrip("/")
    if not base:
        return html

    html = re.sub(
        r'href\s*=\s*(["\'])(/api/view-id/[^"\']+)\1',
        lambda m: f'href={m.group(1)}{base}{m.group(2)}{m.group(1)}',
        html,
        flags=re.I,
    )

    def _legacy_to_view_id_href(m: re.Match[str]) -> str:
        quote_ch, raw_href = m.group(1), m.group(2)
        href = raw_href.strip()
        prefix_a = "/api/knowledgebase/api/view-rendered/"
        prefix_b = "/api/view-rendered/"
        if href.startswith(prefix_a):
            rest = href[len(prefix_a) :]
        elif href.startswith(prefix_b):
            rest = href[len(prefix_b) :]
        else:
            return m.group(0)
        qidx = rest.find("?")
        hidx = rest.find("#")
        cut = len(rest)
        if qidx != -1:
            cut = min(cut, qidx)
        if hidx != -1:
            cut = min(cut, hidx)
        suffix = rest[cut:]
        encoded_path = rest[:cut]
        decoded_path = unquote(encoded_path).strip("/")
        if not decoded_path.lower().endswith((".html", ".htm")):
            return m.group(0)
        vid = _short_view_id_for_path(decoded_path)
        return f'href={quote_ch}{base}{_VIEW_RENDERED_ID_ROUTE_PREFIX}/{vid}{suffix}{quote_ch}'

    html = re.sub(
        r'href\s*=\s*(["\'])(/api/(?:knowledgebase/api/)?view-rendered/[^"\']+)\1',
        _legacy_to_view_id_href,
        html,
        flags=re.I,
    )
    return html


def _materialize_data_view_id_links_for_download(html: str, settings: Settings) -> str:
    """Convert data-view-id anchors to absolute hrefs for downloaded files."""
    base = (settings.STARLING_API_BASE_URL or "").strip().rstrip("/")
    if not base:
        return html
    return re.sub(
        r'<a([^>]*?)\bhref\s*=\s*["\'](?:#|/api/view-id/[0-9a-f]{16}|[0-9a-f]{16})["\']([^>]*?)\bdata-view-id\s*=\s*["\']([0-9a-f]{16})["\']([^>]*)>',
        lambda m: (
            f'<a{m.group(1)} href="{base}{_VIEW_RENDERED_ID_ROUTE_PREFIX}/{m.group(3)}"'
            f'{m.group(2)} data-view-id="{m.group(3)}"{m.group(4)}>'
        ),
        html,
        flags=re.I,
    )


def _strip_inlined_script_blocks_for_view(html: str) -> str:
    """
    Remove only WebWorks' own TOC-hijack script (identified by its sessionStorage
    signature) so its runtime cannot replace merged content with the TOC after load --
    not every <script> block, which previously also disabled unrelated, legitimate
    interactive JS (e.g. DataTables-powered tables) that happened to share a page with
    a WebWorks wrapper.
    """
    if _WEBWORKS_HIJACK_SIGNATURE not in html:
        return html
    html = _WEBWORKS_HIJACK_SCRIPT_RE.sub("", html)
    html = _WEBWORKS_ONLOAD_RE.sub("", html)
    return html


def _inject_merged_view_scroll_fix(html: str) -> str:
    """Inject CSS fixes to prevent clipped/hidden content in merged pages."""
    if "starling-merged-view-layout-v2" in html:
        return html
    inj = (
        '<style type="text/css" id="starling-merged-view-layout-v2">\n'
        "html, body { height: auto !important; min-height: 0 !important; overflow-x: auto !important; "
        "overflow-y: auto !important; }\n"
        "body.ww_skin_page_body { overflow: auto !important; }\n"
        ".ww_skin_page_overflow {\n"
        "  overflow-x: auto !important;\n"
        "  overflow-y: auto !important;\n"
        "  max-height: none !important;\n"
        "}\n"
        "#ww_content_container, #page_content_container, #page_content {\n"
        "  overflow: visible !important;\n"
        "  max-height: none !important;\n"
        "  height: auto !important;\n"
        "  min-height: 0 !important;\n"
        "}\n"
        "</style>\n"
    )
    m = re.search(r"</head>", html, re.I)
    if not m:
        return inj + html
    i = m.start()
    return html[:i] + inj + html[i:]


async def _fetch_asset_safe(settings: Settings, repo_path: str) -> tuple[Optional[bytes], str]:
    """
    Fetch an asset and tolerate transient backend/artifactory failures.
    Returns (content, content_type). On failure, returns (None, "").
    """
    try:
        content, ctype, status = await fetch_artifact(
            settings,
            repo_path,
            timeout_seconds=_ASSET_FETCH_TIMEOUT_SECONDS,
        )
    except Exception:
        return None, ""
    if status != 200:
        return None, ""
    return content, ctype


_CSS_IMPORT_URL_RE = re.compile(
    r"@import\s+(?:url\s*)?\(\s*[\"']?([^\"')]+)[\"']?\s*\)\s*;?",
    re.I,
)
_CSS_IMPORT_STR_RE = re.compile(r'@import\s+["\']([^"\']+)["\']\s*;?', re.I)


async def _expand_css_text_imports(css_text: str, css_repo_path: str, settings: Settings, depth: int = 0) -> str:
    """Inline @import chains so merged offline HTML carries full CSS (WebWorks uses many @imports)."""
    if depth > 14:
        return css_text
    out = css_text
    seen_local: set[str] = set()
    while True:
        m = _CSS_IMPORT_URL_RE.search(out) or _CSS_IMPORT_STR_RE.search(out)
        if not m:
            break
        raw = m.group(1).strip().strip('"').strip("'")
        full_match = m.group(0)
        if raw.startswith(("http://", "https://", "//", "data:")):
            out = out.replace(full_match, f"/* external @import {raw} */\n", 1)
            continue
        child_ref = _resolve_ref(css_repo_path, raw)
        if not child_ref:
            out = out.replace(full_match, f"/* unresolved @import {raw} */\n", 1)
            continue
        ck = child_ref.strip("/")
        if ck in seen_local:
            out = out.replace(full_match, f"/* duplicate @import {raw} */\n", 1)
            continue
        seen_local.add(ck)
        try:
            content, _ctype, status = await fetch_artifact(
                settings,
                child_ref,
                timeout_seconds=_CSS_IMPORT_FETCH_TIMEOUT_SECONDS,
            )
        except Exception:
            out = out.replace(full_match, f"/* missing @import {raw} */\n", 1)
            continue
        if status != 200 or not content:
            out = out.replace(full_match, f"/* missing @import {raw} */\n", 1)
            continue
        inner = content.decode("utf-8", errors="replace")
        inner = await _expand_css_text_imports(inner, child_ref, settings, depth + 1)
        out = out.replace(full_match, inner + "\n", 1)
    return out


_CSS_URL_REF_RE = re.compile(r"url\(\s*(['\"]?)([^'\")]+)\1\s*\)", re.I)
_CSS_URL_INLINE_MAX_COUNT = 40


async def _inline_css_url_references(css_text: str, css_repo_path: str, settings: Settings) -> str:

    matches = list(_CSS_URL_REF_RE.finditer(css_text))[:_CSS_URL_INLINE_MAX_COUNT]
    if not matches:
        return css_text

    refs: dict[str, str] = {}
    for m in matches:
        raw = m.group(2).strip()
        if not raw or raw.lower().startswith(("data:", "http://", "https://", "//")):
            continue
        ref = _resolve_ref(css_repo_path, raw)
        if ref:
            refs[raw] = ref

    if not refs:
        return css_text

    sem = asyncio.Semaphore(16)

    async def fetch_one(raw: str, repo_path: str) -> tuple[str, Optional[bytes], str]:
        async with sem:
            content, ctype = await _fetch_asset_safe(settings, repo_path)
            return raw, content, ctype

    fetched = await asyncio.gather(*[fetch_one(raw, rp) for raw, rp in refs.items()])

    out = css_text
    for raw, content, ctype in fetched:
        if not content or len(content) > _INLINE_MAX_ASSET_BYTES:
            continue
        media = guess_media_type(refs[raw], ctype)
        if media.startswith("text/"):
            continue
        b64 = base64.b64encode(content).decode("ascii")
        data_uri = f"data:{media};base64,{b64}"
        out = re.sub(r"url\(\s*['\"]?" + re.escape(raw) + r"['\"]?\s*\)", f"url({data_uri})", out)
    return out


def _repo_path_from_proxy_src(settings: Settings, src: str) -> Optional[str]:
    """
    Extract repo-relative path from a full /external-page/... URL used in merged HTML embed/img src.
    """
    s = (src or "").strip()
    if not s or s.startswith("data:"):
        return None
    public = settings.STARLING_API_BASE_URL.rstrip("/")
    proxy = settings.PROXY_ROUTE_PREFIX.strip().rstrip("/")
    if not proxy.startswith("/"):
        proxy = "/" + proxy
    prefix = f"{public}{proxy}/"
    if s.startswith(prefix):
        return unquote(s[len(prefix) :].split("?")[0])
    if s.startswith("/"):
        rel = f"{proxy}/"
        if rel in s:
            return unquote(s[s.index(rel) + len(rel) :].split("?")[0])
    if s.startswith("http"):
        p = urlparse(s)
        path = unquote(p.path or "")
        rel = f"{proxy}/"
        if rel in path:
            return path[path.index(rel) + len(rel) :].split("?")[0]
    return None


def _resolve_asset_ref(settings: Settings, repo_html: str, ref: str) -> tuple[Optional[str], bool]:
    """
    Repo-relative path for an asset reference, for inlining, plus whether it came from our
    own proxy-rewritten URL format. rewrite_kb_article_assets() rewrites some <img> src
    values to absolute our-own-proxy URLs before this runs (e.g. migrated SharePoint
    images) -- _resolve_ref() alone rejects any absolute URL, so those would otherwise
    never get inlined and would depend on a public proxy route existing. The from-proxy
    flag lets the caller strip (not leave dangling) any such reference that ends up not
    getting inlined -- a proxy URL that's never fetched/replaced would otherwise 404 and
    expose the backend host and repo path directly in the served HTML.
    """
    proxy_path = _repo_path_from_proxy_src(settings, ref)
    if proxy_path:
        return proxy_path, True
    return _resolve_ref(repo_html, ref), False


_DOXYGEN_GET_SCRIPT_SIGNATURE_RE = re.compile(
    r"function\s+getScript\s*\(\s*scriptName\s*,\s*func\s*,\s*show\s*\)\s*\{",
    re.I,
)
_DOXYGEN_ICON_FILENAME_RE = re.compile(
    r"(?:ftv2[a-z_]+|sync_on|sync_off)\.png",
    re.I,
)


async def _embed_doxygen_navtree_icons(js: str, js_ref: str, settings: Settings) -> str:
    """
    navtree.js/resize.js build tree expand/collapse icons (ftv2mlastnode.png, etc.) and
    the "keep in sync" toggle (sync_on.png/sync_off.png) as JS string literals, then
    insert them into the DOM at runtime via string-built <img src="..."> markup --
    these never appear as real <img> tags in the static HTML, so _inline_assets'
    usual <img src=...> scan never sees or inlines them. Inside a srcDoc iframe (no
    real base URL), the browser resolves these bare relative filenames against the
    embedding app's own origin and 404s, leaving broken image icons in the sidebar.
    Replace each filename literal with a data: URI of the real icon instead.
    """
    names = sorted({m.group(0) for m in _DOXYGEN_ICON_FILENAME_RE.finditer(js)})
    if not names:
        return js
    folder = posixpath.dirname(js_ref.strip("/"))
    sem = asyncio.Semaphore(16)

    async def fetch_one(name: str) -> tuple[str, Optional[bytes], str]:
        async with sem:
            content, ctype = await _fetch_asset_safe(settings, f"{folder}/{name}")
            return name, content, ctype

    fetched = await asyncio.gather(*[fetch_one(n) for n in names])
    out = js
    for name, content, ctype in fetched:
        if not content:
            continue
        media = guess_media_type(name, ctype)
        b64 = base64.b64encode(content).decode("ascii")
        data_uri = f"data:{media};base64,{b64}"
        # Some of these filenames (sync_on.png/sync_off.png) sit mid-string next to
        # HTML attribute syntax the JS is building (e.g. 'sync_off.png" title="'),
        # not as their own cleanly quote-delimited literal -- replace just the
        # filename substring itself rather than requiring a quote boundary.
        out = out.replace(name, data_uri)
    return out


async def _embed_doxygen_navtree_index(
    js: str, navtree_ref: str, settings: Settings
) -> tuple[str, str]:
    if not _DOXYGEN_GET_SCRIPT_SIGNATURE_RE.search(js):
        return "", js

    folder = posixpath.dirname(navtree_ref.strip("/"))
    try:
        children = await list_storage_children(settings, folder)
    except Exception:
        return "", js
    shard_names = sorted(
        (child.get("uri") or "").lstrip("/")
        for child in children
        if not child.get("folder")
        and re.match(r"navtreeindex\d+\.js$", (child.get("uri") or "").lstrip("/"), re.I)
    )
    if not shard_names:
        return "", js

    sem = asyncio.Semaphore(16)

    async def fetch_one(name: str) -> tuple[str, Optional[bytes]]:
        async with sem:
            content, _ctype = await _fetch_asset_safe(settings, f"{folder}/{name}")
            return name, content

    fetched = await asyncio.gather(*[fetch_one(name) for name in shard_names])

    shard_blocks = []
    for name, content in fetched:
        if not content:
            continue
        shard_id = posixpath.splitext(name)[0]  # "navtreeindex0.js" -> "navtreeindex0"
        shard_js = content.decode("utf-8", errors="replace")
        shard_js = re.sub(r"</script", "<\\/script", shard_js, flags=re.I)
        shard_blocks.append(f'<script id="{shard_id}" type="text/javascript">\n{shard_js}\n</script>')

    if not shard_blocks:
        return "", js

    patched = _DOXYGEN_GET_SCRIPT_SIGNATURE_RE.sub(
        lambda m: m.group(0) + (
            "\n  var _preloaded = document.getElementById(scriptName);"
            "\n  if (_preloaded) { if (func) func(); if (show) showRoot(); return; }"
        ),
        js,
        count=1,
    )
    return "\n".join(shard_blocks) + "\n", patched


async def _inline_assets(
    html: str,
    file_path: str,
    settings: Settings,
    *,
    max_asset_count: int = _INLINE_MAX_ASSET_COUNT,
    max_total_bytes: int = _INLINE_MAX_TOTAL_BYTES,
    for_download: bool = False,
) -> str:
    repo_html = resolve_repo_object_path(settings, file_path)
    inlined_count = 0
    inlined_total_bytes = 0
    jobs: list[dict[str, Any]] = []
    for m in list(_CSS_LINK_RE.finditer(html)):
        if len(jobs) >= max_asset_count:
            break
        tag = m.group(0)
        href = m.group(1)
        if not _is_stylesheet_link(tag, href):
            continue
        ref, from_proxy = _resolve_asset_ref(settings, repo_html, href)
        if not ref:
            continue
        jobs.append({"kind": "css", "tag": tag, "ref": ref, "from_proxy": from_proxy})
    for m in list(_SCRIPT_SRC_RE.finditer(html)):
        if len(jobs) >= max_asset_count:
            break
        ref, from_proxy = _resolve_asset_ref(settings, repo_html, m.group(2))
        if not ref:
            continue
        jobs.append(
            {
                "kind": "js",
                "full_tag": m.group(0),
                "pre": m.group(1) or "",
                "post": m.group(3) or "",
                "ref": ref,
                "from_proxy": from_proxy,
            }
        )
    for m in list(_IMG_SRC_RE.finditer(html)):
        if len(jobs) >= max_asset_count:
            break
        ref, from_proxy = _resolve_asset_ref(settings, repo_html, m.group(2))
        if not ref:
            continue
        jobs.append(
            {
                "kind": "img",
                "full_tag": m.group(0),
                "pre": m.group(1) or "",
                "post": m.group(3) or "",
                "ref": ref,
                "from_proxy": from_proxy,
            }
        )
    for m in list(_EMBED_PDF_RE.finditer(html)):
        if len(jobs) >= max_asset_count:
            break
        full_tag = m.group(0)
        if "application/pdf" not in full_tag.lower() and "article-asset-pdf" not in full_tag.lower():
            continue
        repo_path = _repo_path_from_proxy_src(settings, m.group(2))
        if not repo_path:
            continue
        # PDFs are always resolved via the proxy-URL format (no plain-relative path here).
        jobs.append({"kind": "pdf", "full_tag": full_tag, "ref": repo_path, "from_proxy": True})

    refs = sorted({j["ref"] for j in jobs})
    sem = asyncio.Semaphore(32)

    async def fetch_one(rp: str) -> tuple[str, Optional[bytes], str]:
        async with sem:
            content, ctype = await _fetch_asset_safe(settings, rp)
            return rp, content, ctype

    fetched = await asyncio.gather(*[fetch_one(rp) for rp in refs])
    assets = {rp: (content, ctype) for rp, content, ctype in fetched}

    inlined_tag_keys: set[str] = set()

    for job in jobs:
        if inlined_count >= max_asset_count or inlined_total_bytes >= max_total_bytes:
            break
        ref = job["ref"]
        content, ctype = assets.get(ref, (None, ""))
        if not content:
            continue
        kind = job["kind"]
        if kind in {"css", "js", "img"} and len(content) > _INLINE_MAX_ASSET_BYTES:
            continue
        if kind == "pdf" and len(content) > _INLINE_PDF_MAX_BYTES:
            continue
        if inlined_total_bytes + len(content) > max_total_bytes:
            break

        tag_key = job["tag"] if kind == "css" else job["full_tag"]

        if kind == "css":
            css = content.decode("utf-8", errors="replace")
            css = await _expand_css_text_imports(css, ref, settings)
            css = await _inline_css_url_references(css, ref, settings)
            if for_download and _link_stylesheet_is_print_only(job["tag"]):
                css = _unwrap_outer_print_media_block(css)
                style_open = '<style type="text/css" media="screen, print">'
            else:
                style_open = "<style>"
            html = html.replace(job["tag"], f"{style_open}\n{css}\n</style>", 1)
        elif kind == "js":
            js = content.decode("utf-8", errors="replace")
            js = re.sub(r"</script", "<\\/script", js, flags=re.I)
            js = await _embed_doxygen_navtree_icons(js, ref, settings)
            prelude = ""
            if ref.lower().endswith("navtree.js"):
                prelude, js = await _embed_doxygen_navtree_index(js, ref, settings)
            html = html.replace(
                job["full_tag"],
                f"{prelude}<script{job['pre']}{job['post']}>\n{js}\n</script>",
                1,
            )
        elif kind == "img":
            media = guess_media_type(ref, ctype)
            if media.startswith("text/"):
                continue
            b64 = base64.b64encode(content).decode("ascii")
            data_src = f"data:{media};base64,{b64}"
            html = html.replace(
                job["full_tag"],
                f'<img{job["pre"]} src="{data_src}"{job["post"]}>',
                1,
            )
        elif kind == "pdf":
            media = guess_media_type(ref, ctype)
            if "pdf" not in media.lower():
                continue
            b64 = base64.b64encode(content).decode("ascii")
            data_src = f"data:{media};base64,{b64}"
            new_tag = re.sub(
                r"\bsrc\s*=\s*[\"'][^\"']+[\"']",
                f'src="{data_src}"',
                job["full_tag"],
                count=1,
                flags=re.I,
            )
            html = html.replace(job["full_tag"], new_tag, 1)

        inlined_tag_keys.add(tag_key)
        inlined_count += 1
        inlined_total_bytes += len(content)

    # Any proxy-sourced reference that never got inlined (oversized, failed fetch, budget
    # exhausted, wrong media type) must not be left in the output: that URL now 404s (the
    # route it used to point at is gone) and exposes the backend host and repo path
    # directly in the served HTML. Strip the tag entirely rather than leave a dead,
    # information-leaking link. Non-proxy (plain relative) references are left as-is --
    # they never pointed at our backend and don't leak anything by staying unresolved.
    for job in jobs:
        if not job.get("from_proxy"):
            continue
        tag_key = job["tag"] if job["kind"] == "css" else job["full_tag"]
        if tag_key not in inlined_tag_keys:
            html = html.replace(tag_key, "", 1)

    return html


async def _render_html_for_path(
    file_path: str,
    settings: Settings,
    inline_assets: bool,
    *,
    for_download: bool = False,
) -> str:
    cached = _get_cached_render(file_path, inline_assets, for_download)
    if cached is not None:
        return cached

    content, content_type, status = await fetch_artifact(
        settings,
        file_path,
        timeout_seconds=_PRIMARY_HTML_FETCH_TIMEOUT_SECONDS,
    )
    if status == 404:
        raise HTTPException(status_code=404, detail="Not found in Artifactory")
    if status >= 400:
        raise HTTPException(status_code=502, detail=f"Artifactory returned {status}")
    if not (is_html_media_type(content_type) or file_path.lower().endswith((".html", ".htm"))):
        raise HTTPException(status_code=400, detail="Path is not an HTML document")

    text = content.decode("utf-8", errors="replace")
    resolved = resolve_repo_object_path(settings, file_path)
    text = await rewrite_kb_article_assets(text, resolved, settings)
    stylesheet_refs = _collect_stylesheet_href_refs(text, file_path, settings)
    script_refs = _collect_script_src_refs(text, file_path, settings)
    if inline_assets:
        # Viewer and download both always inline (the only caller passes inline_assets=True); use
        # the same generous caps so the merged CSS/JS/images step is not truncated in the iframe.
        # What still differs for downloads only: `for_download` adds article manifest CSS/JS,
        # stricter cleanup, and a separate cache entry — see below.
        max_count = _INLINE_DOWNLOAD_MAX_ASSET_COUNT
        max_total = _INLINE_DOWNLOAD_MAX_TOTAL_BYTES
        text = await _inline_assets(
            text,
            file_path,
            settings,
            max_asset_count=max_count,
            max_total_bytes=max_total,
            for_download=for_download,
        )
        if for_download and file_path.strip("/").startswith("Knowledgebase/Articles/"):
            # Bundle CSS/JS (e.g. menu.js-loaded pairN.js) live next to the article's own HTML,
            # so list just that folder instead of the whole repo via get_catalog_html_and_all().
            bundle_scope = posixpath.dirname(file_path.strip("/"))
            manifest_files = await list_all_files_recursive_storage_api(settings, bundle_scope)
            text = await _append_article_bundle_css(
                text, file_path, settings, manifest_files, stylesheet_refs
            )
            text = await _append_article_bundle_js(text, file_path, settings, manifest_files, script_refs)
    text = _sanitize_epublisher_html(text, for_download=for_download)
    _set_cached_render(file_path, inline_assets, for_download, text)
    return text


def _strip_offline_unwanted_markup(html: str) -> str:
    """Remove third-party script tags, Disqus host div, and social iframes from merged downloads."""

    def _strip_bad_script_tags(s: str) -> str:
        out_parts: list[str] = []
        pos = 0
        for m in _STRIP_EXTERNAL_SCRIPT_BY_SRC_RE.finditer(s):
            href = (m.group(1) or "").lower()
            if any(x in href for x in _EXTERNAL_SCRIPT_HOST_SNIPPETS):
                out_parts.append(s[pos : m.start()])
                pos = m.end()
        out_parts.append(s[pos:])
        return "".join(out_parts)

    html = _strip_bad_script_tags(html)
    html = _DISQUS_THREAD_DIV_RE.sub("", html)
    html = _TRACKING_IFRAME_RE.sub("", html)
    return html


def _sanitize_epublisher_html(html: str, *, for_download: bool = False) -> str:
    """
    Remove Synopsys/Adobe placeholders and optional vendor CSS that is not present in Artifactory.
    Stops browsers from requesting /js/adobe_inc.js (wrong origin) and missing font-awesome paths.
    When for_download is True, also drops third-party widgets/trackers from the merged file.
    """
    html = _SNPS_ADOBE_BLOCK_RE.sub("", html)
    html = _ADOBE_INC_SCRIPT_RE.sub("", html)
    html = _FONT_AWESOME_LINK_RE.sub("", html)
    if for_download:
        html = _strip_offline_unwanted_markup(html)
    return html


async def _resolve_rendered_html_target(
    file_path: str,
    settings: Settings,
) -> tuple[str, bytes, str, int]:
    """Resolve the target HTML path to render."""
    target_path = file_path
    content, content_type, status = await fetch_artifact(settings, target_path)
    if status == 404 and target_path.strip("/").lower().endswith("/index.html"):
        parent = posixpath.dirname(target_path.strip("/"))
        # Sibling HTML lives in this same folder, so list just the parent instead of the
        # whole repo via get_catalog_html_and_all().
        parent_files = await list_all_files_recursive_storage_api(settings, parent)
        siblings = [
            p.strip("/")
            for p in parent_files
            if p.lower().endswith((".html", ".htm"))
            and "/wwhdata/" not in p.lower()
            and "/search/" not in p.lower()
        ]
        if siblings:
            target_path = sorted(siblings)[0]
            content, content_type, status = await fetch_artifact(settings, target_path)
    return target_path, content, content_type, status


_TAG_ATTR_RE = re.compile(r'([\w:-]+)\s*=\s*"([^"]*)"')
_RELEASE_LANDING_CACHE_TTL_SECONDS = 300
_release_landing_cache: dict[str, tuple[float, str]] = {}


def _release_shell_guides(shell_html: str) -> list[tuple[str, str]]:
    """
    (href, label) for each guide a WebWorks Connect shell links to, in the shell's order:
    its "parcel" anchors, e.g. <a id="ARChitect_UserGuide:QC4GKRY7wtM"
    href="ARChitect_UserGuide.htm" title="ARChitect_UserGuide">.
    """
    guides: list[tuple[str, str]] = []
    seen: set[str] = set()
    for tag in re.findall(r"<a\b[^>]*>", shell_html, re.I):
        attrs = {k.lower(): v for k, v in _TAG_ATTR_RE.findall(tag)}
        parcel_id, href = attrs.get("id", ""), attrs.get("href", "")
        name = parcel_id.split(":", 1)[0]
        if ":" not in parcel_id or name == "group" or not href.lower().endswith((".htm", ".html")):
            continue
        if href in seen:
            continue
        seen.add(href)
        label = _html_unescape(attrs.get("title") or name).replace("_", " ").strip()
        guides.append((href, label or name))
    return guides


async def _release_shell_landing_html(shell_path: str, settings: Settings) -> str:
    """
    Static stand-in for a release-level WebWorks Connect shell (see _is_release_index_shell):
    the shell's own title plus its guides, each linked by view id to the guide's first
    table-of-contents page -- the same page that guide's row in /api/documents opens.
    """
    now = time.time()
    hit = _release_landing_cache.get(shell_path)
    if hit and hit[0] > now:
        return hit[1]

    content, _ctype, status = await fetch_artifact(settings, shell_path)
    if status != 200 or not content:
        raise HTTPException(status_code=502, detail=f"Artifactory returned {status}")
    shell_html = content.decode("utf-8", errors="replace")
    title_m = _TITLE_RE.search(shell_html)
    title = re.sub(r"\s+", " ", _html_unescape(title_m.group(1))).strip() if title_m else ""
    title = title or "Documentation"

    seg = [s for s in shell_path.strip("/").split("/") if s]
    folder = "/".join(seg[:-1])
    html_only, _all_files, _source = await _scoped_document_catalog(settings, "/".join(seg[:2]))
    all_html_sorted = sorted(h.strip("/") for h in html_only if isinstance(h, str))

    guides = _release_shell_guides(shell_html)
    sem = asyncio.Semaphore(_METADATA_LIST_CONCURRENCY)
    wrapper_paths = [posixpath.normpath(f"{folder}/{href}") for href, _label in guides]
    rows = await asyncio.gather(*[_fetch_artifact_metadata_row(settings, w, sem) for w in wrapper_paths])

    items: list[str] = []
    for (_href, label), (wrapper_path, wcontent, _wtype, wstatus) in zip(guides, rows):
        wrapper_html = wcontent.decode("utf-8", errors="replace") if wstatus == 200 and wcontent else ""
        target = (
            _first_toc_chapter(wrapper_path, wrapper_html, all_html_sorted)
            or _first_real_chapter_under(wrapper_path, all_html_sorted)
            or wrapper_path
        )
        vid = _short_view_id_for_path(target)
        items.append(f'<li><a href="{vid}" data-view-id="{vid}">{_html_escape(label)}</a></li>')

    body = f"<ul>{''.join(items)}</ul>" if items else "<p>No guides are available for this release.</p>"
    page = (
        "<!DOCTYPE html><html><head><meta charset=\"utf-8\">"
        f"<title>{_html_escape(title)}</title>"
        "<style>"
        "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;"
        "margin:24px;color:#1f2937;}"
        "h1{font-size:20px;font-weight:600;margin:0 0 16px;}"
        "ul{list-style:none;padding:0;margin:0;}"
        "li{padding:12px 0;border-bottom:1px solid #e5e7eb;}"
        "a{color:#1d4ed8;text-decoration:none;font-size:15px;}"
        "a:hover{text-decoration:underline;}"
        "</style></head>"
        f"<body><h1>{_html_escape(title)}</h1>{body}</body></html>"
    )
    _release_landing_cache[shell_path] = (now + _RELEASE_LANDING_CACHE_TTL_SECONDS, page)
    return page


async def _build_merged_view_html(target_path: str, settings: Settings) -> str:
    """Shared merged output for /api/view-id and /api/download."""
    # Before the disk cache: an older render of the shell itself may be cached there.
    if _is_release_index_shell(target_path):
        return await _release_shell_landing_html(target_path, settings)
    cached = _get_cached_merged_html_from_disk(settings, target_path)
    if cached is not None:
        # Cache may contain HTML produced before route renames; rewrite links again
        # so old cached blobs still emit current short-id endpoints.
        text = _rewrite_internal_html_hrefs_to_merged_view(cached, target_path, settings)
        text = _inject_merged_view_scroll_fix(text)
        # Warm L1 in-memory cache for fastest subsequent responses.
        _set_cached_render(target_path, inline_assets=True, for_download=True, html=text)
        return text

    text = await _render_html_for_path(target_path, settings, inline_assets=True, for_download=True)
    text = _rewrite_internal_html_hrefs_to_merged_view(text, target_path, settings)
    text = _strip_inlined_script_blocks_for_view(text)
    text = _inject_merged_view_scroll_fix(text)
    _store_cached_merged_html_to_disk(settings, target_path, text)
    return text


_METADATA_LIST_CONCURRENCY = 24
_METADATA_ROW_FETCH_TIMEOUT_SECONDS = 6.0
_DOCUMENTS_METADATA_CACHE_TTL_SECONDS = 300
_documents_metadata_cache: dict[
    tuple[str, int, int, bool, bool],
    tuple[float, dict[str, Any]],
] = {}

_DOCUMENTS_SCAN_CACHE_TTL_SECONDS = 3600
_documents_scan_cache: dict[str, tuple[float, list[str], list[str], Optional[str]]] = {}


async def _scoped_document_catalog(settings: Settings, scope: str) -> tuple[list[str], list[str], Optional[str]]:
    now = time.time()
    hit = _documents_scan_cache.get(scope)
    if hit and hit[0] > now:
        return hit[1], hit[2], hit[3]

    try:
        all_files = await list_all_files_recursive_storage_api(settings, scope)
        html_only = sorted(p for p in all_files if p.lower().endswith((".html", ".htm")))
        source = "artifactory:storage-api"
    except Exception as exc:
        _log.warning("Scoped document catalog scan failed for %s: %s", scope, exc, exc_info=True)
        html_only, all_files, source = [], [], None

    _documents_scan_cache[scope] = (now + _DOCUMENTS_SCAN_CACHE_TTL_SECONDS, html_only, all_files, source)
    return html_only, all_files, source


async def _fetch_artifact_metadata_row(
    settings: Settings,
    path: str,
    sem: asyncio.Semaphore,
) -> tuple[str, Optional[bytes], str, int]:
    """Single Artifactory fetch for metadata extraction; used in parallel batches."""
    async with sem:
        try:
            content, content_type, status = await fetch_artifact(
                settings,
                path,
                timeout_seconds=_METADATA_ROW_FETCH_TIMEOUT_SECONDS,
            )
            return path, content, content_type or "", status
        except Exception:
            return path, None, "", 0


def _is_standalone_pdf(path: str) -> bool:
    seg = [s for s in path.strip("/").split("/") if s]
    if len(seg) <= 5:  # Knowledgebase, Documents, Product, Version, file.pdf
        return True
    parent_folder = seg[-2]
    stem = posixpath.splitext(seg[-1])[0]
    return stem.lower() == parent_folder.lower()


# Knowledgebase/Documents/<Product>/<Release>/<file>: path depth of a release-level file.
_RELEASE_LEVEL_DEPTH = 5


def _is_release_index_shell(path: str) -> bool:
    """
    A release-level index.htm(l) (e.g. DesignWare Cores ARC Tools/U-2022.12/index.html) is a
    WebWorks Connect help-viewer shell: the release's documentation-set landing page
    ("ARC Software Tools"), but as an empty layout whose JS loads each guide's TOC and pages
    by relative URL and #page/... hash -- which can't run from inlined srcDoc HTML. It's
    rendered as a static landing page instead (_release_shell_landing_html).
    """
    seg = [s for s in path.strip("/").split("/") if s]
    return (
        len(seg) == _RELEASE_LEVEL_DEPTH
        and seg[0].lower() == "knowledgebase"
        and seg[1].lower() == "documents"
        and seg[-1].lower() in ("index.html", "index.htm")
    )


def _document_product_version_from_path(path: str) -> tuple[Optional[str], Optional[str]]:
    seg = [s for s in path.strip("/").split("/") if s]
    if len(seg) >= 4 and seg[0].lower() == "knowledgebase" and seg[1].lower() == "documents":
        return seg[2], seg[3]
    return None, None


def _path_matches_search(path: str, needle: str) -> bool:
    """
    Case-insensitive match against product, release, and a filename-derived title --
    same fields the Documents table shows. Matches on the path alone (no fetch) so
    search can filter the full dataset before per-page metadata is fetched, same as
    require_assets/prefer_content_pages above; matching against each page's live
    <title> instead would mean fetching every document up front, which is exactly
    the full-catalog-render cost this listing was built to avoid.
    """
    product, release = _document_product_version_from_path(path)
    stem = posixpath.splitext(posixpath.basename(path.strip("/")))[0]
    title_guess = stem.replace("_", " ")
    haystacks = (title_guess, product, release)
    return any(needle in (h or "").lower() for h in haystacks)


async def _list_document_metadata_impl(
    *,
    prefix: str,
    page: int,
    page_size: int,
    require_assets: bool,
    prefer_content_pages: bool,
    settings: Settings,
    search: str = "",
) -> dict[str, Any]:
    scope = prefix.strip("/")
    needle = search.strip().lower()
    cache_key = (scope, page, page_size, require_assets, prefer_content_pages, needle)
    now = time.time()
    hit = _documents_metadata_cache.get(cache_key)
    if hit and hit[0] > now:
        return hit[1]
    html_only, all_files, source = await _scoped_document_catalog(settings, scope)
    scoped_html_all = list(html_only)

    all_files_sorted = sorted(f.strip("/") for f in all_files if isinstance(f, str))
    scoped_html_all_sorted = sorted(h.strip("/") for h in scoped_html_all if isinstance(h, str))

    selected = list(html_only)
    if require_assets:
        selected = [p for p in selected if _has_bundle_assets(p, all_files_sorted)]
    if prefer_content_pages:
        mapped: list[str] = []
        seen: set[str] = set()
        for p in selected:
            cp = _bundle_first_content_html(p, scoped_html_all_sorted) or p
            if cp not in seen:
                mapped.append(cp)
                seen.add(cp)
        selected = mapped

    pdf_paths = [p for p in all_files_sorted if p.lower().endswith(".pdf") and _is_standalone_pdf(p)]
    selected = sorted(set(selected) | set(pdf_paths))

    if needle:
        selected = [p for p in selected if _path_matches_search(p, needle)]

    total_count = len(selected)
    start = (page - 1) * page_size
    page_paths = selected[start : start + page_size]
    html_page_paths = [p for p in page_paths if not p.lower().endswith(".pdf")]
    sem = asyncio.Semaphore(_METADATA_LIST_CONCURRENCY)
    primary_rows = await asyncio.gather(
        *[_fetch_artifact_metadata_row(settings, p, sem) for p in html_page_paths]
    )

    path_meta: dict[str, dict[str, Optional[str]]] = {}
    wrappers_needed: set[str] = set()
    toc_redirect_needed: dict[str, str] = {}

    for path, content, content_type, status in primary_rows:
        if status != 200 or not content:
            continue
        if not (is_html_media_type(content_type) or path.lower().endswith((".html", ".htm"))):
            continue
        html_text = content.decode("utf-8", errors="replace")
        try:
            meta = _clean_bundle_title(_extract_document_metadata(html_text), path)
        except Exception:
            continue
        path_meta[path] = meta
        bundle_wrapper = _bundle_wrapper_html(path, scoped_html_all_sorted)
        if not (meta.get("document_number") or meta.get("product") or meta.get("document_type")):
            if bundle_wrapper:
                wrappers_needed.add(bundle_wrapper)

        raw_title_m = _TITLE_RE.search(html_text)
        raw_title = re.sub(r"\s+", " ", raw_title_m.group(1)).strip() if raw_title_m else ""
        if raw_title and _GENERIC_HTML_TITLE_RE.match(raw_title):
            redirect = _first_toc_chapter(path, html_text, scoped_html_all_sorted) or _first_real_chapter_under(
                path, scoped_html_all_sorted
            )
            if redirect and redirect != path:
                toc_redirect_needed[path] = redirect

    wrapper_meta_cache: dict[str, dict[str, Optional[str]]] = {}
    if wrappers_needed:
        w_rows = await asyncio.gather(
            *[_fetch_artifact_metadata_row(settings, w, sem) for w in sorted(wrappers_needed)]
        )
        for wpath, wcontent, wtype, wstatus in w_rows:
            if wstatus != 200 or not wcontent:
                wrapper_meta_cache[wpath] = {}
                continue
            if not (is_html_media_type(wtype) or wpath.lower().endswith((".html", ".htm"))):
                wrapper_meta_cache[wpath] = {}
                continue
            try:
                wrapper_meta_cache[wpath] = _clean_bundle_title(
                    _extract_document_metadata(wcontent.decode("utf-8", errors="replace")), wpath
                )
            except Exception:
                wrapper_meta_cache[wpath] = {}

    items: list[dict[str, Optional[str]]] = []
    handled_paths: set[str] = set()
    for path in page_paths:
        if path not in path_meta:
            continue
        handled_paths.add(path.strip("/"))
        meta = dict(path_meta[path])
        bundle_wrapper = _bundle_wrapper_html(path, scoped_html_all_sorted)
        if not (meta.get("document_number") or meta.get("product") or meta.get("document_type")):
            wrapper = bundle_wrapper
            if wrapper:
                w_meta = wrapper_meta_cache.get(wrapper, {})
                if w_meta:
                    meta["document_number"] = meta.get("document_number") or w_meta.get("document_number")
                    meta["product"] = meta.get("product") or w_meta.get("product")
                    meta["document_type"] = meta.get("document_type") or w_meta.get("document_type")
                    if not meta.get("title"):
                        meta["title"] = w_meta.get("title")

        meta["document_type"] = meta.get("document_type") or "HTML"
        effective_path = toc_redirect_needed.get(path, path)

        path_product, path_release = _document_product_version_from_path(effective_path)
        meta["product"] = meta.get("product") or path_product
        meta["release"] = path_release

        items.append(
            {
                "path": effective_path,
                "view_id": _short_view_id_for_path(effective_path),
                **meta,
            }
        )

    # Per-row fallback: if any live rows are missing, fill from manifest/path so UI has usable data fast.
    for p in page_paths:
        ps = p.strip("/")
        if ps in handled_paths:
            continue
        stem = posixpath.splitext(posixpath.basename(ps))[0]
        fallback_title = stem.replace("_", " ").strip() or None
        is_pdf = ps.lower().endswith(".pdf")
        fallback_product, fallback_release = _document_product_version_from_path(ps)
        items.append(
            {
                "path": ps,
                "view_id": _short_view_id_for_path(ps),
                "document_number": None,
                "title": fallback_title,
                "product": fallback_product,
                "release": fallback_release,
                "document_type": "PDF" if is_pdf else "HTML",
                "metadata_source": None if is_pdf else "manifest-fallback",
                "artifactory_live": None if is_pdf else False,
            }
        )

    # Stable order matching `selected`'s sort, regardless of which pass (live-fetched vs.
    # fallback/PDF) produced each row.
    items.sort(key=lambda it: it.get("path") or "")
    _remember_short_view_id_paths(settings, [it["path"] for it in items if it.get("path")])

    resp = {
        "prefix": scope,
        "count": total_count,
        "page": page,
        "page_size": page_size,
        "total_pages": (total_count + page_size - 1) // page_size if page_size else 1,
        "source": source,
        "require_assets": require_assets,
        "prefer_content_pages": prefer_content_pages,
        "items": items,
    }
    _documents_metadata_cache[cache_key] = (now + _DOCUMENTS_METADATA_CACHE_TTL_SECONDS, resp)
    return resp


@app.get("/api/documents", response_model=DocumentMetadataResponse)
async def list_document_metadata(
    prefix: str = Query(
        "Knowledgebase/Documents",
        description="Repo path prefix (no leading slash).",
    ),
    page: int = Query(1, ge=1, description="1-based page number."),
    page_size: int = Query(
        500,
        ge=1,
        le=1000,
        description=(
            "Documents per page. Metadata is only fetched for this page, not the whole match set."
        ),
    ),
    require_assets: bool = Query(
        False,
        description="If true, only HTML paths whose bundle has related assets (css/js/images) in the catalog.",
    ),
    prefer_content_pages: bool = Query(
        False,
        description="If true, pick one content page per WebWorks bundle instead of listing every chapter HTML.",
    ),
    search: str = Query(
        "",
        description=(
            "Case-insensitive match against product, release, and a filename-derived title. "
            "Matches on the path alone, not each page's live <title> (that would mean fetching "
            "every document up front)."
        ),
    ),
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, Any]:
    validate_user_session(user_session)
    return await _list_document_metadata_impl(
        prefix=prefix,
        page=page,
        page_size=page_size,
        require_assets=require_assets,
        prefer_content_pages=prefer_content_pages,
        settings=settings,
        search=search,
    )


async def _fetch_bundle_title(path: str, settings: Settings) -> Optional[str]:
    """
    A bundle sub-page's own <title> is usually a section name ("Modules", "Preface"), so
    report the bundle's title instead, keeping it constant across the bundle:
    - WebWorks: the guide page beside an ancestor folder of the same name
      (.../Guide.htm next to .../Guide/), nearest first; its title is the guide name.
    - Doxygen: an index.html/.htm sibling in the page's own folder ("Main Page").
    Only below the release folder: release-level files are separate documents, and the
    release-level index.htm is a WebWorks Connect shell whose title ("ARC Software Tools")
    isn't any one document's name. Path-based guesses: a missing candidate is a quick 404.
    """
    seg = [s for s in path.strip("/").split("/") if s]
    if len(seg) <= _RELEASE_LEVEL_DEPTH:
        return None

    for depth in range(len(seg) - 1, _RELEASE_LEVEL_DEPTH - 1, -1):
        folder = "/".join(seg[:depth])
        for ext in (".htm", ".html"):
            meta = await _fetch_lightweight_target_metadata(folder + ext, settings)
            if meta.get("title"):
                return meta["title"]

    if posixpath.splitext(seg[-1])[0].lower() != "index":
        folder = "/".join(seg[:-1])
        for index_name in ("index.html", "index.htm"):
            meta = await _fetch_lightweight_target_metadata(f"{folder}/{index_name}", settings)
            if meta.get("title"):
                return meta["title"]
    return None


@app.get("/api/documents/{view_id}", response_model=DocumentDetailsResponse)
async def get_document_details(
    view_id: str,
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, Any]:
    """
    Single document's metadata (title, product, release, type) for the document view
    page to show alongside the rendered HTML/PDF, without re-fetching/parsing the full
    rendered content. Mirrors GET /api/articles/{article_number} for Articles.
    """
    validate_user_session(user_session)
    sid = (view_id or "").strip().lower()
    if not _is_valid_view_id(sid):
        raise HTTPException(status_code=400, detail="Invalid view id")
    path = await _resolve_article_path_from_view_id(sid, settings)
    if not path:
        raise HTTPException(status_code=404, detail="Unknown view id")

    path_product, path_release = _document_product_version_from_path(path)
    stem = posixpath.splitext(posixpath.basename(path.strip("/")))[0]
    fallback_title = stem.replace("_", " ").strip() or None
    is_pdf = path.lower().endswith(".pdf")

    meta = await _fetch_lightweight_target_metadata(path, settings)
    bundle_title = await _fetch_bundle_title(path, settings)
    title = bundle_title or meta.get("title") or fallback_title
    return {
        "view_id": sid,
        "path": path,
        "title": title,
        "product": meta.get("product") or path_product,
        "release": path_release,
        "document_type": meta.get("document_type") or ("PDF" if is_pdf else "HTML"),
    }


@app.get("/api/articles", response_model=DocumentMetadataResponse)
async def list_article_metadata(
    prefix: str = Query(
        "Knowledgebase/Articles",
        description="Repo path prefix (no leading slash). Matches the Articles section on the home page.",
    ),
    page: int = Query(1, ge=1, description="1-based page number."),
    page_size: int = Query(
        200,
        ge=1,
        le=500,
        description="Articles per page. Metadata is only fetched for this page, not the whole match set.",
    ),
    require_assets: bool = Query(
        True,
        description=(
            "Defaults to true for /api/articles: only bundles with sibling css/js/images in the catalog. "
            "Set false if you need every HTML file (large list)."
        ),
    ),
    prefer_content_pages: bool = Query(
        True,
        description=(
            "Defaults to true for /api/articles: one row per WebWorks bundle (main rendered topic). "
            "Set false to return each chapter HTML (can be hundreds)."
        ),
    ),
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, Any]:
    validate_user_session(user_session)
    return await _list_document_metadata_impl(
        prefix=prefix,
        page=page,
        page_size=page_size,
        require_assets=require_assets,
        prefer_content_pages=prefer_content_pages,
        settings=settings,
    )


async def _download_rendered_html_for_path(
    file_path: str,
    settings: Settings = Depends(get_settings),
) -> Response:
    """
    Same merged HTML as GET /api/view-id (inlined CSS/JS/images, manifest bundle merge,
    internal links rewritten to short ids), with Content-Disposition attachment.
    """
    if not file_path.strip():
        raise HTTPException(status_code=404, detail="Path required")

    target_path, content, content_type, status = await _resolve_rendered_html_target(file_path, settings)
    if status == 404:
        raise HTTPException(status_code=404, detail="Not found in Artifactory")
    if status >= 400:
        raise HTTPException(status_code=502, detail=f"Artifactory returned {status}")
    if not (is_html_media_type(content_type) or target_path.lower().endswith((".html", ".htm"))):
        media = guess_media_type(target_path, content_type)
        return Response(content=content, media_type=media)

    text = await _build_merged_view_html(target_path, settings)
    text = _materialize_data_view_id_links_for_download(text, settings)
    text = _absolutize_view_id_links_for_download(text, settings)
    out_name = f"{Path(target_path).stem}.rendered.html"
    return Response(
        content=text.encode("utf-8"),
        media_type="text/html; charset=utf-8",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(out_name)}",
            "Cache-Control": _MERGED_HTML_CACHE_CONTROL,
        },
    )


async def _view_rendered_html_for_path(
    file_path: str,
    settings: Settings = Depends(get_settings),
) -> Response:
    """
    Browser-viewable merged HTML; same pipeline as /api/download except inline display (no attachment).
    """
    if not file_path.strip():
        raise HTTPException(status_code=404, detail="Path required")

    target_path, content, content_type, status = await _resolve_rendered_html_target(file_path, settings)
    if status == 404:
        raise HTTPException(status_code=404, detail="Not found in Artifactory")
    if status >= 400:
        raise HTTPException(status_code=502, detail=f"Artifactory returned {status}")
    if not (is_html_media_type(content_type) or target_path.lower().endswith((".html", ".htm"))):
        media = guess_media_type(target_path, content_type)
        return Response(content=content, media_type=media)

    text = await _build_merged_view_html(target_path, settings)
    return Response(
        content=text.encode("utf-8"),
        media_type="text/html; charset=utf-8",
        headers={"Cache-Control": _MERGED_HTML_CACHE_CONTROL},
    )


@app.get("/api/view-id/{view_id}/links", response_model=InternalLinksResponse)
async def list_internal_links_by_view_id(
    view_id: str,
    limit: int = Query(500, ge=0, description="Max internal links to return; `0` means no cap."),
    include_target_metadata: bool = Query(
        True,
        description="If true, include target article number/type/title for resolved internal links.",
    ),
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, Any]:
    validate_user_session(user_session)
    sid = (view_id or "").strip().lower()
    if not _is_valid_view_id(sid):
        raise HTTPException(status_code=400, detail="Invalid view id")
    path = await _resolve_article_path_from_view_id(sid, settings)
    if not path:
        raise HTTPException(status_code=404, detail="Unknown view id")
    if path.lower().endswith(".pdf"):
        return {
            "view_id": sid,
            "path": path,
            "article_number": None,
            "article_type": None,
            "title": Path(path).stem,
            "count": 0,
            "links": [],
        }

    html = await _build_merged_view_html(path, settings)
    src_meta = _extract_document_metadata(html)
    _, path_article_type = _extract_article_path_parts(path)
    src_article_number = _normalize_article_number(src_meta.get("document_number"), path)
    src_article_type = src_meta.get("document_type") or path_article_type
    src_title = _index_title_from_main_html(path, [path.strip("/")]) or src_meta.get("title") or Path(path).stem
    raw_entries: list[dict[str, Any]] = []
    resolved_path_cache: dict[str, Optional[str]] = {}
    target_paths_needing_metadata: set[str] = set()

    for m in _A_FULL_TAG_RE.finditer(html):
        pre, href, post, inner = m.group(1), (m.group(2) or "").strip(), m.group(3), m.group(4)
        if not href or href == "#":
            continue
        data_id_match = re.search(r'data-view-id\s*=\s*["\']([0-9a-f]{16})["\']', f"{pre} {post}", re.I)
        target_view_id = (data_id_match.group(1).lower() if data_id_match else None)
        target_path = None
        if target_view_id:
            if target_view_id not in resolved_path_cache:
                resolved_path_cache[target_view_id] = await _resolve_article_path_from_view_id(
                    target_view_id, settings
                )
            target_path = resolved_path_cache[target_view_id]
            if include_target_metadata and target_path:
                target_paths_needing_metadata.add(target_path)
        elif not href.lower().endswith((".html", ".htm", ".pdf")):
            # Skip non-internal/non-content links.
            continue
        raw_entries.append(
            {"href": href, "inner": inner, "target_view_id": target_view_id, "target_path": target_path}
        )

    sem = asyncio.Semaphore(16)

    async def fetch_target_meta(tp: str) -> tuple[str, dict[str, Optional[str]]]:
        async with sem:
            return tp, await _fetch_lightweight_target_metadata(tp, settings)

    target_meta_by_path: dict[str, dict[str, Optional[str]]] = {}
    if target_paths_needing_metadata:
        fetched_meta = await asyncio.gather(
            *[fetch_target_meta(tp) for tp in target_paths_needing_metadata]
        )
        target_meta_by_path = dict(fetched_meta)

    links: list[InternalLinkItem] = []
    seen: set[tuple[str, str, str]] = set()

    for entry in raw_entries:
        href, inner, target_view_id, target_path = (
            entry["href"], entry["inner"], entry["target_view_id"], entry["target_path"]
        )
        target_article_number = None
        target_article_type = None
        target_title = None
        if target_path and target_path in target_meta_by_path:
            t_meta = target_meta_by_path[target_path]
            target_article_number = _normalize_article_number(t_meta.get("document_number"), target_path)
            target_article_type = t_meta.get("document_type")
            target_title = (
                _index_title_from_main_html(target_path, [target_path.strip("/")])
                or t_meta.get("title")
                or Path(target_path).stem
            )

        source_anchor = None
        frag_idx = href.find("#")
        if frag_idx != -1 and frag_idx + 1 < len(href):
            source_anchor = href[frag_idx + 1 :]

        text = _clean_anchor_text(inner)
        key = (text, href, target_view_id or "")
        if key in seen:
            continue
        seen.add(key)
        links.append(
            InternalLinkItem(
                text=text,
                href=href or None,
                source_anchor=source_anchor,
                target_view_id=target_view_id,
                target_path=target_path,
                target_article_number=target_article_number,
                target_article_type=target_article_type,
                target_title=target_title,
            )
        )
        if limit and len(links) >= limit:
            break

    return {
        "view_id": sid,
        "path": path,
        "article_number": src_article_number,
        "article_type": src_article_type,
        "title": src_title,
        "count": len(links),
        "links": links,
    }


@app.get("/api/view-id/{view_id}")
async def view_rendered_html_by_id(
    view_id: str,
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> Response:
    """
    Short, shareable route for article rendering.
    Example: /api/view-id/2f6aa56cb89ca74f
    """
    validate_user_session(user_session)
    sid = (view_id or "").strip().lower()
    if not _is_valid_view_id(sid):
        raise HTTPException(status_code=400, detail="Invalid view id")
    path = await _resolve_article_path_from_view_id(sid, settings)
    if not path:
        raise HTTPException(status_code=404, detail="Unknown view id")
    return await _view_rendered_html_for_path(path, settings)


@app.get("/api/download-id/{view_id}")
async def download_rendered_html_by_id(
    view_id: str,
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> Response:
    """
    Short, shareable route for downloading rendered HTML by stable id.
    Example: /api/download-id/2f6aa56cb89ca74f
    """
    validate_user_session(user_session)
    sid = (view_id or "").strip().lower()
    if not _is_valid_view_id(sid):
        raise HTTPException(status_code=400, detail="Invalid view id")
    path = await _resolve_article_path_from_view_id(sid, settings)
    if not path:
        raise HTTPException(status_code=404, detail="Unknown view id")
    return await _download_rendered_html_for_path(path, settings)
