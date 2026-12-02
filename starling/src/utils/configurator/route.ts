import { isConfiguratorConfigIdSegment } from './configId';

export type ConfiguratorRoute =
  | { kind: 'hub' }
  | { kind: 'legacyRavenDrive' }
  | { kind: 'legacyForm'; formSegment: string }
  | { kind: 'projectHub'; projectId: string }
  | { kind: 'projectNew'; projectId: string }
  | { kind: 'projectSaved'; projectId: string; configId: string }
  | { kind: 'unknown' };

export function normalizeConfiguratorPathname(pathname: string): string {
  return pathname.replace(/\/$/, '') || '/';
}

/** Classify a configurator pathname (studio, project hub, saved config, legacy form routes). */
export function parseConfiguratorRoute(pathname: string): ConfiguratorRoute {
  const trimmed = normalizeConfiguratorPathname(pathname);

  if (trimmed === '/configurator') return { kind: 'hub' };
  if (trimmed === '/configurator/ravenDrive') return { kind: 'legacyRavenDrive' };

  const projectNewMatch = /^\/configurator\/project\/([^/]+)\/new$/.exec(trimmed);
  if (projectNewMatch) return { kind: 'projectNew', projectId: projectNewMatch[1] };

  const projectTwoSegment = /^\/configurator\/project\/([^/]+)\/([^/]+)$/.exec(trimmed);
  if (projectTwoSegment) {
    const [, projectId, segment] = projectTwoSegment;
    if (segment !== 'new' && isConfiguratorConfigIdSegment(segment)) {
      return { kind: 'projectSaved', projectId, configId: segment };
    }
  }

  const projectHubMatch = /^\/configurator\/project\/([^/]+)$/.exec(trimmed);
  if (projectHubMatch) return { kind: 'projectHub', projectId: projectHubMatch[1] };

  const legacyMatch = /^\/configurator\/([^/]+)$/.exec(trimmed);
  if (legacyMatch && legacyMatch[1] !== 'project') {
    return { kind: 'legacyForm', formSegment: legacyMatch[1] };
  }

  return { kind: 'unknown' };
}

export function savedProjectConfigFromRoute(
  route: ConfiguratorRoute
): { projectId: string; configId: string } | null {
  if (route.kind === 'projectSaved') {
    return { projectId: route.projectId, configId: route.configId };
  }
  return null;
}

/** Project id for studio header/actions (new or saved config under a project). */
export function projectIdForStudioRoute(route: ConfiguratorRoute): string | null {
  if (route.kind === 'projectNew' || route.kind === 'projectSaved') return route.projectId;
  return null;
}

export function projectIdFromConfiguratorRoute(route: ConfiguratorRoute): string | null {
  switch (route.kind) {
    case 'projectHub':
    case 'projectNew':
    case 'projectSaved':
      return route.projectId;
    default:
      return null;
  }
}

export function isStudioConfiguratorRoute(route: ConfiguratorRoute): boolean {
  return route.kind === 'projectNew' || route.kind === 'projectSaved';
}

/** `/configurator/[formId]` and `/configurator/ravenDrive` — read-only form previews. */
export function isFormPreviewRoute(route: ConfiguratorRoute): boolean {
  return route.kind === 'legacyForm' || route.kind === 'legacyRavenDrive';
}
