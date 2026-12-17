import { readConfiguratorProjectTitleFromSession } from '@/utils/configurator/projectSession';
import { getIpSocDisplayNameFromIpId } from '@/utils/configurator/ipSocLookup';
import { parseConfiguratorRoute } from '@/utils/configurator/route';
import { configuratorHubPath, configuratorProjectPath } from '@/utils/configurator/urls';
import type { ConfiguratorBreadcrumb, ConfiguratorHeaderConfig } from '@/types/configurator/configStudio/configuratorHeaderTypes';

export const UNTITLED_CONFIG_NAME = 'Untitled Config';

export const FORM_PREVIEW_ONLY_TOOLTIP =
  'Return to Configurator Studio to create savable configurations.';

const DEFAULT_CREATE_HREF = '/configurator/I8500';

const DEFAULT_HEADER_ACTION: Pick<
  ConfiguratorHeaderConfig,
  'createConfigHref' | 'createConfigLabel'
> = {
  createConfigHref: DEFAULT_CREATE_HREF,
  createConfigLabel: 'Create New Config',
};

export function formPreviewTitle(formId: string): string {
  return `${getIpSocDisplayNameFromIpId(formId)} Form Preview`;
}

function formPreviewHeaderConfig(
  baseCrumbs: ConfiguratorBreadcrumb[],
  formId: string
): ConfiguratorHeaderConfig {
  const formLabel = getIpSocDisplayNameFromIpId(formId);
  return {
    title: formPreviewTitle(formId),
    subtitle: null,
    titleEditable: false,
    breadcrumbs: [...baseCrumbs, { label: formLabel }],
    createConfigHref: null,
    showSaveAction: false,
    showPreviewOnlyBadge: true,
    previewOnlyTooltip: FORM_PREVIEW_ONLY_TOOLTIP,
  };
}

function studioHeaderConfig(
  baseCrumbs: ConfiguratorBreadcrumb[],
  projectId: string
): ConfiguratorHeaderConfig {
  const name = readConfiguratorProjectTitleFromSession(projectId) ?? 'Project';
  return {
    title: UNTITLED_CONFIG_NAME,
    subtitle: null,
    titleEditable: true,
    breadcrumbs: [
      ...baseCrumbs,
      { label: name, href: configuratorProjectPath(projectId) },
      { label: UNTITLED_CONFIG_NAME },
    ],
    createConfigHref: null,
    showSaveAction: true,
    saveActionLabel: 'Save',
  };
}

/** Atlas Portal / Config Studio, plus the logo when the page belongs to one. */
export function configuratorStudioCrumbs(logoId?: string | null): ConfiguratorBreadcrumb[] {
  const crumbs: ConfiguratorBreadcrumb[] = [
    { label: 'Atlas Portal', href: '/dashboard' },
    { label: 'Config Studio', href: '/configurator' },
  ];
  const logo = logoId?.trim();
  if (logo) crumbs.push({ label: logo, href: configuratorHubPath(logo) });
  return crumbs;
}

/** Route-based header defaults before any `setHeader` override from pages. */
export function defaultsForPath(
  pathname: string,
  searchParams: URLSearchParams | null
): ConfiguratorHeaderConfig {
  const route = parseConfiguratorRoute(pathname);

  const baseCrumbs = configuratorStudioCrumbs();

  const withAction = (
    title: string,
    breadcrumbs: ConfiguratorBreadcrumb[],
    showSaveAction = false,
    extras?: Partial<Pick<ConfiguratorHeaderConfig, 'subtitle' | 'titleEditable' | 'saveActionLabel'>>
  ): ConfiguratorHeaderConfig => ({
    title,
    breadcrumbs,
    ...DEFAULT_HEADER_ACTION,
    showSaveAction,
    subtitle: extras?.subtitle ?? null,
    titleEditable: extras?.titleEditable ?? false,
    saveActionLabel: extras?.saveActionLabel ?? 'Save',
  });

  switch (route.kind) {
    case 'hub':
      return withAction('Configurator Studio', baseCrumbs);
    case 'legacyRavenDrive':
      return formPreviewHeaderConfig(baseCrumbs, 'RavenDrive');
    case 'projectNew':
    case 'projectSaved':
      return studioHeaderConfig(baseCrumbs, route.projectId);
    case 'projectHub': {
      const name = readConfiguratorProjectTitleFromSession(route.projectId) ?? 'Loading...';
      return withAction(name, [...baseCrumbs, { label: name }]);
    }
    case 'legacyForm':
      return formPreviewHeaderConfig(baseCrumbs, route.formSegment);
    case 'unknown':
    default:
      return withAction('Configurator Studio', baseCrumbs);
  }
}

export function mergeConfig(
  pathname: string,
  searchParams: URLSearchParams | null,
  override: Partial<ConfiguratorHeaderConfig> | null
): ConfiguratorHeaderConfig {
  const defaults = defaultsForPath(pathname, searchParams);
  if (!override) return defaults;
  return {
    ...defaults,
    ...override,
    breadcrumbs: override.breadcrumbs ?? defaults.breadcrumbs,
  };
}
