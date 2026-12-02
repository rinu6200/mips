"""Artifactory URL building and HTTP fetch (single place for DRY)."""

from __future__ import annotations

import asyncio
import posixpath
import re
import time
from typing import Final, Optional, Tuple, Union
from urllib.parse import quote, unquote

import httpx

from app.config import Settings

# Synopsys KB: <img ... src="000006273/images/image1.png" ...> (Documents may use .pdf/.jpg)
_KB_IMG_TAG_RE: Final[re.Pattern[str]] = re.compile(
    r'<img\s+([^>]*?)src\s*=\s*["\'](\d+)/images/image(\d+)\.(png|pdf|jpe?g|gif|webp)["\']([^>]*?)/?>',
    re.I | re.DOTALL,
)

_HTML_CT: Final[re.Pattern[str]] = re.compile(r"text/html|application/xhtml\+xml", re.I)
_shared_client: Optional[httpx.AsyncClient] = None
_shared_client_key: Optional[tuple[str, str, str, bool]] = None

# Per-path Storage API metadata; avoids N HTTP calls repeating for the same paths (e.g. index pagination).
_STORAGE_ITEM_METADATA_CACHE_TTL_SECONDS = 300
_storage_item_metadata_cache: dict[tuple[str, str, str], tuple[float, dict]] = {}


def invalidate_storage_item_metadata_cache() -> None:
    """Clear cached Artifactory storage metadata (e.g. after catalog refresh or promotion)."""
    _storage_item_metadata_cache.clear()


def _client_key(settings: Settings) -> tuple[str, str, str, bool]:
    return (
        settings.ARTIFACTORY_URL,
        settings.ARTIFACTORY_USERNAME,
        settings.ARTIFACTORY_REPO,
        bool(settings.ARTIFACTORY_VERIFY_SSL),
    )


def _get_or_create_shared_client(settings: Settings) -> httpx.AsyncClient:
    global _shared_client, _shared_client_key
    key = _client_key(settings)
    if _shared_client and not _shared_client.is_closed and _shared_client_key == key:
        return _shared_client
    if _shared_client and not _shared_client.is_closed:
        # Old client is no longer suitable for current settings.
        asyncio.create_task(_shared_client.aclose())
    verify: Union[bool, str] = settings.ARTIFACTORY_VERIFY_SSL
    _shared_client = httpx.AsyncClient(
        auth=(settings.ARTIFACTORY_USERNAME, settings.ARTIFACTORY_PASSWORD),
        verify=verify,
        timeout=httpx.Timeout(30.0),
        follow_redirects=True,
        limits=httpx.Limits(max_connections=64, max_keepalive_connections=32),
    )
    _shared_client_key = key
    return _shared_client


async def close_shared_http_client() -> None:
    global _shared_client, _shared_client_key
    if _shared_client and not _shared_client.is_closed:
        await _shared_client.aclose()
    _shared_client = None
    _shared_client_key = None


def normalize_artifactory_base(url: str) -> str:
    u = url.rstrip("/")
    if not u.endswith("/artifactory"):
        u = u + "/artifactory"
    return u


def resolve_repo_object_path(settings: Settings, file_path: str) -> str:
    """
    Resolve to a repo-relative object path.

    Rules:
    - If file_path already starts with ARTIFACTORY_PATH_PREFIX, keep it.
    - If file_path already looks repo-absolute (shares the same top-level segment as prefix),
      keep it. This allows mixed roots like Knowledgebase/Documents and Knowledgebase/Articles.
    - Otherwise prepend ARTIFACTORY_PATH_PREFIX.
    """
    path = file_path.strip().strip("/")
    prefix = (settings.ARTIFACTORY_PATH_PREFIX or "").strip().strip("/")
    if not prefix:
        return path
    if path == prefix or path.startswith(prefix + "/"):
        return path
    prefix_root = prefix.split("/", 1)[0]
    if prefix_root and (path == prefix_root or path.startswith(prefix_root + "/")):
        return path
    return f"{prefix}/{path}" if path else prefix


class PathTraversalError(ValueError):
    """Raised when a repo-relative path contains a traversal segment or escapes its root."""


# Matches a path segment that is pure traversal: `.`, `..`, or the `..;`-style matrix-
# parameter form some proxies/containers strip before routing but still pass through to
# the filesystem underneath (classic WAF-bypass trick) -- with or without trailing params.
_TRAVERSAL_SEGMENT_RE = re.compile(r"^\.{1,2}(;.*)?$")


def _fully_decode(value: str) -> str:
    """Repeatedly URL-decode so double/triple-encoded traversal sequences can't slip through."""
    decoded = value
    for _ in range(5):
        new = unquote(decoded)
        if new == decoded:
            return decoded
        decoded = new
    return decoded


def _assert_no_path_traversal(path: str) -> None:
    """Rejects `.`/`..`/`..;` segments anywhere in the path, including URL-encoded forms."""
    decoded = _fully_decode(path).replace("\\", "/")
    for segment in decoded.split("/"):
        if _TRAVERSAL_SEGMENT_RE.match(segment.strip()):
            raise PathTraversalError(f"Path traversal segment rejected: {segment!r} in {path!r}")


def _assert_within_configured_root(settings: Settings, path: str) -> None:
    """
    When ARTIFACTORY_PATH_PREFIX is set, the resolved path must stay under its top-level
    segment -- matching resolve_repo_object_path's own sibling-root rule (e.g. a prefix of
    Knowledgebase/Articles still allows Knowledgebase/Documents), not the literal prefix.
    """
    prefix = (settings.ARTIFACTORY_PATH_PREFIX or "").strip().strip("/")
    if not prefix:
        return
    p = path.strip("/")
    if not p:
        return
    prefix_root = prefix.split("/", 1)[0]
    if p != prefix_root and not p.startswith(prefix_root + "/"):
        raise PathTraversalError(f"Path {path!r} escapes configured root {prefix_root!r}")


def artifact_file_url(settings: Settings, file_path: str) -> str:
    base = normalize_artifactory_base(settings.ARTIFACTORY_URL)
    repo = settings.ARTIFACTORY_REPO.strip("/")
    path = resolve_repo_object_path(settings, file_path).strip("/")
    _assert_no_path_traversal(path)
    _assert_within_configured_root(settings, path)
    if path:
        return f"{base}/{repo}/{quote(path, safe='/')}"
    return f"{base}/{repo}/"


def proxy_public_url(settings: Settings, repo_relative_path: str) -> str:
    """Absolute URL to this proxy for a repo-relative path (e.g. KB/articles/.../file.pdf)."""
    public = settings.STARLING_API_BASE_URL.rstrip("/")
    proxy = settings.PROXY_ROUTE_PREFIX.rstrip("/")
    path = repo_relative_path.strip("/")
    return f"{public}{proxy}/{quote(path, safe='/')}"


def proxy_base_href_for_html(settings: Settings, file_path: str) -> str:
    """Directory URL on *this* backend so relative CSS/JS/images resolve through the proxy."""
    logical = resolve_repo_object_path(settings, file_path)
    parent = "/".join(logical.strip("/").split("/")[:-1])
    prefix = settings.PROXY_ROUTE_PREFIX.rstrip("/")
    public = settings.STARLING_API_BASE_URL.rstrip("/")
    if parent:
        return f"{public}{prefix}/{parent}/"
    return f"{public}{prefix}/"


def inject_html_base(html: str, base_href: str) -> str:
    tag = f'<base href="{base_href}">'
    if re.search(r"<base\s[^>]*>", html, re.I):
        return re.sub(r"<base\s[^>]*>", tag, html, count=1, flags=re.I)
    if re.search(r"<head[^>]*>", html, re.I):
        return re.sub(r"(<head[^>]*>)", r"\1" + tag, html, count=1, flags=re.I)
    return tag + html


def guess_media_type(path: str, fallback: Optional[str]) -> str:
    if fallback and fallback.split(";")[0].strip() not in ("application/octet-stream", ""):
        return fallback.split(";")[0].strip()
    lower = path.lower()
    if lower.endswith(".html") or lower.endswith(".htm"):
        return "text/html; charset=utf-8"
    if lower.endswith(".css"):
        return "text/css; charset=utf-8"
    if lower.endswith(".js"):
        return "text/javascript; charset=utf-8"
    if lower.endswith(".json"):
        return "application/json; charset=utf-8"
    if lower.endswith(".svg"):
        return "image/svg+xml"
    if lower.endswith(".png"):
        return "image/png"
    if lower.endswith(".jpg") or lower.endswith(".jpeg"):
        return "image/jpeg"
    if lower.endswith(".gif"):
        return "image/gif"
    if lower.endswith(".webp"):
        return "image/webp"
    if lower.endswith(".ico"):
        return "image/x-icon"
    if lower.endswith(".pdf"):
        return "application/pdf"
    if lower.endswith(".woff2"):
        return "font/woff2"
    if lower.endswith(".woff"):
        return "font/woff"
    if lower.endswith(".ttf"):
        return "font/ttf"
    return fallback or "application/octet-stream"


def is_html_media_type(content_type: Optional[str]) -> bool:
    if not content_type:
        return False
    return bool(_HTML_CT.search(content_type))


def storage_api_url(settings: Settings, folder_path: str) -> str:
    """GET .../api/storage/{repo}/{path} (JSON with children)."""
    base = normalize_artifactory_base(settings.ARTIFACTORY_URL)
    repo = settings.ARTIFACTORY_REPO.strip("/")
    p = folder_path.strip("/")
    _assert_no_path_traversal(p)
    _assert_within_configured_root(settings, p)
    if p:
        return f"{base}/api/storage/{repo}/{quote(p, safe='/')}"
    return f"{base}/api/storage/{repo}"


async def list_storage_children(settings: Settings, folder_path: str) -> list[dict]:
    url = storage_api_url(settings, folder_path)
    client = _get_or_create_shared_client(settings)
    r = await client.get(url, timeout=60.0)
    if r.status_code != 200:
        return []
    data = r.json()
    return list(data.get("children") or [])


async def get_storage_item_metadata(settings: Settings, file_path: str) -> dict:
    """
    Fetch Artifactory storage metadata for one repo-relative file path.
    Returns {} on failure or non-200 responses.
    Results are cached briefly to avoid duplicate Storage API traffic (e.g. articles index dates).
    """
    p = resolve_repo_object_path(settings, file_path).strip("/")
    cache_key = (
        settings.ARTIFACTORY_URL,
        settings.ARTIFACTORY_REPO.strip("/"),
        p,
    )
    now = time.time()
    hit = _storage_item_metadata_cache.get(cache_key)
    if hit and hit[0] > now:
        return hit[1]

    url = storage_api_url(settings, p)
    client = _get_or_create_shared_client(settings)
    r = await client.get(url, timeout=30.0)
    if r.status_code != 200:
        out: dict = {}
    else:
        data = r.json()
        out = data if isinstance(data, dict) else {}
    _storage_item_metadata_cache[cache_key] = (now + _STORAGE_ITEM_METADATA_CACHE_TTL_SECONDS, out)
    return out


def _child_name(child: dict) -> str:
    uri = (child.get("uri") or "").lstrip("/")
    return uri


def _join_repo_path(prefix: str, name: str) -> str:
    p = prefix.strip().strip("/")
    n = (name or "").strip().strip("/")
    if not n:
        return p
    if not p:
        return n
    return f"{p}/{n}"


async def list_all_files_recursive_storage_api(
    settings: Settings,
    root: str,
    *,
    max_concurrent_dirs: int = 24,
) -> list[str]:
    """Recursively list all files from Artifactory Storage API under repo/root."""
    root = root.strip().strip("/")
    out: list[str] = []
    sem = asyncio.Semaphore(max_concurrent_dirs)

    async def walk(prefix: str) -> None:
        async with sem:
            children = await list_storage_children(settings, prefix)
        tasks: list[asyncio.Task[None]] = []
        for ch in children:
            name = _child_name(ch)
            if not name:
                continue
            full = _join_repo_path(prefix, name)
            if ch.get("folder"):
                tasks.append(asyncio.create_task(walk(full)))
            else:
                out.append(full)
        if tasks:
            await asyncio.gather(*tasks)

    await walk(root)
    return sorted(out)


def _kb_asset_search_roots(html_resolved_path: str, settings: Settings) -> list[str]:
    """
    Directories to search for a Synopsys-style asset bundle folder (name containing article id).
    Nested HTML (e.g. Knowledgebase/Documents/.../page.html) must walk up from the file, not only
    ARTIFACTORY_PATH_PREFIX, or Documents never resolve images.
    """
    roots: list[str] = []
    seen: set[str] = set()
    d = posixpath.dirname(html_resolved_path.strip("/"))
    for _ in range(24):
        if not d or d in (".", ""):
            break
        if d not in seen:
            roots.append(d)
            seen.add(d)
        parent = posixpath.dirname(d)
        if parent == d:
            break
        d = parent
    prefix = (settings.ARTIFACTORY_PATH_PREFIX or "").strip().strip("/")
    if prefix and prefix not in seen:
        roots.append(prefix)
    return roots


async def _find_kb_bundle_image_map(
    settings: Settings,
    search_root: str,
    article_id: str,
) -> dict[int, str]:
    """Under search_root, find a folder whose name matches article_id, then map image1..N paths."""
    children = await list_storage_children(settings, search_root)
    bundle_folder: Optional[str] = None
    for ch in children:
        if not ch.get("folder"):
            continue
        name = _child_name(ch)
        if name.endswith(f"_{article_id}") or name.endswith(article_id):
            bundle_folder = name
            break
    if not bundle_folder:
        for ch in children:
            if not ch.get("folder"):
                continue
            name = _child_name(ch)
            if article_id in name:
                bundle_folder = name
                break
    if not bundle_folder:
        return {}

    bundle_path = f"{search_root}/{bundle_folder}".replace("//", "/").strip("/")
    inner = await list_storage_children(settings, bundle_path)
    images_dir: Optional[str] = None
    for ch in inner:
        if not ch.get("folder"):
            continue
        name = _child_name(ch)
        if "image" in name.lower():
            images_dir = name
            break
    if not images_dir:
        return {}

    images_path = f"{bundle_path}/{images_dir}".replace("//", "/").strip("/")
    files = await list_storage_children(settings, images_path)
    file_names = [_child_name(c) for c in files if not c.get("folder")]

    out: dict[int, str] = {}
    for n in range(1, 20):
        want = f"image{n}"
        chosen: Optional[str] = None
        for fn in file_names:
            low = fn.lower()
            if want in low or f"_{n}_image" in low or f".{n}_image" in low:
                chosen = fn
                break
        if chosen:
            full = f"{images_path}/{chosen}".replace("//", "/").strip("/")
            out[n] = full
    return out


async def _resolve_kb_article_asset_paths(
    settings: Settings,
    html_resolved_path: str,
    article_id: str,
) -> dict[int, str]:
    """
    Map image index (1-based) -> repo-relative path to asset file.
    Handles Synopsys-style HTML (000006273/images/imageN.png) vs actual folder layout.
    """
    for root in _kb_asset_search_roots(html_resolved_path, settings):
        mapping = await _find_kb_bundle_image_map(settings, root, article_id)
        if mapping:
            return mapping
    return {}


async def rewrite_kb_article_assets(html: str, html_resolved_path: str, settings: Settings) -> str:
    """
    Fix KB HTML (Articles or Documents) where <img> points at {articleId}/images/imageN.png but
    assets live in a sibling bundle folder. Searches from the HTML directory up to the repo prefix
    so nested paths like Knowledgebase/Documents/... resolve the same as Articles.
    """
    if not _KB_IMG_TAG_RE.search(html):
        return html

    m_id = re.search(r'data-article-number="(\d+)"', html, re.I)
    article_id = m_id.group(1) if m_id else None
    if not article_id:
        m2 = _KB_IMG_TAG_RE.search(html)
        article_id = m2.group(2) if m2 else None
    if not article_id:
        return html

    mapping = await _resolve_kb_article_asset_paths(settings, html_resolved_path, article_id)
    if not mapping:
        return html

    def repl_img(m: re.Match[str]) -> str:
        pre, _aid, idx_s, _ext, post = m.group(1), m.group(2), m.group(3), m.group(4), m.group(5)
        idx = int(idx_s)
        repo_rel = mapping.get(idx)
        if not repo_rel:
            return m.group(0)
        # Absolute proxy URL so assets load even if <base> / iframe host differ (localhost vs 127.0.0.1).
        abs_src = proxy_public_url(settings, repo_rel)
        attrs = pre + post
        alt_m = re.search(r'alt="([^"]*)"', attrs, re.I)
        alt = alt_m.group(1) if alt_m else ""
        wm = re.search(r"width:\s*(\d+)px", attrs, re.I)
        hm = re.search(r"height:\s*(\d+)px", attrs, re.I)
        w = wm.group(1) if wm else "400"
        h = hm.group(1) if hm else "300"
        if repo_rel.lower().endswith(".pdf"):
            return (
                f'<embed type="application/pdf" src="{abs_src}" width="{w}" height="{h}" '
                f'title="{alt}" class="article-asset-pdf" style="border:0;display:block;"/>'
            )
        return f'<img {pre}src="{abs_src}"{post}/>'

    return _KB_IMG_TAG_RE.sub(repl_img, html)


async def fetch_artifact(
    settings: Settings,
    file_path: str,
    *,
    timeout_seconds: float = 120.0,
) -> Tuple[bytes, str, int]:
    url = artifact_file_url(settings, file_path)
    client = _get_or_create_shared_client(settings)
    r = await client.get(url, timeout=timeout_seconds)
    ct = r.headers.get("content-type")
    return r.content, ct or "", r.status_code
