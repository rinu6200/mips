import { Ticket, TicketUser, JiraActivityItem, JiraConfig } from "@/types/ticket";
import { TicketData, TicketMessage, ActivityItem } from "@/components/tickets/types";
import { getS3Key } from './fileUtils';
import { parseEmailListFromJira } from './emailValidator';
import { classifyAttachment } from './attachmentValidation';
import { escapeHtmlTagsAndQuotes, escapeUrlAttribute, sanitizeCssColor, sanitizeHref, sanitizeRichHtml } from './htmlSanitizer';

/**
 * Robustly strips file size metadata (e.g. " (10.00 MB)" or " (500 KB)") from strings.
 * This is a fail-safe against Jira or historical data injecting human-readable sizes into names/alt text.
 */
function stripSize(text: string): string {
  if (!text) return text;
  // Match patterns like " (10.23 MB)", " (5 KB)", " (1.2 GB)" at the end of the string
  return text.replace(/\s*\(\d+(\.\d+)?\s*[KMG]?B\)$/i, '');
}

/**
 * Normalizes filenames for HEIC/HEIF format conversions (e.g. .heic -> .jpg)
 * while strictly preserving original file names and numerical distinctions.
 */
function normalizeBaseName(name: string): string {
  if (!name) return '';
  return name
    .toLowerCase()
    .replace(/\.heic$/i, '.jpg')
    .replace(/\.heif$/i, '.jpg')
    .trim();
}

export interface ADFNode {
  type: string;
  text?: string;
  content?: ADFNode[];
  attrs?: Record<string, any>;
  marks?: { type: string; attrs?: Record<string, any> }[];
}

export function adfToText(node: any): string {
  if (!node) return "";
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || "";
  if (node.type === 'inlineCard') {
    const url = node.attrs?.url || "";
    // Extract ticket key from Jira URL (alphanumeric and dashes only)
    const match = url.match(/\/browse\/([A-Za-z0-9\-]+)/);
    return match ? match[1] : url;
  }
  if (node.content && Array.isArray(node.content)) {
    return node.content.map(adfToText).join("");
  }
  return "";
}

/**
 * Build a Jira attachment proxy URL with filename and optional ticketKey context
 * so the backend can enforce per-ticket authorization and attachment ownership.
 */
function buildJiraAttachmentUrl(
  attachmentId: string | number,
  filename?: string,
  ticketKey?: string
): string {
  const base = `/api/jira/attachments/${encodeURIComponent(String(attachmentId))}?filename=${encodeURIComponent(filename || 'attachment')}`;
  return ticketKey ? `${base}&ticketKey=${encodeURIComponent(ticketKey)}` : base;
}

function buildInlineWikitextImageHtml(attachment: any, name: string, ticketKey?: string): string {
  const proxyUrl = buildJiraAttachmentUrl(attachment.id, name, ticketKey);
  return `<img src="${escapeUrlAttribute(proxyUrl)}" alt="${escapeHtmlTagsAndQuotes(name)}" data-attachment-id="${escapeHtmlTagsAndQuotes(String(attachment.id ?? ''))}" style="max-width: 100%; max-height: 80vh; height: auto; object-fit: contain;" class="rounded-lg my-2 border border-neutral-200 shadow-sm block" />`;
}

function renderTextWithWikitextImages(rawText: string, attachments: any[], ticketKey?: string): string {
  if (!rawText) return "";
  if (!rawText.includes('!') || !attachments || attachments.length === 0) {
    return escapeHtmlTagsAndQuotes(rawText);
  }

  let parts: Array<{ raw: boolean; value: string }> = [{ raw: false, value: rawText }];
  attachments.forEach((a) => {
    const name = a.filename || a.name || a.fileName;
    if (!name) return;
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wikiRegex = new RegExp(`!(inline-)?${escapedName}(\\|[^!]*)?!`, 'g');
    const imgHtml = buildInlineWikitextImageHtml(a, name, ticketKey);

    const nextParts: Array<{ raw: boolean; value: string }> = [];
    for (const part of parts) {
      if (part.raw) {
        nextParts.push(part);
        continue;
      }
      let lastIndex = 0;
      let matched = false;
      for (const match of part.value.matchAll(wikiRegex)) {
        matched = true;
        const idx = match.index ?? 0;
        if (idx > lastIndex) {
          nextParts.push({ raw: false, value: part.value.slice(lastIndex, idx) });
        }
        nextParts.push({ raw: true, value: imgHtml });
        lastIndex = idx + match[0].length;
      }
      if (!matched) {
        nextParts.push(part);
      } else if (lastIndex < part.value.length) {
        nextParts.push({ raw: false, value: part.value.slice(lastIndex) });
      }
    }
    parts = nextParts;
  });

  return parts.map((p) => (p.raw ? p.value : escapeHtmlTagsAndQuotes(p.value))).join("");
}

/**
 * Basic ADF to HTML converter for display purposes.
 */
export function adfToHtml(node: ADFNode | any, attachments: any[] = [], ticketKey?: string): string {
  if (!node) return "";

  // If description is already a string (fallback)
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && (parsed.type === 'doc' || parsed.type === 'paragraph' || parsed.content)) {
          return adfToHtml(parsed, attachments, ticketKey);
        }
      } catch (e) {
        // Not valid JSON ADF, fallback to treating as regular string
      }
    }
    let html = node;
    let changed = false;

    if (typeof window !== 'undefined' && node.toLowerCase().includes('<img')) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(node, 'text/html');
      const imgs = doc.querySelectorAll('img');

      imgs.forEach(img => {
        const src = img.getAttribute('src') || '';
        const alt = img.getAttribute('alt') || '';
        const existingId = img.getAttribute('data-attachment-id');

        if (src.includes('/api/jira')) return;

        let jiraUrlId = existingId || '';
        if (!jiraUrlId) {
          const idMatch = src.match(/\/attachment\/content\/(\d+)/) || src.match(/\/attachment\/(\d+)/);
          if (idMatch) jiraUrlId = idMatch[1];
        }

        const match = (attachments || []).find(a => {
          const aId = String(a.id || '').toLowerCase();
          const aName = String(a.filename || a.name || '').toLowerCase();
          const s = src.toLowerCase();
          const al = alt.toLowerCase();

          const normAName = normalizeBaseName(aName);
          const normS = normalizeBaseName(s);
          const normAl = normalizeBaseName(al);

          return (jiraUrlId && aId === jiraUrlId) ||
            (s && (aId === s || aName === s || s.includes(aName) || aName.includes(s))) ||
            (al && (aName === al || aId === al || al.includes(aName))) ||
            (normAName && (normAName === normS || normAName === normAl));
        });

        if (match && match.id) {
          const proxyUrl = buildJiraAttachmentUrl(match.id, match.filename || match.name || 'attachment', ticketKey);
          img.setAttribute('src', proxyUrl);
          img.setAttribute('data-attachment-id', match.id);
          img.setAttribute('style', 'max-width: 100%; max-height: 80vh; height: auto; object-fit: contain;');
          img.setAttribute('class', 'rounded-lg my-2 border border-neutral-200 shadow-sm block cursor-pointer hover:opacity-90 transition-opacity');
          changed = true;
        }
      });
      html = doc.body.innerHTML;
    }

    // Fallback for Wikitext markup !image.png! or !image.png|thumbnail!
    if (attachments && attachments.length > 0 && html.includes('!')) {
      attachments.forEach(a => {
        const name = a.filename || a.name || a.fileName;
        if (!name) return;
        const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // Handle standard !name.png! and !name.png|thumb! and also !inline-name.png!
        const wikiRegex = new RegExp(`!(inline-)?${escapedName}(\\|[^!]*)?!`, 'g');
        if (wikiRegex.test(html)) {
          html = html.replace(wikiRegex, buildInlineWikitextImageHtml(a, name, ticketKey));
          changed = true;
        }
      });

      // Secondary pass for "inline-timestamp-index.png" style names if match failed
      if (!changed) {
        attachments.forEach(a => {
          const name = a.filename || a.name || a.fileName;
          if (!name || !name.includes('inline-')) return;
          // Try matching just the timestamp part if it's there
          const tsMatch = name.match(/inline-(\d+-\d+)/);
          if (tsMatch) {
            const ts = tsMatch[1];
            const tsRegex = new RegExp(`!inline-${ts}(\\.[^!|]+)?(\\|[^!]*)?!`, 'g');
            if (tsRegex.test(html)) {
              console.log(`[jiraAdapter] Resolved Wikitext via Timestamp for: ${name}`);
              html = html.replace(tsRegex, buildInlineWikitextImageHtml(a, name, ticketKey));
              changed = true;
            }
          }
        });
      }
    }

    return sanitizeRichHtml(html);
  }

  if (node.type === "text") {
    let text = node.text || "";
    const trimmed = text.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && (parsed.type === 'doc' || parsed.type === 'paragraph' || parsed.content)) {
          return adfToHtml(parsed, attachments, ticketKey);
        }
      } catch (e) {
        // Not valid JSON, fallback to treating as regular text
      }
    }

    // Sanitize the text immediately to strip sizes
    const sanitizedText = stripSize(text);

    // If the text node only contained size metadata, discard it
    if (text.length > 0 && sanitizedText.length === 0) {
      return "";
    }

    text = sanitizedText;

    if (node.marks) {
      // Check if this text node is actually a link to an attachment
      const linkMark = node.marks.find((m: any) => m.type === "link");
      if (linkMark) {
        const href = linkMark.attrs?.href || "";
        // Look for any attachment that matches this link (by content URL, numeric ID, or filename)
        const attachment = (attachments || []).find((a: any) =>
          href.includes(`/attachment/content/${a.id}`) ||
          href.includes(`/attachments/${a.id}`) ||
          (text.includes(a.filename) && href.includes(a.id))
        );

        if (attachment) {
          const proxyUrl = buildJiraAttachmentUrl(attachment.id, attachment.filename || 'download', ticketKey);
          // Return the professional Box Card
          return `<div class="my-2 bg-card border border-neutral-200 rounded-xl px-4 py-2 w-fit shadow-sm flex items-center gap-3 hover:bg-neutral-50 transition-colors">
            <svg xmlns="http://www.w3.org/2001/X_atlassian_token" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-neutral-400"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><line x1="10" y1="9" x2="8" y2="9"></line></svg>
            <span class="text-xs font-bold text-neutral-600 max-w-[200px] truncate">
                ${escapeHtmlTagsAndQuotes(String(attachment.filename || 'Download'))}
            </span>
            <a href="${escapeUrlAttribute(proxyUrl)}" target="_blank" rel="noopener noreferrer" class="p-1 text-neutral-400 hover:text-neutral-600 transition-colors" title="Download">
                <svg xmlns="http://www.w3.org/2001/X_atlassian_token" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
            </a>
          </div>`;
        }
      }
    }

    // Resolve Wikitext images !image.png! within text nodes and escape all non-image text
    text = renderTextWithWikitextImages(text, attachments, ticketKey);

    if (node.marks) {
      // Sort marks so that textColor is applied first (becoming the innermost tag)
      const sortedMarks = [...node.marks].sort((a: any, b: any) =>
        a.type === "textColor" ? -1 : b.type === "textColor" ? 1 : 0
      );

      // Standard link or text styling (without color overrides that block text color inheritance)
      sortedMarks.forEach((mark: any) => {
        if (!text) return;
        if (mark.type === "strong") text = `<strong class="font-semibold text-neutral-600 dark:text-neutral-500">${text}</strong>`;
        if (mark.type === "em") text = `<em class="italic">${text}</em>`;
        if (mark.type === "underline") text = `<u class="underline">${text}</u>`;
        if (mark.type === "strike") text = `<del class="line-through">${text}</del>`;
        if (mark.type === "code") text = `<code class="bg-muted rounded px-1 py-0.5 text-neutral-600 dark:text-neutral-500">${text}</code>`;
        if (mark.type === "link") {
          const safeHref = sanitizeHref(mark.attrs?.href);
          if (safeHref) {
            text = `<a href="${escapeUrlAttribute(safeHref)}" target="_blank" rel="noopener noreferrer" class="text-brand-primary hover:underline">${text}</a>`;
          }
        }
        if (mark.type === "textColor") {
          const safeColor = sanitizeCssColor(mark.attrs?.color);
          if (safeColor) {
            text = `<span style="color: ${escapeHtmlTagsAndQuotes(safeColor)}">${text}</span>`;
          }
        }
      });
    }
    return text;
  }

  const contentHtml = node.content ? node.content.map((child: any) => adfToHtml(child, attachments, ticketKey)).join("") : "";

  switch (node.type) {
    case "doc": return contentHtml;
    case "paragraph": return contentHtml.trim() ? `<p class="mb-2">${contentHtml}</p>` : "";
    case "heading": {
      const rawLevel = Number(node.attrs?.level);
      const level = Number.isInteger(rawLevel) && rawLevel >= 1 && rawLevel <= 6 ? rawLevel : 1;
      return contentHtml.trim() ? `<h${level} class="font-medium m-0 text-sm md:text-base mb-2 mt-6 text-neutral-900 dark:text-neutral-800">${contentHtml}</h${level}>` : "";
    }
    case "bulletList": return contentHtml.trim() ? `<ul class="list-disc pl-5 mb-2">${contentHtml}</ul>` : "";
    case "orderedList": return contentHtml.trim() ? `<ol class="list-decimal pl-5 mb-2">${contentHtml}</ol>` : "";
    case "listItem": return `<li>${contentHtml}</li>`;
    case "blockquote": return `<blockquote class="text-neutral-600 dark:text-neutral-400 border-l-4 border-gray-300 pl-4 italic my-2">${contentHtml}</blockquote>`;
    case "codeBlock": return `<pre class="bg-gray-800 dark:bg-gray-200 p-2 rounded my-2 overflow-x-auto"><code class="text-neutral-200 dark:text-neutral-800">${contentHtml}</code></pre>`;
    case "rule": return `<hr class="my-4 border-gray-200" />`;
    case "hardBreak": return `<br /><br />`;
    case "inlineCard": {
      const url = String(node.attrs?.url || "");
      const match = url.match(/\/browse\/([A-Za-z0-9\-]+)/);
      return escapeHtmlTagsAndQuotes(match ? match[1] : url);
    }
    case "mention": {
      const id = String(node.attrs?.id || "");
      const text = String(node.attrs?.text || "@user");
      const mentionName = text.startsWith("@") ? text.substring(1) : text;
      return `<span class="mention-pill" data-user-id="${escapeHtmlTagsAndQuotes(id)}" data-mention="${escapeHtmlTagsAndQuotes(mentionName)}" data-user-name="${escapeHtmlTagsAndQuotes(mentionName)}">${escapeHtmlTagsAndQuotes(text)}</span>`;
    }
    case "media": {
      const id = node.attrs?.id;
      let altRaw = node.attrs?.alt || '';
      let alt = altRaw;
      let embeddedWidth = null;
      let embeddedHeight = null;

      // Extract dimensions if they were embedded by backend (workaround for Jira stripping dimension properties)
      const metaMatch = altRaw.match(/^(.*?)\|width=(\d*)\|height=(\d*)$/);
      if (metaMatch) {
        alt = stripSize(metaMatch[1]);
        embeddedWidth = metaMatch[2] ? metaMatch[2] : null;
        embeddedHeight = metaMatch[3] ? metaMatch[3] : null;
      } else {
        alt = stripSize(altRaw);
      }

      // Search in the attachments list we got from the ticket fields
      let attachment = (attachments || []).find((a: any) => {
        const aId = String(a.id || '').trim().toLowerCase();
        const aMediaId = String(a.mediaId || a.media_id || '').trim().toLowerCase();
        const aFilename = String(a.filename || a.name || a.fileName || '').trim().toLowerCase();
        const nodeId = String(id || '').trim().toLowerCase();
        const nodeAlt = String(alt || '').trim().toLowerCase();

        const normAFilename = normalizeBaseName(aFilename);
        const normNodeId = normalizeBaseName(nodeId);
        const normNodeAlt = normalizeBaseName(nodeAlt);

        // Match by ID, Media ID, or filename equality
        if (nodeId && (aId === nodeId || aMediaId === nodeId || aFilename === nodeId)) return true;
        if (nodeAlt && (aFilename === nodeAlt || aId === nodeAlt)) return true;
        if (normAFilename && (normAFilename === normNodeId || normAFilename === normNodeAlt)) return true;

        // Broad substring matching (e.g. "123" matching "inline-123.png")
        if (nodeId && /^\d+$/.test(nodeId) && aFilename.includes(nodeId)) return true;
        if (aId && /^\d+$/.test(aId) && (nodeId.includes(aId) || nodeAlt.includes(aId))) return true;

        return false;
      });

      // Final fallback for partial matches
      if (!attachment && (alt || id)) {
        const searchTerm = String(alt || id).toLowerCase();
        const normSearchTerm = normalizeBaseName(searchTerm);

        attachment = (attachments || []).find((a: any) => {
          const f = String(a.filename || a.name || a.fileName || '').toLowerCase();
          const normF = normalizeBaseName(f);
          return f.includes(searchTerm) || searchTerm.includes(f) || (normF && normF === normSearchTerm);
        });
      }

      if (attachment && attachment.id) {
        const proxyUrl = buildJiraAttachmentUrl(attachment.id, attachment.filename || 'attachment', ticketKey);
        const filename = String(attachment.filename || '').toLowerCase();
        const mimeType = String(attachment.mimeType || '').toLowerCase();

        // Robust image check: MIME type OR image file extension
        const isImage = mimeType.startsWith('image/') ||
          /\.(png|jpe?g|gif|webp|svg|bmp|heic|heif)$/i.test(filename);

        if (isImage) {
          const rawWidth = embeddedWidth || node.attrs?.width;
          const rawHeight = embeddedHeight || node.attrs?.height;
          const numWidth = rawWidth !== undefined && rawWidth !== null && rawWidth !== '' ? Number(rawWidth) : NaN;
          const numHeight = rawHeight !== undefined && rawHeight !== null && rawHeight !== '' ? Number(rawHeight) : NaN;

          const style = Number.isFinite(numWidth) && numWidth > 0
            ? `width: ${numWidth}px; height: ${Number.isFinite(numHeight) && numHeight > 0 ? `${numHeight}px` : 'auto'}; max-width: 100%; max-height: 80vh; object-fit: contain;`
            : 'max-width: 100%; max-height: 80vh; height: auto; object-fit: contain;';

          // Inject data-media-id to preserve Jira's UUID for updates
          return `<img src="${escapeUrlAttribute(proxyUrl)}" alt="${escapeHtmlTagsAndQuotes(alt || 'image')}" data-attachment-id="${escapeHtmlTagsAndQuotes(String(attachment.id))}" data-media-id="${escapeHtmlTagsAndQuotes(String(node.attrs?.id || ''))}" style="${style}" class="rounded-lg my-2 border border-neutral-200 shadow-sm block cursor-pointer hover:opacity-90 transition-opacity" />`;
        } else {
          return `<div class="my-2 border-t-2" /><a href="${escapeUrlAttribute(proxyUrl)}" target="_blank" rel="noopener noreferrer" download="${escapeHtmlTagsAndQuotes(String(attachment.filename || ''))}" class="my-2 bg-card border border-neutral-200 rounded-xl px-4 py-2 w-fit shadow-sm flex items-center gap-3 hover:bg-neutral-50 transition-colors group block cursor-pointer no-underline">
                    <svg xmlns="http://www.w3.org/2001/X_atlassian_token" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-neutral-400 group-hover:text-blue-600 transition-colors"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><line x1="10" y1="9" x2="8" y2="9"></line></svg>
                    <span class="text-xs font-bold text-neutral-600 max-w-[200px] truncate group-hover:text-blue-700 transition-colors pointer-events-none">
                        ${escapeHtmlTagsAndQuotes(stripSize(String(attachment.filename || 'Download Document')))}
                    </span>
                    <div class="p-1 text-neutral-400 group-hover:text-blue-600 transition-colors pointer-events-none">
                        <svg xmlns="http://www.w3.org/2001/X_atlassian_token" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                    </div>
                </a>`;
        }
      }
      // Fallback: If we couldn't resolve the attachment, check if it's an 'UNKNOWN_MEDIA' placeholder from Jira.
      // We suppress these entirely per user request to avoid broken images or long text strings.
      const rawData = alt || id || '';
      if (rawData.includes('UNKNOWN_MEDIA_')) {
        return "";
      }

      // If it's just a generic unresolved file, return nothing to keep the UI clean
      return "";
    }
    case "mediaSingle": return contentHtml.trim() ? `<span class="my-4">${contentHtml}</span>` : "";
    default: return contentHtml;
  }
}

/**
 * Normalizes S3 download URLs to relative paths (e.g. /api/jira/attachments/s3/download?objectKey=...).
 * This prevents URLs saved with localhost:3000 during local development from leaking or failing
 * when tickets are opened on staging/production environments.
 */
export function normalizeS3DownloadUrl(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  if (rawUrl.includes('/api/jira/attachments/s3/download')) {
    try {
      const parsed = new URL(rawUrl, 'http://localhost');
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return rawUrl;
    }
  }
  if (rawUrl.includes('s3.amazonaws.com') || rawUrl.includes('s3.us-west-2.amazonaws.com')) {
    try {
      const parsed = new URL(rawUrl);
      const objectKey = parsed.pathname.substring(1);
      return `/api/jira/attachments/s3/download?objectKey=${encodeURIComponent(objectKey)}`;
    } catch {
      return rawUrl;
    }
  }
  return rawUrl;
}

/**
 * Prepares rendered description HTML (from adfToHtml) for the rich-text editor.
 * Attachment cards nest block elements inside links, which ProseMirror splits into several
 * empty links, so each card is collapsed into a plain filename link. Newlines in text become
 * <br> so they survive the editor's whitespace collapsing (code blocks keep theirs).
 */
export function toEditableDescriptionHtml(html: string): string {
  if (!html || typeof DOMParser === 'undefined') return html || '';
  const doc = new DOMParser().parseFromString(html, 'text/html');

  const cardFilename = (card: Element, fallback: string) =>
    (card.querySelector('span')?.textContent || fallback).trim() || 'Download';

  const createLink = (href: string, filename: string) => {
    const link = doc.createElement('a');
    link.setAttribute('href', href);
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener noreferrer');
    link.textContent = filename;
    return link;
  };

  // The self-closing divider before file cards parses as an open <div> that swallows its following siblings.
  doc.querySelectorAll('div.my-2.border-t-2').forEach(divider => {
    divider.replaceWith(...Array.from(divider.childNodes));
  });

  // Non-image media card: <a class="bg-card ..." href="..."><svg/><span>name</span><div><svg/></div></a>
  doc.querySelectorAll('a.bg-card.rounded-xl[href]').forEach(card => {
    const paragraph = doc.createElement('p');
    paragraph.appendChild(createLink(card.getAttribute('href') || '', cardFilename(card, card.getAttribute('download') || '')));
    card.replaceWith(paragraph);
  });

  // Linked attachment card: <div class="bg-card ..."><svg/><span>name</span><a href="..." title="Download"><svg/></a></div>
  doc.querySelectorAll('div.bg-card.rounded-xl').forEach(card => {
    const download = card.querySelector('a[href]');
    if (!download) return;
    card.replaceWith(createLink(download.getAttribute('href') || '', cardFilename(card, '')));
  });

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
  textNodes.forEach(textNode => {
    if (!textNode.data.includes('\n') || textNode.parentElement?.closest('pre')) return;
    const fragment = doc.createDocumentFragment();
    textNode.data.split('\n').forEach((part, index) => {
      if (index > 0) fragment.appendChild(doc.createElement('br'));
      if (part) fragment.appendChild(doc.createTextNode(part));
    });
    textNode.replaceWith(fragment);
  });

  return doc.body.innerHTML;
}

function getInitials(name: string): string {
  if (!name || name === "Unassigned") return "U";
  return name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();
}

function getBackgroundColor(name: string): string {
  if (!name || name === "Unassigned") return "#F3F4F6";
  const colors = [
    '#134E48', // Dark Teal
    '#701a75', // Purple
    '#1e3a8a', // Blue
    '#7c2d12', // Orange
    '#064e3b', // Green
    '#4c1d95', // Indigo
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

export function formatPriorityLabel(priority: string | any): string {
  if (!priority) return "Medium";
  const name = typeof priority === 'object' ? (priority.name || priority.label) : priority;
  if (!name) return "Medium";

  // If just a number (ID), map it back to a standard label
  if (/^\d+$/.test(name)) {
    const idMap: Record<string, string> = {
      '1': 'Critical', // Highest -> Critical
      '2': 'High',
      '3': 'Medium',
      '4': 'Low',
      '5': 'Low',      // Lowest -> Low
      '6': 'Critical', // Urgent -> Critical
      '8': 'Medium'    // Normal -> Medium
    };
    return idMap[name] || name;
  }

  // Normalize labels to the allowed set
  const normalized = name.replace(/^\d+-/, "").toLowerCase();
  if (normalized.includes("urgent") || normalized.includes("critical") || normalized.includes("highest")) return "Critical";
  if (normalized.includes("high")) return "High";
  if (normalized.includes("medium") || normalized.includes("normal")) return "Medium";
  if (normalized.includes("low")) return "Low";

  // Default fallback if no match
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function formatTimelineDate(value: any): string | undefined {
  return value
    ? new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : undefined;
}

/**
 * Normalizes custom labels from various possible backend/Jira shapes:
 * - array of strings: ["label1", "label2"]
 * - array of objects: [{ value: "label1" }, { name: "label2" }]
 * - comma-separated string: "label1, label2"
 * - single object with value/name/label
 */
export function parseCustomLabels(raw: any): string[] {
  if (!raw) return [];
  const list: string[] = [];
  const seen = new Set<string>();

  const addLabel = (str: any) => {
    if (typeof str === 'string') {
      const trimmed = str.trim();
      const lower = trimmed.toLowerCase();
      if (trimmed && !seen.has(lower)) {
        seen.add(lower);
        list.push(trimmed);
      }
    }
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        addLabel(item);
      } else if (item && typeof item === 'object') {
        const val = item.value || item.name || item.label;
        addLabel(val);
      }
    }
    return list;
  }
  if (typeof raw === 'string') {
    raw.split(',').forEach(addLabel);
    return list;
  }
  if (typeof raw === 'object' && raw !== null) {
    const val = raw.value || raw.name || raw.label;
    addLabel(val);
    return list;
  }
  return [];
}

/**
 * Transforms raw Jira ticket response objects into normalized frontend `TicketData`.
 * 
 * Aggregates attachments from standard JSM fields, description/comment S3 markers,
 * and the `s3_attachments` property (including Global Trade Compliance `isGtc` files).
 *
 * @param jiraTicket - Raw Jira issue object from backend API.
 * @param config - Jira configuration containing custom field mappings.
 * @returns Normalized TicketData representation.
 */
export function mapJiraTicketToTicketData(jiraTicket: any, config?: JiraConfig | null): TicketData {
  const customFields = config?.custom_fields;
  const resolvedTicketKey = jiraTicket.key || jiraTicket.id;

  const assigneeName = typeof jiraTicket.assignee === 'string'
    ? jiraTicket.assignee
    : (jiraTicket.assignee?.displayName || "Unassigned");

  const reporterEmail =
    jiraTicket.reporterEmail
    || (typeof jiraTicket.reporter === 'object'
      ? (jiraTicket.reporter?.emailAddress
        || (jiraTicket.reporter?.displayName?.includes('@') ? jiraTicket.reporter.displayName : undefined))
      : undefined)
    || (typeof jiraTicket.reporter === 'string' && jiraTicket.reporter.includes('@') ? jiraTicket.reporter : undefined);

  // Prefer reporter field value from API endpoint; fall back to reporterEmail
  const reporterDisplayName =
    (typeof jiraTicket.reporter === 'string'
      ? jiraTicket.reporter
      : jiraTicket.reporter?.displayName) || undefined;

  const reporterName = reporterDisplayName || reporterEmail || "—";

  // Robustly extract organization data
  const orgField = jiraTicket.organizations
    || (customFields ? jiraTicket.fields?.[customFields.organizations] : null)
    || jiraTicket.fields?.Organizations;

  const productHierarchy = (customFields ? jiraTicket.fields?.[customFields.product_hierarchy] : null);

  const internalPriority = (customFields ? jiraTicket.fields?.[customFields.internal_priority] : null);

  const supportRequestType = (customFields ? jiraTicket.fields?.[customFields.support_request_type] : null);

  const evalProduct = (customFields ? jiraTicket.fields?.[customFields.eval_product] : null);
  const trainingProductField = (customFields?.training_product ? jiraTicket.fields?.[customFields.training_product] : null);

  const internalCcField = jiraTicket.internalCc || (customFields ? jiraTicket.fields?.[customFields.internal_cc] : null);
  const emailListField = jiraTicket.emailList || jiraTicket.fields?.customfield_10618 || (customFields?.email_list ? jiraTicket.fields?.[customFields.email_list] : null);

  let orgData: any = null;
  if (Array.isArray(orgField) && orgField.length > 0) {
    orgData = orgField[0];
  } else if (orgField) {
    orgData = orgField;
  }



  const organization = typeof orgData === 'object' && orgData !== null
    ? (orgData.name || orgData.label || "—")
    : (orgData || "—");

  let organizationId = typeof orgData === 'object' && orgData !== null
    ? (orgData.id?.toString() || orgData.organizationId?.toString())
    : (orgData?.toString());

  // Clean up organizationId if it's just a placeholder
  if (organizationId === "—" || organizationId === "undefined" || organizationId === "null") {
    organizationId = undefined;
  }

  // Extremely aggressive attachment discovery across different Jira API versions
  const rawAttachments = [
    ...(jiraTicket.attachments || []),
    ...(jiraTicket.fields?.attachment || []),
    ...(jiraTicket.fields?.attachments || []),
    ...(jiraTicket.fields?.comment?.attachments || []),
    ...(Array.isArray(jiraTicket.attachment) ? jiraTicket.attachment : [])
  ].filter((att, index, self) =>
    att && att.id && self.findIndex(a => a.id === att.id) === index
  );

  // 🔹 Collect all S3 attachments from properties, comments and description into a unified list
  const s3Attachments: any[] = [];
  const s3RegexGlobal = /\[\[S3_ATTACHMENT\|(.*?)\|(.*?)\]\]/g;

  // 1. Check hidden Jira properties (for files added during ticket creation or via Attachments/GTC tab)
  const propS3 = jiraTicket.properties?.s3_attachments;
  if (Array.isArray(propS3)) {
    propS3.forEach((s3: any) => {
      const normalizedUrl = normalizeS3DownloadUrl(s3.url);
      const s3Key = getS3Key(normalizedUrl || s3.url);
      if (!s3Attachments.some(a => getS3Key(a.url) === s3Key)) {
        const isGtc = !!s3.isGtc || (typeof s3.objectKey === 'string' && s3.objectKey.includes('/gtc/')) || (typeof s3.url === 'string' && s3.url.includes('/gtc/'));
        const rawDate = s3.createdAt || s3.created || s3.created_at || jiraTicket.created || jiraTicket.fields?.created;
        const parsedTime = typeof s3.timestamp === 'number' && !isNaN(s3.timestamp) && s3.timestamp > 0
          ? s3.timestamp
          : (rawDate ? new Date(rawDate).getTime() : 0);
        s3Attachments.push({
          id: isGtc ? `gtc-${s3.name}-${Math.random().toString(36).substr(2, 5)}` : `s3-prop-${s3.name}-${Math.random().toString(36).substr(2, 5)}`,
          name: s3.name,
          url: normalizedUrl,
          mimeType: s3.mimeType || s3.content_type || s3.contentType,
          isGtc,
          createdAt: rawDate,
          timestamp: !isNaN(parsedTime) ? parsedTime : 0
        });
      }
    });
  }

  // 2. Check comments for manual markers
  (jiraTicket.comments || []).forEach((comment: any) => {
    const bodyStr = typeof comment.body === 'string' ? comment.body : adfToText(comment.body);
    let match;
    s3RegexGlobal.lastIndex = 0;
    while ((match = s3RegexGlobal.exec(bodyStr)) !== null) {
      const [_, fileName, url] = match;
      const downloadUrl = normalizeS3DownloadUrl(url);
      const s3Key = getS3Key(downloadUrl || url);
      if (!s3Attachments.some(a => getS3Key(a.url) === s3Key)) {
        const rawDate = comment.created;
        const parsedTime = rawDate ? new Date(rawDate).getTime() : 0;
        s3Attachments.push({
          id: `s3-${comment.id}-${fileName}`,
          name: fileName,
          url: downloadUrl,
          createdAt: rawDate,
          timestamp: !isNaN(parsedTime) ? parsedTime : 0
        });
      }
    }
  });

  // 3. Check description
  const descBody = jiraTicket.description || jiraTicket.fields?.description;
  const descStr = typeof descBody === 'string' ? descBody : adfToText(descBody);
  s3RegexGlobal.lastIndex = 0;
  let dMatch;
  while ((dMatch = s3RegexGlobal.exec(descStr)) !== null) {
    const [_, fileName, url] = dMatch;
    const downloadUrl = normalizeS3DownloadUrl(url);
    const s3Key = getS3Key(downloadUrl || url);
    if (!s3Attachments.some(a => getS3Key(a.url) === s3Key)) {
      const rawDate = jiraTicket.created || jiraTicket.fields?.created;
      const parsedTime = rawDate ? new Date(rawDate).getTime() : 0;
      s3Attachments.push({
        id: `s3-desc-${fileName}`,
        name: fileName,
        url: downloadUrl,
        createdAt: rawDate,
        timestamp: !isNaN(parsedTime) ? parsedTime : 0
      });
    }
  }

  const rawRequestType = jiraTicket.requestType || jiraTicket.fields?.requestType || "";
  const normalizedRequestType = (typeof rawRequestType === "string" && rawRequestType.trim() === "Submit a request or incident")
    ? "Support Request"
    : rawRequestType;


  const descriptionHtml = adfToHtml(jiraTicket.description || jiraTicket.fields?.description, rawAttachments, resolvedTicketKey);
  const messagesList = (jiraTicket.comments || []).map((comment: any, index: number): TicketMessage => {
    let authorName = typeof comment.author === 'string' ? comment.author : (comment.author?.displayName || "User");

    let body = comment.body;

    // Intercept the "Name commented:" string emitted by backend workaround
    if (body && body.content && body.content.length > 0) {
      const firstBlock = body.content[0];
      if (firstBlock.type === "paragraph" && firstBlock.content && firstBlock.content.length === 1) {
        const textNode = firstBlock.content[0];
        if (textNode.type === "text" && textNode.text) {
          const match = textNode.text.trim().match(/^(.+?)(?:\s*\([^()]*@[^()]*\))?\s*commented:$/);
          if (match) {
            authorName = match[1].trim();
            // Strip the paragraph out of the ADF payload so it isn't rendered visually on frontend 
            body = { ...body, content: body.content.slice(1) };
          }
        }
      }
    }

    // ── Strip mediaGroup nodes before HTML rendering ──────────────────────────
    // mediaGroup = standard file attachments (JIRA's equivalent of a file download card).
    // mediaSingle = inline images embedded in text. We must NOT render mediaGroup nodes
    // as inline <img> tags — instead collect them and expose them as comment.attachments
    // so they render as download cards in the footer, separate from the comment text.
    const commentStandardAttachments: any[] = [];
    if (body && body.content && Array.isArray(body.content)) {
      const keptNodes: any[] = [];
      for (const node of body.content) {
        if (node.type === 'mediaGroup') {
          // Collect the attachment IDs referenced in this mediaGroup
          for (const mediaNode of (node.content || [])) {
            const mediaId = mediaNode.attrs?.id;
            if (!mediaId) continue;
            // Resolve the media UUID to a raw attachment record
            const att = (rawAttachments || []).find((a: any) => {
              const aMediaId = String(a.mediaId || a.media_id || '').toLowerCase();
              const aId = String(a.id || '').toLowerCase();
              const mLow = String(mediaId).toLowerCase();
              return aMediaId === mLow || aId === mLow;
            });
            if (att) {
              const filename = stripSize(att.filename || att.name || 'attachment');
              // Never treat inline-prefixed images as standard footer file cards
              if (filename.toLowerCase().startsWith('inline-')) {
                continue;
              }
              const proxyUrl = buildJiraAttachmentUrl(att.id, att.filename || 'attachment', resolvedTicketKey);
              // Only add if not already tracked (dedup by id)
              if (!commentStandardAttachments.some(a => String(a.id) === String(att.id))) {
                commentStandardAttachments.push({
                  id: att.id,
                  name: filename,
                  url: proxyUrl,
                  createdAt: new Date(comment.created).toLocaleString(),
                });
              }
            }
          }
          // Do NOT push this node — strip it from the body before HTML rendering
        } else {
          keptNodes.push(node);
        }
      }
      body = { ...body, content: keptNodes };
    }

    const s3Regex = /\[\[S3_ATTACHMENT\|(.*?)\|(.*?)\]\]/g;
    let processedContent = adfToHtml(body, rawAttachments, resolvedTicketKey);

    // Filter out any standard attachments that are already rendered inline in the comment text HTML
    const filteredStandardAttachments = commentStandardAttachments.filter(att => {
      const attIdStr = String(att.id || '');
      if (attIdStr && (processedContent.includes(`/attachments/${attIdStr}`) || processedContent.includes(`data-attachment-id="${attIdStr}"`))) {
        return false;
      }
      return true;
    });
    const commentS3Attachments: any[] = [];

    let match;
    const searchContent = processedContent;
    while ((match = s3Regex.exec(searchContent)) !== null) {
      const [fullMatch, fileName, url] = match;
      processedContent = processedContent.replace(fullMatch, '');

      const downloadUrl = normalizeS3DownloadUrl(url);

      const s3Key = getS3Key(url);
      if (!commentS3Attachments.some(a => getS3Key(a.url) === s3Key)) {
        commentS3Attachments.push({
          id: `s3-${comment.id}-${fileName}`,
          name: fileName,
          url: downloadUrl,
          s3Url: url,
          createdAt: new Date(comment.created).toLocaleString()
        });
      }
    }

    return {
      id: comment.id || `comment-${index}`,
      author: {
        name: authorName,
        email: comment.authorEmail || undefined,
        initials: getInitials(authorName),
        backgroundColor: getBackgroundColor(authorName),
        organization: "",
      },
      timestamp: new Date(comment.created).toLocaleString(),
      content: processedContent.trim(),
      isInternal: comment.isInternal || false,
      edited: comment.edited || false,
      attachments: [...commentS3Attachments, ...filteredStandardAttachments],
    };
  });

  return {
    id: jiraTicket.key || jiraTicket.issueKey,
    summary: jiraTicket.summary || jiraTicket.fields?.summary || "",
    title: jiraTicket.summary || jiraTicket.fields?.summary || "",
    status: typeof (jiraTicket.status || jiraTicket.fields?.status) === 'object'
      ? ((jiraTicket.status || jiraTicket.fields?.status)?.name || (jiraTicket.status || jiraTicket.fields?.status)?.label || "Open")
      : (jiraTicket.status || jiraTicket.fields?.status || "Open"),
    statusCategory: jiraTicket.statusCategory ||
      (typeof (jiraTicket.status || jiraTicket.fields?.status) === 'object'
        ? (jiraTicket.status || jiraTicket.fields?.status)?.statusCategory?.name
        : undefined),
    statusCategoryKey: jiraTicket.statusCategoryKey ||
      (typeof (jiraTicket.status || jiraTicket.fields?.status) === 'object'
        ? (jiraTicket.status || jiraTicket.fields?.status)?.statusCategory?.key
        : undefined),
    priority: formatPriorityLabel(jiraTicket.priority || jiraTicket.fields?.priority),
    priorityId: typeof (jiraTicket.priority || jiraTicket.fields?.priority) === 'object' ? (jiraTicket.priority || jiraTicket.fields?.priority)?.id : jiraTicket.priorityId,
    assignee: {
      name: assigneeName,
      email: typeof jiraTicket.assignee === 'object' ? jiraTicket.assignee.emailAddress : undefined,
      initials: getInitials(assigneeName),
      backgroundColor: getBackgroundColor(assigneeName),
      id: typeof jiraTicket.assignee === 'object' && jiraTicket.assignee?.accountId ? jiraTicket.assignee.accountId : jiraTicket.assigneeAccountId,
    },
    submitter: reporterName,
    requester: reporterName,
    requesterEmail: reporterEmail,
    requesterId: typeof jiraTicket.reporter === 'object' && jiraTicket.reporter?.accountId ? jiraTicket.reporter.accountId : jiraTicket.reporterAccountId,
    organization,
    organizationId,
    watchers: (jiraTicket.watchers || (customFields ? jiraTicket.fields?.[customFields.request_participants] : null) || []).map((w: any) => {
      const name = typeof w === 'string' ? w : (w.displayName || w.name || w.emailAddress || "User");
      const email = typeof w === 'object' ? w.emailAddress : undefined;
      return {
        id: typeof w === 'object' ? (w.accountId || w.id) : undefined,
        name,
        email,
        initials: getInitials(name),
        backgroundColor: getBackgroundColor(name),
      };
    }),
    internalCc: (Array.isArray(internalCcField) ? internalCcField : []).map((w: any) => {
      const name = typeof w === 'string' ? w : (w.displayName || w.name || w.emailAddress || "User");
      const email = typeof w === 'object' ? w.emailAddress : undefined;
      return {
        id: typeof w === 'object' ? (w.accountId || w.id) : undefined,
        name,
        email,
        initials: getInitials(name),
        backgroundColor: getBackgroundColor(name),
      };
    }),
    emailList: parseEmailListFromJira(emailListField),
    tags: jiraTicket.labels || [],
    timeline: {
      createdAt: formatTimelineDate(jiraTicket.created || jiraTicket.fields?.created)
        ?? new Date().toLocaleString(),
      updatedAt: formatTimelineDate(jiraTicket.updatedDate || jiraTicket.updated || jiraTicket.fields?.updated)
        ?? "N/A",
      closedAt: formatTimelineDate(jiraTicket.closedDate),
    },
    insights: {
      relatedTickets: (jiraTicket.linkedTickets || []).length,
      knowledgeBaseArticles: 0,
      attachmentsCount: rawAttachments.length + s3Attachments.length,
    },
    description: descriptionHtml,
    messages: messagesList,
    attachments: [
      ...rawAttachments.map((att: any) => {
        const rawDate = att.created || att.createdAt;
        const parsedTime = rawDate ? new Date(rawDate).getTime() : 0;
        const filename = stripSize(att.filename);
        const classification = classifyAttachment(
          {
            id: String(att.id),
            mediaId: att.mediaId || att.media_id,
            name: filename,
            mimeType: att.mimeType,
            url: ''
          } as any,
          { description: descriptionHtml, messages: messagesList }
        );
        return {
          id: String(att.id),
          mediaId: att.mediaId || att.media_id,
          name: filename,
          url: buildJiraAttachmentUrl(att.id, att.filename || 'attachment', resolvedTicketKey),
          thumbnail: att.thumbnail,
          size: undefined, // Removed per user request
          mimeType: att.mimeType,
          isInline: classification.isInline,
          inlineLocation: classification.location,
          timestamp: !isNaN(parsedTime) ? parsedTime : 0,
          createdAt: rawDate ? new Date(rawDate).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          }) : ''
        };
      }),
      ...s3Attachments.map((s3: any) => {
        const downloadUrl = normalizeS3DownloadUrl(s3.url);
        const rawDate = s3.createdAt || s3.created || s3.created_at || jiraTicket.created || jiraTicket.fields?.created;
        const parsedTime = typeof s3.timestamp === 'number' && !isNaN(s3.timestamp) && s3.timestamp > 0
          ? s3.timestamp
          : (rawDate ? new Date(rawDate).getTime() : 0);
        const s3MimeType = s3.mimeType || s3.content_type || s3.contentType;
        const classification = classifyAttachment(
          {
            id: s3.id,
            name: s3.name,
            url: downloadUrl,
            mimeType: s3MimeType
          } as any,
          { description: descriptionHtml, messages: messagesList }
        );
        return {
          id: s3.id,
          name: s3.name,
          url: downloadUrl,
          mimeType: s3MimeType,
          isGtc: s3.isGtc,
          isInline: classification.isInline,
          inlineLocation: classification.location,
          timestamp: !isNaN(parsedTime) ? parsedTime : 0,
          createdAt: rawDate ? new Date(rawDate).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          }) : ''
        };
      })
    ].sort((a, b) => {
      const timeA = typeof a.timestamp === 'number' && !isNaN(a.timestamp) && a.timestamp > 0
        ? a.timestamp
        : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
      const timeB = typeof b.timestamp === 'number' && !isNaN(b.timestamp) && b.timestamp > 0
        ? b.timestamp
        : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
      if (timeB !== timeA) return timeB - timeA;
      return (parseInt(b.id) || 0) - (parseInt(a.id) || 0);
    }),
    productL1: jiraTicket.productL1 || jiraTicket.fields?.productL1 || productHierarchy?.value,
    productL2: jiraTicket.productL2 || jiraTicket.fields?.productL2 || productHierarchy?.child?.value,
    evalLicenseProduct: jiraTicket.evalLicenseProduct || jiraTicket.fields?.evalLicenseProduct || evalProduct?.value || evalProduct,
    trainingProduct: jiraTicket.trainingProduct || jiraTicket.fields?.trainingProduct || trainingProductField?.value || (typeof trainingProductField === 'string' ? trainingProductField : undefined),
    eccn: jiraTicket.eccn || undefined,
    internalPriority: formatPriorityLabel(jiraTicket.internalPriority || jiraTicket.fields?.internalPriority || internalPriority),
    internalPriorityId: (jiraTicket.internalPriorityId || jiraTicket.fields?.internalPriorityId || internalPriority?.id || internalPriority?.value)?.toString(),
    supportRequestType: jiraTicket.supportRequestType || jiraTicket.fields?.supportRequestType || supportRequestType?.value || supportRequestType,
    requestType: normalizedRequestType,
    requestTypeId: jiraTicket.requestTypeId || jiraTicket.fields?.requestTypeId || "",
    gfEvalProduct: jiraTicket.gfEvalProduct || jiraTicket.gfEvalProducts || jiraTicket.fields?.gfEvalProduct || jiraTicket.fields?.gfEvalProducts,
    licenseType: jiraTicket.licenseType
      || jiraTicket.fields?.licenseType
      || jiraTicket.fields?.license_type,
    duration: jiraTicket.duration || jiraTicket.fields?.duration,
    hostId: jiraTicket.hostId || jiraTicket.fields?.hostId,
    formData: jiraTicket.formData || {},
    caseNumber: jiraTicket.caseNumber ??
      (customFields?.case_number ? (jiraTicket[customFields.case_number] ?? jiraTicket.fields?.[customFields.case_number]) : null) ??
      null,
    siteId: jiraTicket.siteId ??
      (customFields?.site_id ? (jiraTicket[customFields.site_id] ?? jiraTicket.fields?.[customFields.site_id]) : null) ??
      null,
    customLabels: parseCustomLabels(
      jiraTicket.customLabels ??
      (customFields?.custom_labels
        ? (jiraTicket[customFields.custom_labels] ?? jiraTicket.fields?.[customFields.custom_labels])
        : null)
    ),
    trackingNumber: jiraTicket.trackingNumber ??
      (customFields?.tracking_number ? (jiraTicket[customFields.tracking_number] ?? jiraTicket.fields?.[customFields.tracking_number]) : null) ??
      null,
    daysInStatus: jiraTicket.daysInStatus ?? null,
    statusHistory: Array.isArray(jiraTicket.statusHistory)
      ? jiraTicket.statusHistory
      : extractStatusTransitionsFromChangelog(jiraTicket.changelog || jiraTicket.activities),
    occurredAt: (() => {
      const raw =
        jiraTicket.occurredAt ??
        jiraTicket.occurred_at ??
        (customFields?.occurred_at ? (jiraTicket[customFields.occurred_at] ?? jiraTicket.fields?.[customFields.occurred_at]) : null);
      if (!raw) return null;
      if (typeof raw === 'string') return raw;
      if (Array.isArray(raw) && raw.length > 0) return typeof raw[0] === 'string' ? raw[0] : (raw[0]?.value || null);
      if (typeof raw === 'object' && raw.value) return raw.value;
      return null;
    })(),
    activities: [],
  };
}

export function mapJiraActivitiesToActivityItems(jiraActivities: any): ActivityItem[] {
  // Jira responses often nest activities in .histories or .values or .items
  const activities = Array.isArray(jiraActivities)
    ? jiraActivities
    : (jiraActivities?.histories || jiraActivities?.values || jiraActivities?.items || []);

  if (!Array.isArray(activities)) return [];

  return activities.map((activity) => {
    const authorName = typeof activity.author === 'string'
      ? activity.author
      : (activity.author?.displayName || "System");

    // Construct description from items
    const activityItems = Array.isArray(activity.items) ? activity.items : [];
    const description = activityItems.map((item: any) => {
      const from = item.fromString || item.from || "none";
      const to = item.toString || item.to || "none";

      if (item.field === 'status') {
        return `changed status from ${from} to ${to}`;
      }
      if (item.field === 'assignee') {
        return `assigned ticket to ${to === 'none' ? 'Unassigned' : to}`;
      }
      if (item.field === 'attachment') {
        return `added attachment: ${stripSize(to)}`;
      }
      return `updated ${item.field} from ${from} to ${to}`;
    }).join(", ");

    return {
      id: activity.id,
      user: {
        name: authorName,
        initials: getInitials(authorName),
        backgroundColor: getBackgroundColor(authorName),
        isSystem: authorName.toLowerCase() === "system"
      },
      action: activity.items[0]?.field || "Update",
      description: description || "Updated ticket details",
      timestamp: new Date(activity.created).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }),
    };
  });
}

/**
 * Extracts status transitions from raw Jira changelog object or array.
 * Omits non-status changes and sorts chronologically (oldest first).
 */
export function extractStatusTransitionsFromChangelog(rawChangelog: any): any[] {
  if (!rawChangelog) return [];
  if (Array.isArray(rawChangelog)) {
    if (rawChangelog.length > 0 && ('fromStatus' in rawChangelog[0] || 'toStatus' in rawChangelog[0])) {
      return rawChangelog;
    }
  }
  if (rawChangelog && Array.isArray(rawChangelog.statusHistory)) {
    return rawChangelog.statusHistory;
  }
  const histories = Array.isArray(rawChangelog)
    ? rawChangelog
    : (rawChangelog?.histories || rawChangelog?.values || []);

  if (!Array.isArray(histories)) return [];

  const transitions: any[] = [];
  for (const entry of histories) {
    if (!entry || typeof entry !== 'object') continue;
    const created = entry.created || entry.timestamp || '';
    const items = Array.isArray(entry.items) ? entry.items : [];
    for (const item of items) {
      if (item && item.field === 'status') {
        transitions.push({
          fromStatus: item.fromString || item.from || '',
          toStatus: item.toString || item.to || '',
          timestamp: created,
        });
      }
    }
  }

  transitions.sort((a, b) => {
    const timeA = new Date(a.timestamp).getTime();
    const timeB = new Date(b.timestamp).getTime();
    return (isNaN(timeA) ? 0 : timeA) - (isNaN(timeB) ? 0 : timeB);
  });

  return transitions;
}

export function getDaysInCurrentStatus(rawChangelog: any, createdAt?: string): number | null {
  let sinceStr: string | undefined;

  if (Array.isArray(rawChangelog) && rawChangelog.length > 0) {
    const first = rawChangelog[0];
    if ('fromStatus' in first || 'toStatus' in first || ('timestamp' in first && !('items' in first))) {
      // Normalized statusHistory format: [{fromStatus, toStatus, timestamp}, ...]
      // Sorted oldest-first, so the LAST entry is the most recent status change.
      for (let i = rawChangelog.length - 1; i >= 0; i--) {
        const entry = rawChangelog[i];
        if (entry?.timestamp) {
          sinceStr = entry.timestamp;
          break;
        }
      }
    } else {
      // Raw Jira changelog array: histories come newest-first.
      for (const entry of rawChangelog) {
        const items = Array.isArray(entry?.items) ? entry.items : [];
        if (items.some((item: any) => item.field === 'status')) {
          sinceStr = entry.created;
          break;
        }
      }
    }
  } else if (rawChangelog && !Array.isArray(rawChangelog)) {
    // Raw Jira changelog object: { histories: [...] } or { values: [...] }
    const histories = rawChangelog?.histories || rawChangelog?.values || [];
    for (const entry of histories) {
      const items = Array.isArray(entry?.items) ? entry.items : [];
      if (items.some((item: any) => item.field === 'status')) {
        sinceStr = entry.created;
        break;
      }
    }
  }

  const since = sinceStr || createdAt;
  if (!since) return null;

  const sinceDate = new Date(since);
  if (isNaN(sinceDate.getTime())) return null;

  const diffMs = Date.now() - sinceDate.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

// ─────────────────────────────────────────────────────────────────────────────
// HTML → ADF helpers (used for ticket creation and description editing)
// ─────────────────────────────────────────────────────────────────────────────

export function isBlockNode(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const blockTags = [
    'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'HR', 'IMG'
  ];
  if (blockTags.includes(node.nodeName)) return true;
  // If an element (like a SPAN container) contains any block node or IMG, treat it as a block container
  if ((node as Element).querySelector && (node as Element).querySelector('img, p, div, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre')) {
    return true;
  }
  return false;
}

export function getInlineMark(node: Node): any | null {
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const name = node.nodeName;
  if (name === 'STRONG' || name === 'B') return { type: 'strong' };
  if (name === 'EM' || name === 'I') return { type: 'em' };
  if (name === 'U' || name === 'INS') return { type: 'underline' };
  if (name === 'S' || name === 'STRIKE' || name === 'DEL') return { type: 'strike' };
  if (name === 'CODE') return { type: 'code' };
  if (name === 'A') {
    const href = (node as Element).getAttribute('href') || '';
    return { type: 'link', attrs: { href } };
  }
  if (name === 'SPAN') {
    const el = node as HTMLElement;
    const color = el.style.color;
    if (color) {
      let hexColor = color.trim().toLowerCase();
      if (hexColor === 'black') {
        hexColor = '#000000';
      } else if (hexColor.startsWith('rgb')) {
        const vals = hexColor.match(/\d+/g);
        if (vals && vals.length >= 3) {
          hexColor = `#${parseInt(vals[0]).toString(16).padStart(2, '0')}${parseInt(vals[1]).toString(16).padStart(2, '0')}${parseInt(vals[2]).toString(16).padStart(2, '0')}`;
        }
      }
      if (/^#[0-9a-fA-F]{3,6}$/.test(hexColor)) {
        return { type: 'textColor', attrs: { color: hexColor } };
      }
    }
  }
  return null;
}

export function getAlignmentMark(node: Node): any | null {
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as HTMLElement;
  let align = el.style.textAlign;
  if (!align) {
    const cls = el.className || '';
    if (cls.includes('align-center') || cls.includes('text-center') || cls.includes('has-text-align-center')) align = 'center';
    else if (cls.includes('align-right') || cls.includes('text-right') || cls.includes('has-text-align-right')) align = 'right';
    else if (cls.includes('align-left') || cls.includes('text-left') || cls.includes('has-text-align-left')) align = 'left';
  }
  if (align === 'left' || align === 'center' || align === 'right') {
    return { type: 'alignment', attrs: { align } };
  }
  return null;
}

export function processInlineContainer(
  parentNode: Node,
  inheritedMarks: any[] = [],
  attachmentMap: Record<string, string> = {}
): any[] {
  const inlineResults: any[] = [];
  parentNode.childNodes.forEach(child => {
    // Mention span
    if (child.nodeType === Node.ELEMENT_NODE && child.nodeName === 'SPAN' && (child as Element).hasAttribute('data-mention')) {
      const el = child as Element;
      inlineResults.push({
        type: 'mention',
        attrs: {
          id: el.getAttribute('data-user-id') || '',
          text: `@${el.getAttribute('data-mention') || 'user'}`,
          accessLevel: ''
        }
      });
      return;
    }
    if (child.nodeType === Node.ELEMENT_NODE && child.nodeName === 'BR') {
      inlineResults.push({ type: 'hardBreak' });
      return;
    }
    const mark = getInlineMark(child);
    const newMarks = mark ? [...inheritedMarks, mark] : inheritedMarks;

    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent;
      if (text && text.length > 0) {
        const nodeObj: any = { type: 'text', text };
        if (newMarks.length > 0) nodeObj.marks = newMarks;
        inlineResults.push(nodeObj);
      }
    } else {
      inlineResults.push(...processInlineContainer(child, newMarks, attachmentMap));
    }
  });
  return inlineResults;
}

/**
 * Converts a single HTML element node into one or more ADF block nodes.
 * @param node        - The DOM node to convert
 * @param attachmentMap - filename → Jira attachment/media ID mapping for new uploads
 * @param attachments - existing ticket attachments list (for resolving images that reference proxy URLs)
 */
export function htmlToAdf(
  node: Node,
  attachmentMap: Record<string, string> = {},
  attachments: any[] = []
): any[] {
  const results: any[] = [];

  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent;
    if (text && text.trim().length > 0) {
      results.push({ type: 'paragraph', content: [{ type: 'text', text }] });
    }
    return results;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return results;

  const name = node.nodeName;

  // Headings
  if (/^H[1-6]$/.test(name)) {
    const level = parseInt(name.substring(1));
    const content = processInlineContainer(node, [], attachmentMap);
    const headingNode: any = { type: 'heading', attrs: { level } };
    headingNode.content = content.length > 0 ? content : [{ type: 'text', text: '' }];
    const alignMark = getAlignmentMark(node);
    if (alignMark) headingNode.marks = [alignMark];
    results.push(headingNode);
    return results;
  }

  // Lists
  if (name === 'UL' || name === 'OL') {
    const listType = name === 'UL' ? 'bulletList' : 'orderedList';
    const content: any[] = [];
    node.childNodes.forEach(child => {
      if (child.nodeName === 'LI') {
        const liContent = groupSiblingsIntoBlocks(child.childNodes, attachmentMap, attachments);
        content.push({
          type: 'listItem',
          content: liContent.length > 0 ? liContent : [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }]
        });
      }
    });
    if (content.length > 0) results.push({ type: listType, content });
    return results;
  }

  // Blockquote
  if (name === 'BLOCKQUOTE') {
    const content = groupSiblingsIntoBlocks(node.childNodes, attachmentMap, attachments);
    if (content.length > 0) results.push({ type: 'blockquote', content });
    return results;
  }

  // Code block
  if (name === 'PRE') {
    const codeNode = (node as Element).querySelector('code') || node;
    const text = codeNode.textContent || '';
    const className = (codeNode as Element).getAttribute('class') || (node as Element).getAttribute('class') || '';
    const langMatch = className.match(/language-(\w+)/);
    results.push({
      type: 'codeBlock',
      attrs: langMatch ? { language: langMatch[1] } : {},
      content: [{ type: 'text', text }]
    });
    return results;
  }

  // Horizontal rule
  if (name === 'HR') {
    results.push({ type: 'rule' });
    return results;
  }

  // Image
  if (name === 'IMG') {
    const img = node as HTMLImageElement;
    const src = img.getAttribute('src') || '';
    const existingMediaId = img.getAttribute('data-media-id');
    const existingIdAttr = img.getAttribute('data-attachment-id');
    const alt = img.getAttribute('alt');

    let widthVal: string | null = null;
    let heightVal: string | null = null;

    const widthAttr = img.getAttribute('width');
    if (widthAttr) {
      widthVal = widthAttr.replace('px', '').trim();
    } else if (img.style.width) {
      widthVal = img.style.width.replace('px', '').trim();
    }

    const heightAttr = img.getAttribute('height');
    if (heightAttr) {
      heightVal = heightAttr.replace('px', '').trim();
    } else if (img.style.height) {
      heightVal = img.style.height.replace('px', '').trim();
    }

    // Embed width and height into the alt tag if they exist
    let finalAlt = alt || 'Image';
    finalAlt = finalAlt.split('|width=')[0];

    if (widthVal && !isNaN(Number(widthVal))) {
      finalAlt = `${finalAlt}|width=${widthVal}|height=${heightVal || ''}`;
    }

    // Resolution order: data-media-id attr → upload map (by filename/src) → attachment proxy URL → data-attachment-id
    let jiraId = existingMediaId || attachmentMap[src] || (alt ? attachmentMap[alt] : null) || existingIdAttr;

    if (!jiraId && src.includes('/api/jira/attachments/')) {
      const idMatch = src.match(/\/attachments\/([^/?#]+)/);
      if (idMatch) jiraId = idMatch[1];
    }

    // Cross-reference with existing ticket attachments
    const formalAttachment = (attachments || []).find((a: any) =>
      String(a.id) === String(jiraId) ||
      String(a.mediaId || '').toLowerCase() === String(jiraId || '').toLowerCase() ||
      String(a.name || '').toLowerCase() === String(src).toLowerCase() ||
      (alt && String(a.name || '').toLowerCase() === String(alt).toLowerCase())
    );
    if (formalAttachment) {
      jiraId = (formalAttachment as any).mediaId || formalAttachment.id || jiraId;
    }

    if (jiraId) {
      const isUUID = String(jiraId).includes('-');
      const externalUrl = (formalAttachment as any)?.content;

      if (!isUUID && externalUrl) {
        results.push({
          type: 'mediaSingle',
          attrs: { layout: 'center' },
          content: [{ type: 'media', attrs: { type: 'external', url: externalUrl, alt: finalAlt } }]
        });
      } else {
        results.push({
          type: 'mediaSingle',
          attrs: { layout: 'center' },
          content: [{ type: 'media', attrs: { id: String(jiraId), type: 'file', collection: '', alt: finalAlt } }]
        });
      }
    } else {
      results.push({
        type: 'mediaSingle',
        attrs: { layout: 'center' },
        content: [{ type: 'media', attrs: { id: src || finalAlt || 'unresolved-image', type: 'file', collection: '', alt: finalAlt } }]
      });
    }
    return results;
  }

  // Paragraph, generic block div, or any container with block/image children
  if (name === 'P' || name === 'DIV' || (node.nodeType === Node.ELEMENT_NODE && (node as Element).querySelector?.('img, p, div, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre'))) {
    let hasBlockChild = false;
    node.childNodes.forEach(c => { if (isBlockNode(c)) hasBlockChild = true; });

    if (hasBlockChild) {
      results.push(...groupSiblingsIntoBlocks(node.childNodes, attachmentMap, attachments));
    } else {
      const content = processInlineContainer(node, [], attachmentMap);
      const pNode: any = { type: 'paragraph' };
      pNode.content = content.length > 0 ? content : [{ type: 'text', text: '' }];
      const alignMark = getAlignmentMark(node);
      if (alignMark) pNode.marks = [alignMark];
      results.push(pNode);
    }
    return results;
  }

  return results;
}

/**
 * Converts a NodeList of mixed inline/block siblings into ADF block nodes.
 * Loose inline siblings are wrapped in a paragraph automatically.
 *
 * @param nodes         - NodeList or array of DOM nodes (e.g. document.body.childNodes)
 * @param attachmentMap - filename → Jira attachment/media ID, built after upload
 * @param attachments   - existing ticket attachments for image ID resolution
 */
export function groupSiblingsIntoBlocks(
  nodes: NodeList | Node[],
  attachmentMap: Record<string, string> = {},
  attachments: any[] = []
): any[] {
  const blocks: any[] = [];
  let inlineBuffer: Node[] = [];

  const flushInlineBuffer = () => {
    if (inlineBuffer.length > 0) {
      const tempDiv = document.createElement('div');
      inlineBuffer.forEach(n => tempDiv.appendChild(n.cloneNode(true)));
      const content = processInlineContainer(tempDiv, [], attachmentMap);
      if (content.length > 0) blocks.push({ type: 'paragraph', content });
      inlineBuffer = [];
    }
  };

  nodes.forEach(node => {
    if (isBlockNode(node)) {
      flushInlineBuffer();
      blocks.push(...htmlToAdf(node, attachmentMap, attachments));
    } else {
      // Skip whitespace-only text nodes at the start
      if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim() && inlineBuffer.length === 0) return;
      inlineBuffer.push(node);
    }
  });

  flushInlineBuffer();
  return blocks;
}
