/** Short date for configurator tables (en-GB:1 Jan 2026). */
export function formatConfiguratorShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Date + time for detail dialogs (en-GB). Returns em dash when missing or invalid. */
export function formatConfiguratorDateTime(iso: string | null | undefined): string {
  const raw = iso?.trim();
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
