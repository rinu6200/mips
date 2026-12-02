// Helpers for rendering migrated Knowledge Base HTML (articles and documents) in a
// sandboxed srcDoc iframe.

// Scripts never run in the sandboxed iframe, so the browser renders <noscript>
// fallback content that authoring tools intend only for JS-disabled visitors.
export function stripNoscript(html: string) {
  return html.replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, "");
}

// This HTML comes from the backend authored for a light page — its text
// colors assume a light background. In our dark theme the iframe's own
// background renders transparent and the dark Card shows through, collapsing
// contrast. Pin the document to a light background rather than trying to
// recolor arbitrary external HTML, which could break intentionally-colored
// tables/code blocks/callouts in the source.
export function withLightBackground(html: string) {
  const style = `<style>html, body { background: #ffffff !important; color-scheme: light; }</style>`;
  const headMatch = html.match(/<head[^>]*>/i);
  if (headMatch) {
    const insertAt = html.indexOf(headMatch[0]) + headMatch[0].length;
    return html.slice(0, insertAt) + style + html.slice(insertAt);
  }
  return style + html;
}

// A srcDoc document resolves relative URLs against the parent page, so a bare
// "#anchor" link would navigate the iframe to the app route instead of
// scrolling. Handle in-page anchors ourselves; the iframe is sized to its full
// content height, so scrollIntoView scrolls the surrounding page.
export function handleInPageAnchorClick(event: MouseEvent) {
  const anchor = (event.target as Element | null)?.closest?.("a[href]");
  // Raw attribute, not anchor.href — that resolves every link to an absolute URL.
  const href = anchor?.getAttribute("href");
  if (!anchor || !href?.startsWith("#")) return;

  event.preventDefault();
  let name = href.slice(1);
  try {
    name = decodeURIComponent(name);
  } catch {
    // Malformed escape: fall back to the raw fragment.
  }
  if (!name) return;
  const doc = anchor.ownerDocument;
  const target = doc.getElementById(name) ?? doc.getElementsByName(name)[0];
  target?.scrollIntoView({ behavior: "smooth", block: "start" });
}
