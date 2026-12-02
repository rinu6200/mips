import type { ConfiguratorIpBadgeVariant } from '@/types/configurator/configuratorIpSoc';
import {
  ipSocCatalog,
  formRegistry,
  type ConfiguratorIpSocFormId,
  type FormRegistryEntry,
} from '@/data/formConfigurator/ipSocRegistry';

const CONFIGURATOR_IP_SOC_CATALOG = ipSocCatalog.map(
  ({ formId, ipId, displayName, codeName, badgeVariant }) => ({
    formId,
    ipId,
    displayLabel: displayName,
    backendType: codeName,
    badgeVariant,
  })
);

export {
  CONFIGURATOR_IP_SOC_CATALOG,
  formRegistry,
  type ConfiguratorIpSocFormId,
  type FormRegistryEntry,
};

function getCatalogByFormId(): Map<string, (typeof CONFIGURATOR_IP_SOC_CATALOG)[number]> {
  return new Map(CONFIGURATOR_IP_SOC_CATALOG.map((entry) => [entry.formId, entry]));
}

function getCatalogByDisplayLabel(): Map<string, (typeof CONFIGURATOR_IP_SOC_CATALOG)[number]> {
  return new Map(CONFIGURATOR_IP_SOC_CATALOG.map((entry) => [entry.displayLabel.toLowerCase(), entry]));
}

/** API `displayName` / `ipDisplayName` → local `formRegistry` key. */
export function formIdFromDisplayName(displayName: string): string | null {
  return getCatalogByDisplayLabel().get(displayName.trim().toLowerCase())?.formId ?? null;
}

function displayLabelFallback(raw: string): string {
  const fallback = raw.trim();
  if (!fallback.length) return '—';
  return fallback.charAt(0).toUpperCase() + fallback.slice(1).toLowerCase();
}

export function hasFormRegistryEntry(formId: string): boolean {
  return Object.prototype.hasOwnProperty.call(formRegistry, formId);
}

/** Badge variant for a catalog form id (e.g. My Configs IP/SoC column). */
export function ipSocBadgeVariantFromFormId(
  formId: ConfiguratorIpSocFormId | string
): ConfiguratorIpBadgeVariant {
  return getCatalogByFormId().get(formId.trim())?.badgeVariant ?? 'neutral';
}

/** Label + badge from API display name or form id. */
export function ipSocColumnBadgeDisplay(raw: string): {
  label: string;
  variant: ConfiguratorIpBadgeVariant;
} {
  const trimmed = raw.trim();
  const formId =
    formIdFromDisplayName(trimmed) ?? getCatalogByFormId().get(trimmed)?.formId ?? null;
  const label = formId
    ? /* istanbul ignore next */ (getCatalogByFormId().get(formId)?.displayLabel ?? trimmed)
    : displayLabelFallback(trimmed);
  return {
    label,
    variant: formId ? ipSocBadgeVariantFromFormId(formId) : 'neutral',
  };
}

/**
 * Form id → internal codename for IPDB/PPA and export `CodeName` only.
 * Do not use for configurator API traffic.
 */
export function ipSocBackendTypeFromFormId(formRouteIpId: string): string {
  const key = formRouteIpId.trim();
  if (!key) return key;
  return getCatalogByFormId().get(key)?.backendType ?? key;
}

/** Display label from form / route id. */
export function ipSocDisplayLabelFromFormId(formId: string): string {
  const entry = getCatalogByFormId().get(formId.trim());
  if (entry) return entry.displayLabel;
  return displayLabelFallback(formId);
}

/** Display label from form id or API display name. */
export function ipSocDisplayLabel(raw: string): string {
  const trimmed = raw.trim();
  const entry =
    getCatalogByFormId().get(trimmed) ?? getCatalogByDisplayLabel().get(trimmed.toLowerCase());
  return entry?.displayLabel ?? displayLabelFallback(trimmed);
}

/** Subtitle under config title, e.g. `I8500 Configuration`. */
export function configurationSubtitleFromFormId(formId: string): string {
  return `${ipSocDisplayLabelFromFormId(formId)} Configuration`;
}
