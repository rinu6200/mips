import type { ProjectRead } from '@/types/configurator/configuratorApiSchemas';
import {
  CONFIGURATOR_PROJECT_COLORS,
  type ConfiguratorProject,
  type ConfiguratorProjectColorTag,
} from '@/types/configurator/configStudio/myProjectsTypes';

export function asConfiguratorProjectColorTag(
  value: unknown
): ConfiguratorProjectColorTag | undefined {
  return typeof value === 'string' &&
    (CONFIGURATOR_PROJECT_COLORS as readonly string[]).includes(value)
    ? (value as ConfiguratorProjectColorTag)
    : undefined;
}

export function mapProjectReadToConfiguratorProject(p: ProjectRead): ConfiguratorProject {
  return {
    id: p.projectId,
    logoId: p.logoId,
    title: p.name,
    ...(p.description ? { description: p.description } : {}),
    ...(p.color ? { colorTag: asConfiguratorProjectColorTag(p.color) } : {}),
    ...(typeof p.configurationCount === 'number'
      ? { configurationCount: p.configurationCount }
      : {}),
    ...(p.updatedAt ? { updatedAt: p.updatedAt } : {}),
    ...(p.createdAt ? { createdAt: p.createdAt } : {}),
    ...(p.ownerDisplayName?.trim()
      ? { ownerDisplayName: p.ownerDisplayName.trim() }
      : {}),
  };
}
