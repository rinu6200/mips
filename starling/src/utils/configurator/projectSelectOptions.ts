import {
  fetchConfiguratorProjectDetail,
  fetchConfiguratorProjects,
} from '@/utils/configurator/api';
import { readConfiguratorProjectTitleFromSession } from './projectSession';

export type ProjectIdNameOption = { value: string; label: string; logoId: string };

/**
 * If `projectId` is missing from `options`, fetch the project or fall back to session / placeholder label.
 */
export async function ensureProjectOptionInList(
  options: ProjectIdNameOption[],
  projectId: string
): Promise<ProjectIdNameOption[]> {
  if (!projectId || options.some((o) => o.value === projectId)) return options;
  try {
    const data = await fetchConfiguratorProjectDetail(projectId);
    if (data.project.projectId && data.project.name) {
      const extra = {
        value: data.project.projectId,
        label: data.project.name,
        logoId: data.project.logoId,
      };
      return [...options, extra].sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
      );
    }
  } catch {
    /* fall through */
  }
  const label =
    readConfiguratorProjectTitleFromSession(projectId) ?? `Project ${projectId.slice(0, 8)}…`;
  const extra = { value: projectId, label, logoId: '' };
  return [...options, extra].sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
  );
}

/**
 * GET all projects as sorted `{ value, label }` options, optionally ensuring a specific id is present.
 */
export async function loadConfiguratorProjectSelectOptions(params?: {
  ensureProjectId?: string | null;
}): Promise<{ options: ProjectIdNameOption[]; error: string | null }> {
  const ensureId = params?.ensureProjectId?.trim() || null;

  try {
    const apiProjects = await fetchConfiguratorProjects();
    let opts = apiProjects
      .map((p) => ({ value: p.projectId, label: p.name, logoId: p.logoId }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));

    if (ensureId) {
      opts = await ensureProjectOptionInList(opts, ensureId);
    }

    return { options: opts, error: null };
  } catch (err: unknown) {
    return {
      options: [],
      error: err instanceof Error ? err.message : 'Failed to load projects',
    };
  }
}
