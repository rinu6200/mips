import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';
import type {
  ConfiguratorProject,
  ConfiguratorProjectCardMeta,
  ConfiguratorProjectLastSavedConfig,
} from '@/types/configurator/configStudio/myProjectsTypes';

type ConfigAggregate = {
  configCount: number;
  lastActivityAt: string | null;
  lastSavedConfig: ConfiguratorProjectLastSavedConfig | null;
  ipSocs: Set<string>;
};

function projectDefaults(project: ConfiguratorProject): ConfiguratorProjectCardMeta {
  return {
    configCount: project.configurationCount ?? 0,
    lastActivityAt: project.updatedAt ?? null,
    lastSavedConfig: null,
    ipSocs: [],
    ownerDisplayName: project.ownerDisplayName ?? null,
  };
}

function toLastSavedConfig(config: ConfigurationRead): ConfiguratorProjectLastSavedConfig {
  return {
    id: config.configurationId,
    name: config.name,
    projectId: config.projectId,
  };
}

function timestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function aggregateConfigsByProject(configs: ConfigurationRead[]): Map<string, ConfigAggregate> {
  const byProject = new Map<string, ConfigAggregate>();

  for (const config of configs) {
    let agg = byProject.get(config.projectId);
    if (!agg) {
      agg = {
        configCount: 0,
        lastActivityAt: null,
        lastSavedConfig: null,
        ipSocs: new Set(),
      };
      byProject.set(config.projectId, agg);
    }

    agg.configCount += 1;

    const activity = config.updatedAt || null;
    if (activity && timestampMs(activity) >= timestampMs(agg.lastActivityAt)) {
      agg.lastActivityAt = activity;
      agg.lastSavedConfig = toLastSavedConfig(config);
    } else if (!agg.lastSavedConfig) {
      agg.lastSavedConfig = toLastSavedConfig(config);
    }

    const ipId = config.ipId?.trim();
    if (ipId) agg.ipSocs.add(ipId);
  }

  return byProject;
}

function toCardMeta(
  agg: ConfigAggregate,
  project?: ConfiguratorProject
): ConfiguratorProjectCardMeta {
  return {
    configCount: agg.configCount,
    lastActivityAt: agg.lastActivityAt ?? project?.updatedAt ?? null,
    lastSavedConfig: agg.lastSavedConfig,
    ipSocs: [...agg.ipSocs].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    ),
    ownerDisplayName: project?.ownerDisplayName ?? null,
  };
}

/** Build project card metadata from the project list and optional configuration list. */
export function buildProjectCardMeta(
  projects: ConfiguratorProject[],
  configs: ConfigurationRead[] | null
): Record<string, ConfiguratorProjectCardMeta> {
  if (configs == null) {
    return Object.fromEntries(projects.map((project) => [project.id, projectDefaults(project)]));
  }

  const aggregated = aggregateConfigsByProject(configs);
  const meta: Record<string, ConfiguratorProjectCardMeta> = {};

  for (const project of projects) {
    const agg = aggregated.get(project.id);
    meta[project.id] = agg
      ? toCardMeta(agg, project)
      : {
          configCount: 0,
          lastActivityAt: project.updatedAt ?? null,
          lastSavedConfig: null,
          ipSocs: [],
          ownerDisplayName: project.ownerDisplayName ?? null,
        };
  }

  for (const [projectId, agg] of aggregated) {
    if (meta[projectId]) continue;
    meta[projectId] = toCardMeta(agg);
  }

  return meta;
}
