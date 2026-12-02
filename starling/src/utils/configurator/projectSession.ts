/** Session cache for project titles (e.g. after navigation) until the next project fetch. */
const PREFIX = 'starling:configuratorProject:';

export function rememberConfiguratorProjectInSession(projectId: string, title: string): void {
  /* istanbul ignore next */
  if (typeof sessionStorage === 'undefined') return;
  sessionStorage.setItem(`${PREFIX}${projectId}`, JSON.stringify({ title }));
}

export function readConfiguratorProjectTitleFromSession(projectId: string): string | null {
  /* istanbul ignore next */
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${PREFIX}${projectId}`);
    if (!raw) return null;
    const data = JSON.parse(raw) as { title?: string };
    return typeof data.title === 'string' ? data.title : null;
  } catch {
    return null;
  }
}
