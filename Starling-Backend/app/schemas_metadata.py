"""
Response models for GET /api/documents and GET /api/articles (same handler).

These mirror what `list_document_metadata` returns so OpenAPI/Swagger documents
the contract for frontend consumers.
"""

from typing import Optional

from pydantic import BaseModel, Field


class DocumentMetadataItem(BaseModel):
    """One HTML document row with extracted metadata from the page (and optional wrapper fallback)."""

    path: str = Field(
        ...,
        description="Artifactory repo path to the HTML file used for open/view and as the primary key for this row.",
        examples=["Knowledgebase/Articles/.../Guide/topic.1.01.html"],
    )
    view_id: Optional[str] = Field(
        None,
        description="Stable short id for this HTML path. Use with `/api/view-id/{view_id}`.",
    )
    document_number: Optional[str] = Field(
        None,
        description="From `data-article-number` on `<body>` when present.",
    )
    title: Optional[str] = Field(
        None,
        description="From `<title>` when present; may be filled from wrapper HTML if chapter lacks it.",
    )
    product: Optional[str] = Field(
        None,
        description=(
            "From `data-product-l1`, `data-product`, or `data-product-l2` on `<body>` when "
            "present, otherwise the Product path segment for Documents paths "
            "(`Knowledgebase/Documents/<Product>/<Version>/...`)."
        ),
    )
    release: Optional[str] = Field(
        None,
        description=(
            "Version path segment for Documents paths "
            "(`Knowledgebase/Documents/<Product>/<Version>/...`). Always `null` for Articles."
        ),
    )
    document_type: Optional[str] = Field(
        None,
        description=(
            "`\"PDF\"` or `\"HTML\"`. Uses `data-article-type` on `<body>` when a page sets "
            "it, otherwise defaults to `\"HTML\"` for any non-PDF document."
        ),
    )
    metadata_source: Optional[str] = Field(
        None,
        description=(
            "When the server could not fetch live HTML from Artifactory: `manifest-fallback` "
            "if rows were synthesized from catalog paths only."
        ),
    )
    artifactory_live: Optional[bool] = Field(
        None,
        description="False when `metadata_source` is manifest fallback; omitted on normal rows.",
    )


class DocumentMetadataResponse(BaseModel):
    """Query: `prefix`, `page`, `page_size`, `require_assets`, `prefer_content_pages`, `search`."""

    prefix: str = Field(
        ...,
        description="Repo path prefix scoped to this response (no leading slash).",
        examples=["Knowledgebase/Articles"],
    )
    count: int = Field(..., description="Total number of items matching the scope, across all pages.")
    page: int = Field(1, description="1-based page number returned in `items`.")
    page_size: int = Field(500, description="Requested page size.")
    total_pages: int = Field(1, description="Total number of pages for this scope/page_size.")
    source: Optional[str] = Field(
        None,
        description="Catalog source label (e.g. Artifactory storage API vs manifest), scoped to this prefix.",
    )
    require_assets: bool = Field(
        ...,
        description="Echo: if true, only HTML paths that have bundle assets (css/js/images) in the catalog.",
    )
    prefer_content_pages: bool = Field(
        ...,
        description=(
            "Echo: if true, each bundle maps to one representative *content* HTML page first "
            "(instead of every chapter file)."
        ),
    )
    items: list[DocumentMetadataItem] = Field(default_factory=list)


class DocumentDetailsResponse(BaseModel):
    """
    Response for GET /api/documents/{view_id} -- single document's title/product/release/
    type for the document view page, mirroring ArticlePathInfoItem for Articles.
    """

    view_id: str = Field(..., description="Input view id.")
    path: str = Field(..., description="Resolved repo path for this document.")
    title: Optional[str] = Field(None, description="Document title.")
    product: Optional[str] = Field(
        None,
        description="From body metadata when present, else the Product path segment.",
    )
    release: Optional[str] = Field(None, description="Version path segment.")
    document_type: Optional[str] = Field(None, description='`"PDF"` or `"HTML"`.')


class ArticlePathInfoItem(BaseModel):
    """Normalized article row with path-derived product/type and article number first."""

    article_number: Optional[str] = Field(
        None,
        description="Article number (e.g. 000678). Uses extracted metadata first, then path fallback.",
    )
    product: Optional[str] = Field(
        None,
        description="Path segment under Knowledgebase/Articles, e.g. ASIPDESIGNERASIPPROGRAMMER.",
    )
    article_type: Optional[str] = Field(
        None,
        description="Second path segment under Knowledgebase/Articles, e.g. ApplicationNotes.",
    )
    path: str = Field(..., description="Main article HTML path used for view/download.")
    view_id: Optional[str] = Field(
        None,
        description="This article's article number, used as its id. Use with `/api/view-id/{view_id}`.",
    )
    title: Optional[str] = Field(None, description="HTML title when available.")
    published_date: Optional[str] = Field(
        None,
        description=(
            "Best-effort publish timestamp from Artifactory Storage metadata when "
            "`include_published_date=true` on the index query; otherwise omitted/null. "
            "(Prefers `lastModified`, then `created`, then `lastUpdated`.)"
        ),
    )
    attachments: list[str] = Field(
        default_factory=list,
        description="Repo paths of related files under this article's attachments/ subfolder.",
    )


class ArticlePathInfoResponse(BaseModel):
    """Response for GET /api/articles/index."""

    prefix: str = Field(..., description="Scoped prefix used for query.")
    count: int = Field(..., description="Total number of articles matching the scope, across all pages.")
    page: int = Field(1, description="1-based page number returned in `items`.")
    page_size: int = Field(50, description="Requested page size.")
    total_pages: int = Field(1, description="Total number of pages for this scope/page_size.")
    source: Optional[str] = Field(None, description="Catalog source label.")
    items: list[ArticlePathInfoItem] = Field(default_factory=list)


class InternalLinkItem(BaseModel):
    """One internal navigation link extracted from rendered article HTML."""

    text: str = Field(..., description="Visible anchor text (HTML tags stripped and whitespace-normalized).")
    href: Optional[str] = Field(
        None,
        description="Raw href value found in rendered HTML (may be id-only).",
    )
    source_anchor: Optional[str] = Field(
        None,
        description="Fragment/id target in the current page when present (e.g. ww12345).",
    )
    target_view_id: Optional[str] = Field(
        None,
        description="Resolved short id for the target article/document when available.",
    )
    target_path: Optional[str] = Field(
        None,
        description="Resolved repo HTML path for the target when available.",
    )
    target_article_number: Optional[str] = Field(
        None,
        description="Target article number when target metadata is available.",
    )
    target_article_type: Optional[str] = Field(
        None,
        description="Target article type when target metadata is available.",
    )
    target_title: Optional[str] = Field(
        None,
        description="Target article title when target metadata is available.",
    )


class InternalLinksResponse(BaseModel):
    """Response for GET /api/view-id/{view_id}/links."""

    view_id: str = Field(..., description="Input view id for which links were extracted.")
    path: str = Field(..., description="Resolved repo path for the source HTML.")
    article_number: Optional[str] = Field(
        None,
        description="Source article number (from HTML metadata when present, with path fallback).",
    )
    article_type: Optional[str] = Field(
        None,
        description="Source article type (from HTML metadata when present, with path fallback).",
    )
    title: Optional[str] = Field(
        None,
        description="Source article title.",
    )
    count: int = Field(..., description="Number of extracted internal links.")
    links: list[InternalLinkItem] = Field(default_factory=list)
