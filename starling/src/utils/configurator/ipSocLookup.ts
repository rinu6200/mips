import type { ConfiguratorIpBadgeVariant } from '@/types/configurator/configuratorIpSoc';
import type { IpSocModule } from '@/data/formConfigurator/ipSocPlugin';
import {
  ipSocCatalog,
  formRegistry,
  CONIGURATOR_PRODUCTS_METADATA,
  type ConfiguratorIpSocFormId,
  type FormRegistryEntry,
} from '@/data/formConfigurator/ipSocRegistry';

export {
  ipSocCatalog,
  formRegistry,
  type ConfiguratorIpSocFormId,
  type FormRegistryEntry,
};

type CatalogEntry = (typeof ipSocCatalog)[number];

const CATALOG_BY_IP_ID = new Map<string, CatalogEntry>(
  ipSocCatalog.map((entry) => [entry.ipId, entry])
);

function catalogEntryByIpId(ipId: string): CatalogEntry | undefined {
  return CATALOG_BY_IP_ID.get(ipId.trim());
}

export function getFormIdFromIpId(ipId: string): string | null {
  return catalogEntryByIpId(ipId)?.formId ?? null;
}

export function hasFormConfiguratorModule(formId: string): boolean {
  return Object.prototype.hasOwnProperty.call(formRegistry, formId);
}

export function isSocConfigurator(formId: string): boolean {
  const plugin = CONIGURATOR_PRODUCTS_METADATA.find((entry) => entry.formId === formId.trim());
  return plugin?.configuratorType === 'soc';
}


export function isSupportedConfigurator(formId: string): boolean {
  return hasFormConfiguratorModule(formId) || isSocConfigurator(formId);
}

export function getFormModule(formId: string): IpSocModule | undefined {
  return CONIGURATOR_PRODUCTS_METADATA.find((module) => module.formId === formId.trim());
}

export function getCodeNameFromIpId(ipId: string): string {
  return catalogEntryByIpId(ipId)?.codeName ?? ipId;
}

/** Display name from `ipId`, with optional  fallback label. */
export function getIpSocDisplayNameFromIpId(ipId: string): string {
  return catalogEntryByIpId(ipId)?.displayName ?? ipId;
}

/** Label + badge variant for My Configs (display name + colors from `ipId`). */
export function getIpSocBadgeFromIpId(ipId: string): {
  label: string;
  variant: ConfiguratorIpBadgeVariant;
} {
  const entry = catalogEntryByIpId(ipId);
  return {
    label: getIpSocDisplayNameFromIpId(ipId),
    variant: entry ? entry.badgeVariant : 'neutral',
  };
}
