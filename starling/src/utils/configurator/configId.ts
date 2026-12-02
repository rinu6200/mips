/** RFC 4122 UUID v1–v5 shape (loose check for URL segments). */
const CONFIG_ID_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** True if `segment` looks like a persisted configuration id in URLs. */
export function isConfiguratorConfigIdSegment(segment: string): boolean {
  return CONFIG_ID_UUID_RE.test(segment);
}
