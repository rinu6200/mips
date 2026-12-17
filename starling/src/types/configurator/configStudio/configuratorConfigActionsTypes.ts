/**
 * Shared model for the configurator “⋯” menu (studio header, IP deliverables table, etc.).
 * Each standard action opens a dialog; hosts pass `ConfiguratorConfigActionContext` for API flows.
 */

export type ConfiguratorConfigActionId =
  | 'openAnother'
  | 'moveToProject'
  | 'saveAs'
  | 'rename'
  | 'details'
  | 'delete';

/** Target configuration for menu-driven dialogs (save as, move, …). */
export interface ConfiguratorConfigActionContext {
  projectId: string;
  /** Human-readable project title for Configuration details and similar UI. */
  projectDisplayName?: string | null;
  /** Logo name for Configuration details. */
  logoId?: string | null;
  /** Persisted configuration UUID; omit or null for drafts / rows not linked to a saved config. */
  configurationId: string | null;
  configurationName: string;
  /** API `ipDisplayName` for Configuration details (not used in URLs). */
  ipDisplayName?: string | null;
  /** Raw API status (e.g. `Draft`) for delete eligibility and messaging. */
  configurationStatus?: string | null;
  /** Configuration author email for delete ownership checks. */
  authorEmail?: string | null;
  /** Author display name (shown when delete is blocked for non-owners). */
  authorDisplayName?: string | null;
  /** ISO timestamps from `ConfigurationRead` for the Details dialog. */
  configurationCreatedAt?: string | null;
  configurationUpdatedAt?: string | null;
}
