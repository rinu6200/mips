export type ConfiguratorBreadcrumb = { label: string; href?: string };

/** Registered by studio shell; invoked when user triggers Save from header/footer. */
export type ConfiguratorSaveHandler = () => void | Promise<void>;

/** FormRenderer registers a handler to scroll and highlight a config section by index. */
export type ConfiguratorScrollToSectionFn = (sectionIndex: number) => void;

/** FormRenderer (or similar) builds POST/PATCH payload from the active form. */
export type ConfiguratorPersistPrepareFn = () => Promise<{
  ok: boolean;
  configData: Record<string, unknown>;
  formValues?: Record<string, unknown>;
  hasFormPayload?: boolean;
}>;

export type ConfiguratorPersistPrepareResult = {
  ok: boolean;
  configData: Record<string, unknown>;
  formValues?: Record<string, unknown>;
  hasFormPayload: boolean;
};

export interface ConfiguratorHeaderConfig {
  title: string;
  breadcrumbs: ConfiguratorBreadcrumb[];
  /** Second line under the title (e.g. `I8500 Configuration`), Figma-aligned. */
  subtitle?: string | null;
  /** Logo of the configuration or project currently open in the studio. */
  logoId?: string | null;
  /** Title is inline-editable (config name). */
  titleEditable?: boolean;
  /** `null` hides the primary action */
  createConfigHref: string | null;
  createConfigLabel?: string;
  /** Show a Save control in the section header (form / editor views). */
  showSaveAction?: boolean;
  /** When true, Save is non-interactive (e.g. legacy form preview). */
  saveActionDisabled?: boolean;
  /** Tooltip when `saveActionDisabled` (e.g. preview-only forms). */
  saveActionDisabledReason?: string | null;
  /** Primary persist action label in header + form (e.g. `Save` → footer `Save Configuration`). */
  saveActionLabel?: string;
  /**
   * When set, used as the full label for the save control (header + form footer),
   * e.g. "Save as..." instead of deriving from `saveActionLabel`.
   */
  saveActionButtonText?: string | null;
  /** When true, section header shows a skeleton instead of the config title (e.g. while GET configuration). */
  titleLoading?: boolean;
  /** When true, the Create New Config control is disabled (e.g. no projects on the hub). */
  createConfigDisabled?: boolean;
  /** Shown when `createConfigDisabled` (e.g. tooltip on hover). */
  createConfigDisabledReason?: string | null;
  /** Standalone form preview routes: show “Preview only” badge instead of create/save. */
  showPreviewOnlyBadge?: boolean;
  /** Tooltip on the preview-only badge. */
  previewOnlyTooltip?: string | null;
  /** When viewing a saved configuration, server fields for delete / ownership in the header menu. */
  studioSavedConfiguration?: {
    configurationId: string;
    status: string;
    releaseIpVersion?: number | null;
    authorEmail: string;
    authorDisplayName: string;
    createdAt: string;
    updatedAt: string;
    logoId?: string | null;
    ipDisplayName?: string | null;
  } | null;
}
