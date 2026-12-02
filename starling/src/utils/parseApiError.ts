/** Extract a human-readable message from a FastAPI `{ detail: ... }` error body. */
export function parseFastApiErrorDetail(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const detail = (data as { detail?: unknown }).detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail[0] && typeof detail[0] === 'object' && 'msg' in detail[0]) {
    return String((detail[0] as { msg: unknown }).msg);
  }
  return null;
}
