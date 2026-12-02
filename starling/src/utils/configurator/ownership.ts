/**
 * True when the signed-in viewer is the configuration author.
 * Missing author: treat as owner (nothing to compare). Missing viewer: not owner.
 */
export function viewerOwnsConfiguration(
  authorEmail: string | null | undefined,
  viewerEmail: string | null | undefined
): boolean {
  const a = authorEmail?.trim().toLowerCase() ?? '';
  const v = viewerEmail?.trim().toLowerCase() ?? '';
  if (!a) return true;
  if (!v) return false;
  return a === v;
}

/** True when API `status` represents a draft (case-insensitive). */
export function isConfigurationStatusDraft(status: string | null | undefined): boolean {
  return String(status ?? '').trim().toLowerCase() === 'draft';
}

export type ConfiguratorReadOnlyReason = 'not-draft' | 'not-owner';

/** Why a saved config is read-only, or `null` if it can be edited. Status wins over ownership. */
export function getConfiguratorReadOnlyReason(
  status: string | null | undefined,
  authorEmail: string | null | undefined,
  viewerEmail: string | null | undefined
): ConfiguratorReadOnlyReason | null {
  if (!isConfigurationStatusDraft(status)) return 'not-draft';
  if (!viewerOwnsConfiguration(authorEmail, viewerEmail)) return 'not-owner';
  return null;
}
