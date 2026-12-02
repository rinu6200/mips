import type { IpFamilyPpaConfig } from '@/types/configurator/ppa/ppaApiSchemas';
import type { MyConfigRow } from '@/types/configurator/configStudio/myConfigsTypes';
import { getIpSocDisplayNameFromIpId } from '@/utils/configurator/ipSocLookup';

function libraryUpdatedAt(config: IpFamilyPpaConfig): string {
  return config.last_updated || config.updated_at || config.ppa_generated_at || '';
}

export function mapIpFamilyConfigToMyConfigRow(
  config: IpFamilyPpaConfig,
  familyIp: string
): MyConfigRow {
  const ipId = config.ip?.trim() || familyIp;
  const updated = libraryUpdatedAt(config);
  return {
    id: config.config_id,
    project: 'PPA Library',
    projectId: '',
    ipId,
    ipDisplayName: getIpSocDisplayNameFromIpId(ipId),
    configName: config.display_name,
    author: 'PPA Library',
    lastSaved: updated,
    updatedAt: updated || null,
    status: 'N/A',
  };
}
