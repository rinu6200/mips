import json
import html
import re
from typing import Optional, Tuple

SAFE_COLOR_PATTERN = re.compile(r"^(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\)|[a-zA-Z]+)$")

def is_image_attachment(att: dict) -> bool:
    if not isinstance(att, dict):
        return False
    mime_type = att.get("mimeType") or att.get("mime_type") or att.get("contentType") or att.get("content_type")
    if mime_type and mime_type.lower().startswith("image/"):
        return True
    filename = att.get("filename") or att.get("name")
    if filename:
        import mimetypes
        guessed_type, _ = mimetypes.guess_type(filename)
        if guessed_type and guessed_type.lower().startswith("image/"):
            return True
        ext = filename.split(".")[-1].lower()
        if ext in ("jpg", "jpeg", "png", "gif", "webp", "bmp", "tiff", "svg"):
            return True
    return False

def parse_dimensions_from_alt(alt_str: Optional[str]) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """
    Parse pixel width and height encoded by the frontend comment editor into the alt attribute.
    Format: 'filename.jpg|width=150|height=80'
    The width/height values are always integer pixel values from the browser's img.getAttribute('width').

    Returns:
        (width_px_str, height_px_str, cleaned_filename)
    """
    if not alt_str or "|" not in alt_str:
        return None, None, alt_str

    parts = alt_str.split("|")
    cleaned_alt = parts[0]
    width = None
    height = None

    for part in parts[1:]:
        part = part.strip()
        if part.startswith("width="):
            width = part[len("width="):].strip()
        elif part.startswith("height="):
            height = part[len("height="):].strip()

    return width, height, cleaned_alt

def extract_media_ids_from_adf(adf_node) -> set:
    referenced_ids = set()
    def recurse(node):
        if isinstance(node, dict):
            if node.get("type") == "media" and "attrs" in node:
                m_id = node["attrs"].get("id")
                if m_id:
                    referenced_ids.add(str(m_id).lower())
            for val in node.values():
                recurse(val)
        elif isinstance(node, list):
            for item in node:
                recurse(item)

    if isinstance(adf_node, str):
        try:
            adf_node = json.loads(adf_node)
        except Exception:
            pass

    recurse(adf_node)
    return referenced_ids

# Standard desktop layout content container width (px) for responsive HTML emails
EMAIL_CONTENT_WIDTH_PX = 600

def _resolve_px(value: Optional[str]) -> Tuple[str, str]:
    """
    Convert a width/height value string into HTML attribute and CSS style strings.
    Handles plain integer pixels (e.g. "150"), "150px", and "50%" (converted to pixels
    based on a 600px email content width).

    Returns:
        (html_attr, css_style)  e.g. ('width="150"', 'width:150px; ')
    """
    if value is None:
        return "", ""

    value = str(value).strip()

    if value.endswith("%"):
        try:
            pct = float(value[:-1])
            px = int(EMAIL_CONTENT_WIDTH_PX * pct / 100)
            return f'width="{px}"', f"width:{px}px; "
        except ValueError:
            return "", ""

    if value.endswith("px"):
        raw = value[:-2].strip()
        return f'width="{raw}"', f"width:{value}; "

    # Plain number — treat as pixels
    try:
        px = int(float(value))
        return f'width="{px}"', f"width:{px}px; "
    except ValueError:
        return "", ""

def _resolve_height_px(value: Optional[str]) -> Tuple[str, str]:
    """
    Convert a height value string to HTML attribute and CSS style strings.
    Returns empty strings when value is None (i.e. height:auto is applied by caller).
    """
    if value is None:
        return "", ""

    value = str(value).strip()

    if value.endswith("px"):
        raw = value[:-2].strip()
        return f'height="{raw}"', f"height:{value}; "

    try:
        px = int(float(value))
        return f'height="{px}"', f"height:{px}px; "
    except ValueError:
        return "", ""

def convert_adf_to_html(adf_node, ticket_attachments=None, inline_images=None, parent_width=None) -> str:
    if not adf_node:
        return ""

    if isinstance(adf_node, list):
        return "".join(
            convert_adf_to_html(child, ticket_attachments, inline_images, parent_width)
            for child in adf_node
        )

    if isinstance(adf_node, str):
        try:
            adf_node = json.loads(adf_node)
            if isinstance(adf_node, list):
                return "".join(
                    convert_adf_to_html(child, ticket_attachments, inline_images, parent_width)
                    for child in adf_node
                )
        except Exception:
            return html.escape(adf_node).replace("\n", "<br />")

    if not isinstance(adf_node, dict):
        return ""

    node_type = adf_node.get("type")

    if node_type == "text":
        text = adf_node.get("text", "")
        escaped_text = html.escape(text)
        for mark in adf_node.get("marks", []):
            m_type = mark.get("type")
            if m_type == "strong":
                escaped_text = f"<strong>{escaped_text}</strong>"
            elif m_type == "em":
                escaped_text = f"<em>{escaped_text}</em>"
            elif m_type == "strike":
                escaped_text = f"<strike>{escaped_text}</strike>"
            elif m_type == "underline":
                escaped_text = f"<u>{escaped_text}</u>"
            elif m_type == "textColor":
                color = str((mark.get("attrs") or {}).get("color", "")).strip()
                if color and SAFE_COLOR_PATTERN.match(color):
                    escaped_text = f'<span style="color:{color};">{escaped_text}</span>'
            elif m_type == "code":
                escaped_text = f"<code>{escaped_text}</code>"
            elif m_type == "link":
                raw_href = str((mark.get("attrs") or {}).get("href", "#")).strip()
                if raw_href.lower().startswith(("javascript:", "data:", "vbscript:")):
                    href = "#"
                else:
                    href = html.escape(raw_href, quote=True)
                escaped_text = f'<a href="{href}" target="_blank" style="color:#ff6012; text-decoration:underline;">{escaped_text}</a>'
        return escaped_text

    if node_type == "hardBreak":
        return "<br />"

    if node_type == "rule":
        return '<hr style="border:none; border-top:1px solid #e5e7eb; margin:16px 0;" />'

    if node_type == "mention":
        text = (adf_node.get("attrs") or {}).get("text", "Mention")
        return f'<span style="color:#ff6012; font-weight:bold; background:#fff2eb; padding:2px 4px; border-radius:3px;">{html.escape(text)}</span>'

    if node_type == "media":
        attrs = adf_node.get("attrs") or {}
        media_id = attrs.get("id")

        if media_id and ticket_attachments:
            for att in ticket_attachments:
                att_media_id = att.get("mediaId")
                if att_media_id and str(att_media_id).lower() == str(media_id).lower():
                    if is_image_attachment(att):
                        if inline_images is not None:
                            att_id = att.get("id")
                            filename = att.get("filename") or "image.png"
                            cid = f"inline_img_{att_id}"

                            # Extract pixel dimensions from alt (frontend-encoded) or fall back to
                            # parent_width (from mediaSingle) or raw intrinsic attrs.
                            alt_width, alt_height, cleaned_alt = parse_dimensions_from_alt(
                                attrs.get("alt") or ""
                            )

                            if alt_width is not None:
                                # Alt-encoded: always pixel values from the editor
                                w_attr, w_style = _resolve_px(f"{alt_width}px")
                                h_attr, h_style = _resolve_height_px(f"{alt_height}px" if alt_height else None)
                            elif parent_width is not None:
                                # mediaSingle percentage/pixel width — height scales automatically
                                w_attr, w_style = _resolve_px(parent_width)
                                h_attr, h_style = "", ""
                            else:
                                # No resize info — use intrinsic dimensions if available
                                w_attr, w_style = _resolve_px(attrs.get("width"))
                                h_attr, h_style = _resolve_height_px(attrs.get("height"))

                            img_alt = html.escape(cleaned_alt or filename, quote=True)
                            height_css = h_style if h_style else "height:auto; "
                            attrs_str = " ".join(filter(None, [w_attr, h_attr]))
                            if attrs_str:
                                attrs_str += " "

                            return (
                                f'<img src="cid:{cid}" alt="{img_alt}" {attrs_str}'
                                f'style="{w_style}{height_css}max-width:100%; display:block; '
                                f'margin:12px 0; border-radius:4px; border:1px solid #e5e7eb;" />'
                            )

                        else:
                            filename = att.get("filename") or "image.png"
                            return f'<div style="margin: 8px 0; color: #374151;">{html.escape(filename)}</div>'
                    else:
                        filename = att.get("filename") or "attachment"
                        return f'<div style="margin: 8px 0; color: #374151;">{html.escape(filename)}</div>'

            return f'<!-- Media ID {media_id} not found in ticket attachments -->'
        return ""

    if node_type == "mediaSingle":
        attrs = adf_node.get("attrs") or {}
        width_val = attrs.get("width")
        width_type = attrs.get("widthType", "percentage")

        # Build a formatted width string to pass down to the media child
        parent_width_str = None
        if width_val is not None:
            parent_width_str = f"{width_val}px" if str(width_type).lower() == "pixel" else f"{width_val}%"

        inner_html = "".join(
            convert_adf_to_html(child, ticket_attachments, inline_images, parent_width=parent_width_str)
            for child in adf_node.get("content", [])
        )

        layout = attrs.get("layout", "center")
        if layout in ("wrap-left", "align-start", "left"):
            align = "left"
        elif layout in ("wrap-right", "align-end", "right"):
            align = "right"
        else:
            align = "center"

        return f'<div style="text-align:{align}; margin:12px 0;">{inner_html}</div>'

    inner_html = "".join(
        convert_adf_to_html(child, ticket_attachments, inline_images)
        for child in adf_node.get("content", [])
    )

    if node_type == "paragraph":
        return f'<p style="margin:0 0 12px; line-height:22px; color:#374151;">{inner_html}</p>'
    elif node_type == "heading":
        attrs = adf_node.get("attrs") or {}
        level = attrs.get("level", 3)
        margin = "20px 0 10px" if level <= 3 else "15px 0 8px"
        font_size = {1: "28px", 2: "24px", 3: "20px", 4: "18px", 5: "16px", 6: "14px"}.get(level, "18px")
        return f'<h{level} style="margin:{margin}; font-weight:600; color:#111827; font-size:{font_size};">{inner_html}</h{level}>'
    elif node_type == "bulletList":
        return f'<ul style="margin:0 0 12px; padding-left:20px; color:#374151;">{inner_html}</ul>'
    elif node_type == "orderedList":
        return f'<ol style="margin:0 0 12px; padding-left:20px; color:#374151;">{inner_html}</ol>'
    elif node_type == "listItem":
        return f'<li style="margin-bottom:6px; line-height:22px;">{inner_html}</li>'
    elif node_type == "blockquote":
        return f'<blockquote style="margin:0 0 12px; padding-left:16px; border-left:4px solid #ff6012; color:#4b5563; font-style:italic;">{inner_html}</blockquote>'
    elif node_type == "codeBlock":
        return f'<pre style="margin:0 0 12px; background:#f4f6f8; padding:12px; border-radius:6px; overflow-x:auto; border:1px solid #e5e7eb;"><code style="font-family:Courier,monospace; font-size:14px; color:#1f2937;">{inner_html}</code></pre>'
    elif node_type == "mediaGroup":
        return f'<div style="margin:12px 0;">{inner_html}</div>'

    return inner_html
