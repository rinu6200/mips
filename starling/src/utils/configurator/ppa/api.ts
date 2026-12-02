import type {
  ConfigPpaRequest,
  ConfigPpaResponse,
  IpFamilyPpaConfig,
  PpaHierarchyResponse,
  PpaNodesResponse,
  TechNodeInput,
} from '@/types/configurator/ppa/ppaApiSchemas';
import { parseFastApiErrorDetail } from '@/utils/parseApiError';

const IPDB_API_BASE_URL =
  process.env.NEXT_PUBLIC_IPDB_API_URL ||
  'https://api.ipdb.starling.mips.com';

const IPDB_ENDPOINTS = {
  PPA_QUERY: `${IPDB_API_BASE_URL}/ppa/query`,
  PPA_CONFIG: (configId: string) =>
    `${IPDB_API_BASE_URL}/ppa/${encodeURIComponent(configId)}`,
  PPA_TRANSLATE: (configId: string, targetNode: string) =>
    `${IPDB_API_BASE_URL}/ppa/${encodeURIComponent(configId)}/translate/${encodeURIComponent(targetNode)}`,
  PPA_IP_FAMILY: (ip: string) =>
    `${IPDB_API_BASE_URL}/ppa/ipdb/${encodeURIComponent(ip)}`,
  PPA_NODES: (configId: string) =>
    `${IPDB_API_BASE_URL}/ppa/${encodeURIComponent(configId)}/nodes`,
  PPA_HIERARCHY: (configId: string) =>
    `${IPDB_API_BASE_URL}/ppa/${encodeURIComponent(configId)}/hierarchy`,
  IPDB_CONFIG_PARAMS: (configId: string) =>
    `${IPDB_API_BASE_URL}/ipdb/config/${encodeURIComponent(configId)}/params`,
};

export const PPA_QUERY_NOT_FOUND_MESSAGE =
  'No PPA data found for this configuration';

export class PpaQueryNotFoundError extends Error {
  constructor() {
    super(PPA_QUERY_NOT_FOUND_MESSAGE);
    this.name = 'PpaQueryNotFoundError';
  }
}

async function readJson<T>(response: Response): Promise<T | null> {
  return (await response.json().catch(() => null)) as T | null;
}

/** Direct IPDB request with a user-delegated PPA token. Starling cookies are not used. */
async function ipdbFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        ...init?.headers,
      },
    });
  } catch (error) {
    if (error instanceof TypeError) throw new Error('Unable to reach the PPA service.');
    throw error;
  }
}

/** Map studio configuration status to IPDB `config_status` (e.g. `DRAFT`). */
function toPpaConfigStatus(status: string | null | undefined): string | null {
  const trimmed = status?.trim();
  if (!trimmed) return null;
  return trimmed.toUpperCase();
}

/**
 * POST /ppa/query — flat PPA analytics for an IP config.
 */
export async function queryPpa(
  body: ConfigPpaRequest,
  accessToken: string
): Promise<ConfigPpaResponse> {
  const response = await ipdbFetch(IPDB_ENDPOINTS.PPA_QUERY, accessToken, {
    method: 'POST',
    body: JSON.stringify(body),
  });

  const data = await readJson<ConfigPpaResponse>(response);

  if (response.status === 404) {
    throw new PpaQueryNotFoundError();
  }

  if (!response.ok) {
    throw new Error(parseFastApiErrorDetail(data) || `PPA query failed (${response.status})`);
  }

  if (!data) {
    throw new Error('PPA query returned an invalid response');
  }

  return data;
}

/** Match `source_node` name to an entry in `available_nodes`, else `null`. */
export function resolveSourceTechNode(nodes: PpaNodesResponse): TechNodeInput | null {
  const match = nodes.available_nodes.find((node) => node.name === nodes.source_node);
  if (!match) return null;
  return { name: match.name, timing: match.timing ?? null, power: match.power ?? null };
}

/** GET /ppa/{config_id}/nodes — source + translatable tech nodes for an IPDB config. */
export async function getPpaAvailableNodes(
  ipdbConfigId: string,
  accessToken: string
): Promise<PpaNodesResponse> {
  const response = await ipdbFetch(IPDB_ENDPOINTS.PPA_NODES(ipdbConfigId), accessToken, {
    method: 'GET',
  });

  const data = await readJson<PpaNodesResponse>(response);

  if (!response.ok) {
    throw new Error(parseFastApiErrorDetail(data) || `Failed to load tech nodes (${response.status})`);
  }

  if (
    !data?.config_id ||
    typeof data.source_node !== 'string' ||
    !Array.isArray(data.available_nodes)
  ) {
    throw new Error('Tech nodes response was invalid');
  }

  return data;
}

/** GET /ppa/{config_id}/hierarchy — module tree with per-node PPA data. */
export async function getPpaHierarchy(
  configId: string,
  accessToken: string
): Promise<PpaHierarchyResponse> {
  const response = await ipdbFetch(IPDB_ENDPOINTS.PPA_HIERARCHY(configId), accessToken, {
    method: 'GET',
  });

  const data = await readJson<PpaHierarchyResponse>(response);

  if (!response.ok) {
    throw new Error(parseFastApiErrorDetail(data) || `Failed to load PPA hierarchy (${response.status})`);
  }

  if (
    !data?.config_id ||
    typeof data.display_name !== 'string' ||
    !Array.isArray(data.children)
  ) {
    throw new Error('PPA hierarchy response was invalid');
  }

  return data;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function pickString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function parseIpFamilyConfig(raw: unknown, fallbackIp: string): IpFamilyPpaConfig | null {
  const record = asRecord(raw);
  if (!record) return null;
  const configId = pickString(record.config_id, record.ipdb_config_id, record.id);
  const displayName = pickString(record.display_name, record.name);
  if (!configId || !displayName) return null;
  return {
    config_id: configId,
    display_name: displayName,
    ip: pickString(record.ip, record.ip_type, fallbackIp),
    updated_at: pickString(record.updated_at),
    last_updated: pickString(record.last_updated),
    ppa_generated_at: pickString(record.ppa_generated_at),
  };
}

function parseIpFamilyConfigs(raw: unknown, fallbackIp: string): IpFamilyPpaConfig[] {
  const record = asRecord(raw);
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(record?.configs)
      ? record.configs
      : Array.isArray(record?.configurations)
        ? record.configurations
        : Array.isArray(record?.items)
          ? record.items
          : [];
  const parsed: IpFamilyPpaConfig[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const config = parseIpFamilyConfig(item, fallbackIp);
    if (!config || seen.has(config.config_id)) continue;
    seen.add(config.config_id);
    parsed.push(config);
  }
  return parsed;
}

/** GET /ppa/ipdb/{ip} — PPA library configs for one IP family. */
export async function getPpaConfigsByIp(
  ip: string,
  accessToken: string
): Promise<IpFamilyPpaConfig[]> {
  const response = await ipdbFetch(IPDB_ENDPOINTS.PPA_IP_FAMILY(ip), accessToken, {
    method: 'GET',
  });

  const data = await readJson<unknown>(response);

  if (!response.ok) {
    throw new Error(
      parseFastApiErrorDetail(data) || `Failed to load PPA library configs (${response.status})`
    );
  }

  return parseIpFamilyConfigs(data, ip);
}

/** GET /ipdb/config/{config_id}/params — design parameters for an IPDB library config. */
export async function getIpdbConfigParams(
  configId: string,
  accessToken: string
): Promise<Record<string, unknown>> {
  const response = await ipdbFetch(IPDB_ENDPOINTS.IPDB_CONFIG_PARAMS(configId), accessToken, {
    method: 'GET',
  });

  const data = await readJson<unknown>(response);

  if (!response.ok) {
    throw new Error(
      parseFastApiErrorDetail(data) || `Failed to load design parameters (${response.status})`
    );
  }

  const record = asRecord(data);
  if (!record) {
    throw new Error('Design parameters response was invalid');
  }

  return record;
}

/** GET /ppa/{config_id} — stored PPA metrics for an IPDB library config. */
export async function getPpaConfig(
  configId: string,
  accessToken: string
): Promise<ConfigPpaResponse> {
  const response = await ipdbFetch(IPDB_ENDPOINTS.PPA_CONFIG(configId), accessToken, {
    method: 'GET',
  });
  const data = await readJson<ConfigPpaResponse>(response);

  if (response.status === 404) {
    throw new PpaQueryNotFoundError();
  }

  if (!response.ok) {
    throw new Error(parseFastApiErrorDetail(data) || `Failed to load PPA config (${response.status})`);
  }

  if (!data) {
    throw new Error('PPA config returned an invalid response');
  }

  return data;
}

/** GET /ppa/{config_id}/translate/{target_node} — PPA metrics for a selected tech node. */
export async function translatePpa(
  configId: string,
  targetNode: string,
  accessToken: string
): Promise<ConfigPpaResponse> {
  const response = await ipdbFetch(IPDB_ENDPOINTS.PPA_TRANSLATE(configId, targetNode), accessToken, {
    method: 'GET',
  });
  const data = await readJson<ConfigPpaResponse>(response);

  if (response.status === 404) {
    throw new PpaQueryNotFoundError();
  }

  if (!response.ok) {
    throw new Error(
      parseFastApiErrorDetail(data) || `Failed to translate PPA to ${targetNode} (${response.status})`
    );
  }

  if (!data) {
    throw new Error('PPA translate returned an invalid response');
  }

  return data;
}

export function buildPpaQueryRequest(input: {
  ip: string;
  configId: string;
  config: Record<string, unknown>;
  configUpdatedAt?: string | null;
  configStatus?: string | null;
}): ConfigPpaRequest {
  const body: ConfigPpaRequest = {
    ip: input.ip,
    config_id: input.configId,
    config: input.config,
  };

  if (input.configUpdatedAt?.trim()) {
    body.config_updated_at = input.configUpdatedAt.trim();
  }
  const configStatus = toPpaConfigStatus(input.configStatus);
  if (configStatus) {
    body.config_status = configStatus;
  }

  return body;
}
