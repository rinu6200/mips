import React from "react";

// "A · B · [Badge] · C" metadata row under a Knowledge Base article/document title.
// Falsy items are skipped, so callers can pass optional fields directly.
export function KbDetailsRow({ items }: { items: React.ReactNode[] }) {
  const shown = items.filter(Boolean);
  if (!shown.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      {shown.map((item, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span aria-hidden="true">·</span>}
          {item}
        </React.Fragment>
      ))}
    </div>
  );
}
