"""
Unit tests for app/schemas_metadata.py

Coverage targets (Pydantic model construction and field contracts):
  - DocumentMetadataItem    -> required fields, optional fields, defaults
  - DocumentMetadataResponse -> required fields, items default factory
  - ArticlePathInfoItem     -> required/optional fields
  - ArticlePathInfoResponse -> required/optional fields, items default
  - InternalLinkItem        -> required/optional fields
  - InternalLinksResponse   -> required fields, links default

Pattern: AAA (Arrange - Act - Assert)
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.schemas_metadata import (
    ArticlePathInfoItem,
    ArticlePathInfoResponse,
    DocumentMetadataItem,
    DocumentMetadataResponse,
    InternalLinkItem,
    InternalLinksResponse,
)


# ===========================================================================
# 1. DocumentMetadataItem
# ===========================================================================

class TestDocumentMetadataItem:
    # --- Positive / Happy path ---

    def test_creates_with_required_path_only(self):
        # Arrange + Act
        item = DocumentMetadataItem(path="KB/articles/topic.html")
        # Assert
        assert item.path == "KB/articles/topic.html"
        assert item.view_id is None
        assert item.document_number is None
        assert item.title is None
        assert item.product is None
        assert item.document_type is None
        assert item.metadata_source is None
        assert item.artifactory_live is None

    def test_creates_with_all_fields(self):
        item = DocumentMetadataItem(
            path="KB/articles/guide.html",
            view_id="abc123",
            document_number="000678",
            title="My Guide",
            product="ProductA",
            document_type="UserGuide",
            metadata_source="manifest-fallback",
            artifactory_live=False,
        )
        assert item.view_id == "abc123"
        assert item.document_number == "000678"
        assert item.title == "My Guide"
        assert item.product == "ProductA"
        assert item.document_type == "UserGuide"
        assert item.metadata_source == "manifest-fallback"
        assert item.artifactory_live is False

    # --- Negative / Missing required field ---

    def test_raises_when_path_missing(self):
        with pytest.raises(ValidationError) as exc:
            DocumentMetadataItem()
        assert "path" in str(exc.value)

    # --- Edge cases ---

    def test_empty_string_path_is_accepted(self):
        # Pydantic does not reject empty strings by default
        item = DocumentMetadataItem(path="")
        assert item.path == ""

    def test_extra_fields_are_rejected_or_ignored(self):
        # DocumentMetadataItem inherits from BaseModel without explicit extra="allow"
        # extra fields should cause a ValidationError or be silently ignored
        try:
            item = DocumentMetadataItem(path="foo.html", unknown_field="x")
            # If ignored: path must still be correct
            assert item.path == "foo.html"
        except ValidationError:
            pass  # also acceptable


# ===========================================================================
# 2. DocumentMetadataResponse
# ===========================================================================

class TestDocumentMetadataResponse:
    def test_creates_with_required_fields(self):
        resp = DocumentMetadataResponse(
            prefix="KB/articles",
            count=0,
            require_assets=False,
            prefer_content_pages=False,
        )
        assert resp.prefix == "KB/articles"
        assert resp.count == 0
        assert resp.items == []
        assert resp.source is None

    def test_items_default_is_empty_list(self):
        resp = DocumentMetadataResponse(
            prefix="KB",
            count=0,
            require_assets=True,
            prefer_content_pages=True,
        )
        assert isinstance(resp.items, list)
        assert len(resp.items) == 0

    def test_items_accepts_document_metadata_item_objects(self):
        item = DocumentMetadataItem(path="KB/guide.html", title="Guide")
        resp = DocumentMetadataResponse(
            prefix="KB",
            count=1,
            require_assets=False,
            prefer_content_pages=False,
            items=[item],
        )
        assert len(resp.items) == 1
        assert resp.items[0].title == "Guide"

    @pytest.mark.parametrize("missing_field", [
        {"prefix": "KB", "count": 1, "prefer_content_pages": False},  # missing require_assets
        {"prefix": "KB", "require_assets": False, "prefer_content_pages": False},  # missing count
        {"count": 1, "require_assets": False, "prefer_content_pages": False},  # missing prefix
    ])
    def test_raises_on_missing_required_fields(self, missing_field):
        with pytest.raises(ValidationError):
            DocumentMetadataResponse(**missing_field)

    def test_source_can_be_set(self):
        resp = DocumentMetadataResponse(
            prefix="KB",
            count=0,
            require_assets=False,
            prefer_content_pages=False,
            source="artifactory:storage-api",
        )
        assert resp.source == "artifactory:storage-api"


# ===========================================================================
# 3. ArticlePathInfoItem
# ===========================================================================

class TestArticlePathInfoItem:
    def test_creates_with_required_path_only(self):
        item = ArticlePathInfoItem(path="KB/articles/topic.html")
        assert item.path == "KB/articles/topic.html"
        assert item.article_number is None
        assert item.product is None
        assert item.article_type is None
        assert item.view_id is None
        assert item.title is None
        assert item.published_date is None

    def test_creates_with_all_fields(self):
        item = ArticlePathInfoItem(
            article_number="000678",
            product="ProductA",
            article_type="ApplicationNotes",
            path="KB/articles/ProductA/ApplicationNotes/topic.html",
            view_id="xyz999",
            title="App Note Title",
            published_date="2024-01-15T10:00:00.000Z",
        )
        assert item.article_number == "000678"
        assert item.product == "ProductA"
        assert item.article_type == "ApplicationNotes"
        assert item.published_date == "2024-01-15T10:00:00.000Z"

    def test_raises_when_path_is_missing(self):
        with pytest.raises(ValidationError):
            ArticlePathInfoItem()


# ===========================================================================
# 4. ArticlePathInfoResponse
# ===========================================================================

class TestArticlePathInfoResponse:
    def test_creates_with_required_fields(self):
        resp = ArticlePathInfoResponse(prefix="KB/articles", count=0)
        assert resp.prefix == "KB/articles"
        assert resp.count == 0
        assert resp.source is None
        assert resp.items == []

    def test_items_accepts_article_path_info_items(self):
        item = ArticlePathInfoItem(path="KB/articles/a.html", article_number="001")
        resp = ArticlePathInfoResponse(prefix="KB", count=1, items=[item])
        assert len(resp.items) == 1
        assert resp.items[0].article_number == "001"

    def test_raises_on_missing_prefix(self):
        with pytest.raises(ValidationError):
            ArticlePathInfoResponse(count=0)

    def test_raises_on_missing_count(self):
        with pytest.raises(ValidationError):
            ArticlePathInfoResponse(prefix="KB")


# ===========================================================================
# 5. InternalLinkItem
# ===========================================================================

class TestInternalLinkItem:
    def test_creates_with_required_text_only(self):
        item = InternalLinkItem(text="Click here")
        assert item.text == "Click here"
        assert item.href is None
        assert item.source_anchor is None
        assert item.target_view_id is None
        assert item.target_path is None
        assert item.target_article_number is None
        assert item.target_article_type is None
        assert item.target_title is None

    def test_creates_with_all_fields(self):
        item = InternalLinkItem(
            text="See Also",
            href="#section2",
            source_anchor="ww12345",
            target_view_id="abc",
            target_path="KB/articles/other.html",
            target_article_number="000099",
            target_article_type="UserGuide",
            target_title="Other Guide",
        )
        assert item.target_path == "KB/articles/other.html"
        assert item.target_title == "Other Guide"

    def test_raises_when_text_is_missing(self):
        with pytest.raises(ValidationError):
            InternalLinkItem()


# ===========================================================================
# 6. InternalLinksResponse
# ===========================================================================

class TestInternalLinksResponse:
    def test_creates_with_required_fields(self):
        resp = InternalLinksResponse(view_id="v1", path="KB/a.html", count=0)
        assert resp.view_id == "v1"
        assert resp.path == "KB/a.html"
        assert resp.count == 0
        assert resp.links == []
        assert resp.article_number is None
        assert resp.article_type is None
        assert resp.title is None

    def test_links_accepts_internal_link_items(self):
        link = InternalLinkItem(text="Next", href="#next")
        resp = InternalLinksResponse(view_id="v1", path="KB/a.html", count=1, links=[link])
        assert len(resp.links) == 1
        assert resp.links[0].text == "Next"

    @pytest.mark.parametrize("missing", [
        {"path": "KB/a.html", "count": 0},         # missing view_id
        {"view_id": "v1", "count": 0},              # missing path
        {"view_id": "v1", "path": "KB/a.html"},     # missing count
    ])
    def test_raises_on_missing_required_fields(self, missing):
        with pytest.raises(ValidationError):
            InternalLinksResponse(**missing)

    def test_full_roundtrip_json_serialization(self):
        # Arrange
        resp = InternalLinksResponse(
            view_id="v42",
            path="KB/articles/topic.html",
            article_number="000042",
            article_type="Guide",
            title="Topic Title",
            count=1,
            links=[InternalLinkItem(text="Related", href="other.html")],
        )
        # Act
        data = resp.model_dump()
        reconstructed = InternalLinksResponse(**data)
        # Assert
        assert reconstructed.view_id == "v42"
        assert reconstructed.links[0].text == "Related"
