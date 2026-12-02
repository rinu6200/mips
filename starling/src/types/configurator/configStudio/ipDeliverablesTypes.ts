export type IpDeliverableStatus = 'Ready' | 'Pending' | 'Failed' | 'Archived';

export interface IpDeliverableRow {
  id: string;
  /** Display name */
  project: string;
  /** Stable id for routing (must match registry / API) */
  projectId: string;
  ipSoc: string;
  configName: string;
  /**
   * When set, the config actions menu can save as/move/rename/delete this row.
   * Omit for deliverables not tied to a saved studio configuration.
   */
  configurationId?: string | null;
  author: string;
  /** Configuration author email when known (delete ownership messaging). */
  authorEmail?: string | null;
  /** When known, shown in Configuration details. */
  configurationCreatedAt?: string | null;
  configurationUpdatedAt?: string | null;
  /** ISO date string for sorting (date submitted) */
  submittedAt: string;
  status: IpDeliverableStatus;
  /** File or artifact name */
  deliverableName: string;
}
