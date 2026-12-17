import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';
import type { MyConfigRow, MyConfigStatus } from '@/types/configurator/configStudio/myConfigsTypes';
import { getIpSocDisplayNameFromIpId } from './ipSocLookup';

/** Map API `status` string to table badge column. */
export function configurationStatusToMyConfigStatus(raw: string): MyConfigStatus {
  const v = String(raw || '').toLowerCase();
  if (v.includes('draft')) return 'Draft';
  if (v.includes('request')) return 'Requested';
  if (v.includes('complete')) return 'Complete';
  return 'N/A';
}

/**
 * Build a `MyConfigRow` from a `ConfigurationRead`.
 * `projectDisplayName` is the resolved project title for the Project column (hub: from project list; project page: current project name or snapshot).
 */
export function mapConfigurationReadToMyConfigRow(
  c: ConfigurationRead,
  projectDisplayName: string
): MyConfigRow {
  return {
    id: c.configurationId,
    project: projectDisplayName,
    projectId: c.projectId,
    logoId: c.logoId,
    ipId: c.ipId,
    ipDisplayName: c.ipDisplayName ?? getIpSocDisplayNameFromIpId(c.ipId),
    configName: c.name,
    author: c.authorDisplayName,
    authorEmail: c.authorEmail,
    backendStatus: c.status,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    lastSaved: c.updatedAt,
    status: configurationStatusToMyConfigStatus(c.status),
  };
}
