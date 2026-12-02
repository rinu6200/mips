import pytest
from utils.email_formatter import (
    is_image_attachment,
    parse_dimensions_from_alt,
    extract_media_ids_from_adf,
    _resolve_px,
    _resolve_height_px,
    convert_adf_to_html,
)

def test_is_image_attachment():
    assert not is_image_attachment("not a dict")
    assert is_image_attachment({"mimeType": "image/png"})
    assert is_image_attachment({"content_type": "image/jpeg"})
    assert is_image_attachment({"filename": "photo.jpg"})
    assert is_image_attachment({"name": "picture.webp"})
    assert not is_image_attachment({"filename": "document.pdf"})
    assert not is_image_attachment({})

def test_parse_dimensions_from_alt():
    w, h, clean = parse_dimensions_from_alt("photo.jpg|width=150|height=80")
    assert w == "150"
    assert h == "80"
    assert clean == "photo.jpg"

    w2, h2, clean2 = parse_dimensions_from_alt(None)
    assert w2 is None and h2 is None and clean2 is None

    w3, h3, clean3 = parse_dimensions_from_alt("photo.jpg")
    assert w3 is None and h3 is None and clean3 == "photo.jpg"

def test_extract_media_ids_from_adf():
    adf_str = '{"type": "doc", "content": [{"type": "media", "attrs": {"id": "MEDIA-123"}}]}'
    ids = extract_media_ids_from_adf(adf_str)
    assert "media-123" in ids

    ids_empty = extract_media_ids_from_adf("invalid json")
    assert len(ids_empty) == 0

def test_resolve_px_and_height():
    assert _resolve_px(None) == ("", "")
    assert _resolve_px("50%") == ('width="300"', 'width:300px; ')
    assert _resolve_px("150px") == ('width="150"', 'width:150px; ')
    assert _resolve_px("200") == ('width="200"', 'width:200px; ')
    assert _resolve_px("invalid%") == ("", "")
    assert _resolve_px("bad_num") == ("", "")

    assert _resolve_height_px(None) == ("", "")
    assert _resolve_height_px("100px") == ('height="100"', 'height:100px; ')
    assert _resolve_height_px("80") == ('height="80"', 'height:80px; ')
    assert _resolve_height_px("bad") == ("", "")

def test_convert_adf_to_html():
    assert convert_adf_to_html(None) == ""
    assert convert_adf_to_html("Hello World\nLine2") == "Hello World<br />Line2"
    assert convert_adf_to_html(123) == ""

    adf_doc = {
        "type": "doc",
        "content": [
            {
                "type": "heading",
                "attrs": {"level": 1},
                "content": [{"type": "text", "text": "Title"}]
            },
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Bold", "marks": [{"type": "strong"}]},
                    {"type": "text", "text": "Italic", "marks": [{"type": "em"}]},
                    {"type": "text", "text": "Strike", "marks": [{"type": "strike"}]},
                    {"type": "text", "text": "Underline", "marks": [{"type": "underline"}]},
                    {"type": "text", "text": "Color", "marks": [{"type": "textColor", "attrs": {"color": "#ff0000"}}]},
                    {"type": "text", "text": "Code", "marks": [{"type": "code"}]},
                    {"type": "text", "text": "Link", "marks": [{"type": "link", "attrs": {"href": "https://mips.com"}}]},
                    {"type": "text", "text": "BadLink", "marks": [{"type": "link", "attrs": {"href": "javascript:alert(1)"}}]}
                ]
            },
            {"type": "hardBreak"},
            {"type": "rule"},
            {"type": "mention", "attrs": {"text": "@User"}},
            {
                "type": "bulletList",
                "content": [{"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Item 1"}]}]}]
            },
            {
                "type": "orderedList",
                "content": [{"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Item 1"}]}]}]
            },
            {
                "type": "blockquote",
                "content": [{"type": "text", "text": "Quote"}]
            },
            {
                "type": "codeBlock",
                "content": [{"type": "text", "text": "print('hello')"}]
            }
        ]
    }

    html_out = convert_adf_to_html(adf_doc)
    assert "<h1" in html_out
    assert "<strong>Bold</strong>" in html_out
    assert "<em>Italic</em>" in html_out
    assert "<strike>Strike</strike>" in html_out
    assert "<u>Underline</u>" in html_out
    assert 'style="color:#ff0000;"' in html_out
    assert "<code>Code</code>" in html_out
    assert 'href="https://mips.com"' in html_out
    assert 'href="#"' in html_out
    assert "<br />" in html_out
    assert "<hr" in html_out
    assert "@User" in html_out
    assert "<ul" in html_out
    assert "<ol" in html_out
    assert "<blockquote" in html_out
    assert "<pre" in html_out

def test_convert_adf_media_node():
    attachments = [
        {"id": "att1", "mediaId": "media-1", "filename": "img.png", "mimeType": "image/png"}
    ]

    media_adf = {
        "type": "mediaSingle",
        "attrs": {"layout": "center", "width": 80, "widthType": "percentage"},
        "content": [
            {
                "type": "media",
                "attrs": {"id": "media-1", "alt": "img.png|width=200|height=100"}
            }
        ]
    }

    # Inline images enabled
    html_img = convert_adf_to_html(media_adf, ticket_attachments=attachments, inline_images={})
    assert 'src="cid:inline_img_att1"' in html_img
    assert 'width="200"' in html_img

    # Inline images disabled
    html_fallback = convert_adf_to_html(media_adf, ticket_attachments=attachments, inline_images=None)
    assert "img.png" in html_fallback

    # Missing media ID
    missing_media_adf = {
        "type": "media",
        "attrs": {"id": "media-unknown"}
    }
    html_missing = convert_adf_to_html(missing_media_adf, ticket_attachments=attachments)
    assert "not found" in html_missing


def test_convert_adf_handles_invalid_marks_and_layout_variants():
    formatted = convert_adf_to_html({
        "type": "paragraph",
        "content": [
            {"type": "text", "text": "unsafe", "marks": [
                {"type": "textColor", "attrs": {"color": "red;url(bad)"}}
            ]},
            {"type": "text", "text": "unknown", "marks": [{"type": "unknown"}]},
        ],
    })
    assert "unsafe" in formatted
    assert "red;url(bad)" not in formatted
    assert "unknown" in formatted

    for layout, alignment in [
        ("wrap-left", "left"),
        ("align-start", "left"),
        ("right", "right"),
        ("align-end", "right"),
        ("other", "center"),
    ]:
        result = convert_adf_to_html({
            "type": "mediaSingle",
            "attrs": {"layout": layout},
            "content": [{"type": "text", "text": "body"}],
        })
        assert f"text-align:{alignment}" in result


def test_convert_adf_media_attachment_fallbacks_and_dimensions():
    attachments = [
        {"id": "doc", "mediaId": "doc-id", "filename": "file.pdf", "mimeType": "application/pdf"},
        {"id": "img", "mediaId": "img-id", "filename": "photo.png", "mimeType": "image/png"},
    ]
    non_image = convert_adf_to_html(
        {"type": "media", "attrs": {"id": "doc-id"}},
        ticket_attachments=attachments,
        inline_images={},
    )
    assert "file.pdf" in non_image

    resized = convert_adf_to_html(
        {
            "type": "mediaSingle",
            "attrs": {"width": 50, "widthType": "percentage", "layout": "wrap-right"},
            "content": [{"type": "media", "attrs": {"id": "img-id"}}],
        },
        ticket_attachments=attachments,
        inline_images={},
    )
    assert 'width="300"' in resized
    assert "height:auto" in resized

    intrinsic = convert_adf_to_html(
        {
            "type": "media",
            "attrs": {"id": "img-id", "width": "bad", "height": "bad"},
        },
        ticket_attachments=attachments,
        inline_images={},
    )
    assert "height:auto" in intrinsic
    assert "not found" in convert_adf_to_html(
        {"type": "media", "attrs": {"id": "unknown"}},
        ticket_attachments=attachments,
    )


def test_convert_adf_heading_and_string_json_variants():
    heading = convert_adf_to_html({
        "type": "heading",
        "attrs": {"level": 5},
        "content": [{"type": "text", "text": "Title"}],
    })
    assert "<h5" in heading
    assert "font-size:16px" in heading

    assert "<p" in convert_adf_to_html(
        '{"type":"paragraph","content":[{"type":"text","text":"Hello"}]}'
    )
    assert convert_adf_to_html(
        '[{"type":"text","text":"one"},{"type":"text","text":"two"}]'
    ) == "onetwo"
    assert "<div" in convert_adf_to_html({
        "type": "mediaGroup",
        "content": [{"type": "text", "text": "image"}],
    })
