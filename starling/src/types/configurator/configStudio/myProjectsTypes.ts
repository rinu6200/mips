export const CONFIGURATOR_PROJECT_COLORS = ['orange', 'blue', 'teal', 'violet', 'rose'] as const;
export type ConfiguratorProjectColorTag = (typeof CONFIGURATOR_PROJECT_COLORS)[number];

export interface ConfiguratorProject {
  id: string;
  /** Logo name this project belongs to. */
  logoId: string;
  title: string;
  description?: string;
  /** Accent for project initials; omit or use `orange` for default brand orange */
  colorTag?: ConfiguratorProjectColorTag;
  /** Config count from API when present; may be overridden by live config list. */
  configurationCount?: number;
  /** ISO timestamp for last project update (API). */
  updatedAt?: string;
  /** ISO timestamp for project creation (API). */
  createdAt?: string;
  /** Project owner display name when known. */
  ownerDisplayName?: string;
}

/** Most recently updated config for a project card. */
export interface ConfiguratorProjectLastSavedConfig {
  id: string;
  name: string;
  projectId: string;
}

/** Aggregated signals shown on My Projects cards (from configs + project API). */
export interface ConfiguratorProjectCardMeta {
  configCount: number;
  /** Latest config `lastSaved` / `updatedAt`, else project `updatedAt`. */
  lastActivityAt: string | null;
  /** Most recently updated config in the project, when known. */
  lastSavedConfig: ConfiguratorProjectLastSavedConfig | null;
  /** Distinct IP/SoC labels present in the project's configs. */
  ipSocs: string[];
  ownerDisplayName?: string | null;
}
