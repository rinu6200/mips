from __future__ import annotations

import asyncio
import json
import time
from typing import Any, Optional

from fastapi import APIRouter, Cookie, Depends, HTTPException, Query

from app.artifactory import fetch_artifact, list_storage_children
from app.config import Settings, get_settings
from app.schemas_metadata import ArticlePathInfoItem, ArticlePathInfoResponse
from utils.session import validate_user_session
from routes.knowledgebase import _log
from utils.session import require_session

router = APIRouter()

# Article types excluded from the Knowledge Base listing per product request.
_EXCLUDED_ARTICLE_TYPES = {"application notes"}

_METADATA_FILENAME = "total_articles.json"

# Separate from any per-request response cache: holds the full, filtered,
# sorted article metadata list (pre-pagination, no attachments) so repeated
# page requests don't re-fetch every product folder's total_articles.json.
_AGGREGATED_METADATA_CACHE_TTL_SECONDS = 300
_aggregated_metadata_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}


async def _load_product_metadata_file(settings: Settings, json_path: str) -> list[dict[str, Any]]:
    """Fetch and parse one product folder's total_articles.json. Returns [] on any failure."""
    try:
        content, _content_type, status_code = await fetch_artifact(settings, json_path)
        if status_code != 200:
            _log.warning("Failed to fetch %s: HTTP %s", json_path, status_code)
            return []
        data = json.loads(content.decode("utf-8"))
        return data if isinstance(data, list) else []
    except Exception as exc:
        _log.warning("Failed to parse %s: %s", json_path, exc, exc_info=True)
        return []


async def _discover_product_folders(settings: Settings, scope: str) -> list[str]:
    """Shallow listing of immediate subfolders under scope (one Artifactory call, not recursive)."""
    children = await list_storage_children(settings, scope)
    return [
        f"{scope}/{(child.get('uri') or '').lstrip('/')}"
        for child in children
        if child.get("folder") and (child.get("uri") or "").lstrip("/")
    ]


async def _build_aggregated_articles(settings: Settings, scope: str) -> list[dict[str, Any]]:
    """
    Builds the full, filtered, sorted article metadata list for a scope (no attachments yet).
    Cached, since this only changes when the migrated data itself changes.
    """
    now = time.time()
    hit = _aggregated_metadata_cache.get(scope)
    if hit and hit[0] > now:
        return hit[1]

    product_folders = await _discover_product_folders(settings, scope)
    metadata_paths = [f"{folder}/{_METADATA_FILENAME}" for folder in product_folders]

    # Fetch every product folder's metadata concurrently instead of one at a time.
    all_records = await asyncio.gather(
        *(_load_product_metadata_file(settings, path) for path in metadata_paths)
    )

    articles: list[dict[str, Any]] = []
    for product_folder, records in zip(product_folders, all_records):
        for record in records:
            if not isinstance(record, dict):
                continue

            article_type = (record.get("Article_Type__c") or "").strip()
            if article_type.lower() in _EXCLUDED_ARTICLE_TYPES:
                continue

            article_number = (record.get("ArticleNumber") or "").strip()
            if not article_number:
                continue

            articles.append(
                {
                    "article_number": article_number,
                    "product": (record.get("Product_L1_Name__c") or "").strip() or None,
                    "article_type": article_type or None,
                    "title": (record.get("Title") or "").strip() or None,
                    "published_date": record.get("LastPublishedDate") or None,
                    "product_folder": product_folder,
                }
            )

    # Stable, predictable order for pagination: newest first, undated articles last.
    articles.sort(key=lambda a: a["published_date"] or "", reverse=True)

    _aggregated_metadata_cache[scope] = (now + _AGGREGATED_METADATA_CACHE_TTL_SECONDS, articles)
    return articles


async def _fetch_attachments_for_article(settings: Settings, product_folder: str, article_number: str) -> list[str]:
    folder = f"{product_folder}/{article_number}/attachments"
    children = await list_storage_children(settings, folder)
    return [
        f"{folder}/{(child.get('uri') or '').lstrip('/')}"
        for child in children
        if not child.get("folder") and (child.get("uri") or "").lstrip("/")
    ]


_DEFAULT_ARTICLES_SCOPE = "Knowledgebase/Articles"


async def resolve_article_view_id(settings: Settings, article_number: str) -> str | None:
    """
    An article's view id is its article number: look it up directly against the cached
    total_articles.json listing (one call per product folder when cold) instead of
    /api/view-id's full recursive catalog scan.
    """
    articles = await _build_aggregated_articles(settings, _DEFAULT_ARTICLES_SCOPE)
    return next(
        (
            f"{a['product_folder']}/{a['article_number']}.html"
            for a in articles
            if a["article_number"] == article_number
        ),
        None,
    )


def _article_matches_search(article: dict[str, Any], needle: str) -> bool:
    haystacks = (article.get("title"), article.get("product"), article.get("article_number"))
    return any(needle in (h or "").lower() for h in haystacks)


def _to_response_item(article: dict[str, Any], attachments: list[str]) -> dict[str, Any]:
    html_path = f"{article['product_folder']}/{article['article_number']}.html"
    return {
        "article_number": article["article_number"],
        "product": article["product"],
        "article_type": article["article_type"],
        "path": html_path,
        "view_id": article["article_number"],
        "title": article["title"],
        "published_date": article["published_date"],
        "attachments": attachments,
    }


@router.get("/api/articles/index", response_model=ArticlePathInfoResponse)
async def list_articles_index(
    prefix: str = Query(
        "Knowledgebase/Articles",
        description="Repo path prefix (no leading slash).",
    ),
    search: str = Query(
        "",
        description="Case-insensitive match against title, product, or article number.",
    ),
    page: int = Query(1, ge=1, description="1-based page number."),
    page_size: int = Query(50, ge=1, le=200, description="Articles per page."),
    _: dict = Depends(require_session),
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, Any]:
    """
    Builds the article listing from each product folder's total_articles.json
    (real metadata from the SharePoint migration) instead of inferring fields
    from file paths/HTML content. Paginated; attachments are only fetched for
    the current page, not the entire dataset, so cost doesn't scale with the
    total number of migrated articles.
    """
    validate_user_session(user_session)
    scope = prefix.strip("/")

    all_articles = await _build_aggregated_articles(settings, scope)

    needle = search.strip().lower()
    matched_articles = (
        [a for a in all_articles if _article_matches_search(a, needle)] if needle else all_articles
    )

    total_count = len(matched_articles)

    start = (page - 1) * page_size
    page_articles = matched_articles[start : start + page_size]

    attachments_per_article = await asyncio.gather(
        *(
            _fetch_attachments_for_article(settings, a["product_folder"], a["article_number"])
            for a in page_articles
        )
    )

    out_items = [
        _to_response_item(article, attachments)
        for article, attachments in zip(page_articles, attachments_per_article)
    ]

    return {
        "prefix": scope,
        "count": total_count,
        "page": page,
        "page_size": page_size,
        "total_pages": (total_count + page_size - 1) // page_size if page_size else 1,
        "source": "artifactory:targeted-fetch",
        "items": out_items,
    }


@router.get("/api/articles/{article_number}", response_model=ArticlePathInfoItem)
async def get_article_details(
    article_number: str,
    settings: Settings = Depends(get_settings),
    user_session: Optional[str] = Cookie(None),
) -> dict[str, Any]:
    """
    Single article's metadata (product, type, published date, attachments) for the article
    view page to show alongside the rendered HTML — without re-fetching/parsing that HTML.
    """
    validate_user_session(user_session)
    all_articles = await _build_aggregated_articles(settings, _DEFAULT_ARTICLES_SCOPE)
    article = next((a for a in all_articles if a["article_number"] == article_number), None)
    if article is None:
        raise HTTPException(status_code=404, detail="Unknown article number")

    attachments = await _fetch_attachments_for_article(
        settings, article["product_folder"], article["article_number"]
    )
    return _to_response_item(article, attachments)
