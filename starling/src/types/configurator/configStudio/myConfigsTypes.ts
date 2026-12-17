export type MyConfigStatus = 'Draft' | 'Requested' | 'N/A' | 'Complete';

export interface MyConfigRow {
  id: string;
  /** Display name */
  project: string;
  /** Stable id for routing (must match registry / API) */
  projectId: string;
  /** Logo name this config belongs to, when the row comes from the configurator API. */
  logoId?: string;
  /** Opaque API `ipId` when known. */
  ipId?: string | null;
  /** API `ipDisplayName` — user-facing label for the IP/SoC column. */
  ipDisplayName: string;
  configName: string;
  author: string;
  /** Author email when known (delete ownership, API-backed rows). */
  authorEmail?: string | null;
  /** Raw API `ConfigurationRead.status` for delete messaging. */
  backendStatus?: string | null;
  /** ISO `ConfigurationRead.createdAt` when API-backed. */
  createdAt?: string | null;
  /** ISO `ConfigurationRead.updatedAt` when API-backed. */
  updatedAt?: string | null;
  /** ISO date string for sorting and filtering */
  lastSaved: string;
  status: MyConfigStatus;
}
