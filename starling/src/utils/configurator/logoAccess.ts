import type { IpAccessResponse, IpTypeSummary } from '@/types/configurator/configuratorApiSchemas';

export type LogoSummary = { logoId: string; logoName: string };

export function listLogos(access: IpAccessResponse): LogoSummary[] {
  return Object.values(access.allowedIpTypesByLogo ?? {})
    .map((entry) => ({
      logoId: entry.logoId,
      logoName: entry.logoName || entry.logoId,
    }))
    .sort((a, b) => a.logoName.localeCompare(b.logoName, undefined, { sensitivity: 'base' }));
}

export function ipsForLogo(access: IpAccessResponse, logoId: string): IpTypeSummary[] {
  return access.allowedIpTypesByLogo?.[logoId]?.allowedIpTypes ?? [];
}

export function ipGrantedByAnyLogo(access: IpAccessResponse, ipId: string): boolean {
  const target = ipId.trim();
  if (!target) return false;
  return Object.values(access.allowedIpTypesByLogo ?? {}).some((entry) =>
    (entry.allowedIpTypes ?? []).some((ip) => ip.ipId === target)
  );
}

/** Distinct IP types across every logo. Same `ipId` on two logos is kept once. */
export function allAllowedIpTypes(access: IpAccessResponse): IpTypeSummary[] {
  const byId = new Map<string, IpTypeSummary>();
  for (const entry of Object.values(access.allowedIpTypesByLogo ?? {})) {
    for (const ip of entry.allowedIpTypes ?? []) {
      if (ip.ipId && !byId.has(ip.ipId)) byId.set(ip.ipId, ip);
    }
  }
  return [...byId.values()];
}
