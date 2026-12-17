import {
  parseConfiguratorRoute,
  projectIdFromConfiguratorRoute,
  savedProjectConfigFromRoute,
} from '@/utils/configurator/route';

/** Config Studio home. `logoId` keeps the landing-page customer filter in the address. */
export function configuratorHubPath(logoId?: string | null): string {
  const logo = logoId?.trim();
  if (!logo) return '/configurator';
  return `/configurator?customer=${encodeURIComponent(logo)}`;
}

/** Path to the configurator project hub for a given project id. */
export function configuratorProjectPath(projectId: string): string {
  return `/configurator/project/${projectId}`;
}

/** Persisted config under a project (`configId` is a UUID`). */
export function configuratorProjectConfigPath(projectId: string, configId: string): string {
  return `/configurator/project/${encodeURIComponent(projectId)}/${encodeURIComponent(configId)}`;
}

/** Saved config URL. Omits `tab` when missing or `ip-config`. */
export function configuratorProjectConfigUrl(
  projectId: string,
  configId: string,
  tab?: string | null
): string {
  const path = configuratorProjectConfigPath(projectId, configId);
  if (!tab || tab === 'ip-config') return path;
  return `${path}?tab=${encodeURIComponent(tab)}`;
}

const EMBED_NEW_CONFIG_PATH = '/embed/configurator/new';

/** Keeps `theme` on in-iframe navigations so a reload still paints the host theme. */
function withEmbedTheme(path: string): string {
  if (typeof document === 'undefined') return path;
  const theme = document.documentElement.classList.contains('dark')
    ? 'dark'
    : document.documentElement.classList.contains('light')
      ? 'light'
      : null;
  if (!theme) return path;
  const [pathname, search = ''] = path.split('?');
  const params = new URLSearchParams(search);
  params.set('theme', theme);
  return `${pathname}?${params.toString()}`;
}

/** Atlas Explorer iframe URL for a persisted config UUID. */
export function configuratorEmbedConfigUrl(configId: string): string {
  return withEmbedTheme(`/embed/configurator/${encodeURIComponent(configId)}`);
}

/** Embed entry that opens the create-config dialog. */
export function configuratorEmbedNewConfigPath(): string {
  return withEmbedTheme(EMBED_NEW_CONFIG_PATH);
}

/**
 * Unsaved embed editor. `id` is the opaque IP id (for example `ip2401`).
 */
export function configuratorEmbedNewConfigUrl(
  projectId: string,
  ipId: string,
  options?: { name?: string }
): string {
  const q = new URLSearchParams({
    projectId: projectId.trim(),
    id: ipId.trim(),
  });
  const trimmedName = options?.name?.trim();
  if (trimmedName) q.set('name', trimmedName);
  return withEmbedTheme(`${EMBED_NEW_CONFIG_PATH}?${q.toString()}`);
}

/**
 * New-config flow: opaque `ipId` in the `id` query param.
 * Example: `/configurator/project/<projectId>/new?id=ip2401`
 */
export function configuratorNewConfigPath(
  projectId: string,
  ipId: string,
  options?: { name?: string }
): string {
  const q = new URLSearchParams({ id: ipId.trim() });
  const trimmedName = options?.name?.trim();
  if (trimmedName) q.set('name', trimmedName);
  return `/configurator/project/${encodeURIComponent(projectId)}/new?${q.toString()}`;
}

/** Header + breadcrumb label for the new-config route, e.g. `New I8500 Config`. */
export function newConfigFormTitle(ipId: string | undefined): string {
  const trimmed = ipId?.trim();
  return trimmed ? `New ${trimmed} Config` : 'New config';
}

/** Project id from project hub, new-config path, or saved-config path, or `null`. */
export function parseConfiguratorProjectIdFromPathname(pathname: string): string | null {
  return projectIdFromConfiguratorRoute(parseConfiguratorRoute(pathname));
}

/** `projectId` + UUID `configId` when pathname is `/configurator/project/.../...`, else `null`. */
export function parseConfiguratorProjectAndConfigFromPathname(
  pathname: string
): { projectId: string; configId: string } | null {
  return savedProjectConfigFromRoute(parseConfiguratorRoute(pathname));
}

/** Path to the config form for a given IP/SoC segment. */
export function configuratorFormPath(ipSoc: string): string {
  if (ipSoc === 'RavenDrive') {
    return '/configurator/ravenDrive';
  }
  return `/configurator/${encodeURIComponent(ipSoc)}`;
}
