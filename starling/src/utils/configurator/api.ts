import { API_ENDPOINTS } from '@/config/api';
import { getConfiguratorAccessToken } from '@/utils/configurator/embedAuth';
import type {
  ConfigurationCreateRequest,
  ConfigurationDuplicateRequest,
  ConfigurationListResponse,
  ConfigurationRead,
  ConfigurationUpdateRequest,
  IpAccessResponse,
  ProjectDetailResponse,
  ProjectListResponse,
  ProjectRead,
} from '@/types/configurator/configuratorApiSchemas';
import { parseFastApiErrorDetail } from '@/utils/parseApiError';

export { parseFastApiErrorDetail as parseConfiguratorApiErrorDetail } from '@/utils/parseApiError';

function configuratorError(data: unknown, fallback: string, status: number): Error {
  const detail = parseFastApiErrorDetail(data);
  return new Error(`${detail || fallback} (${status})`);
}

function configuratorListUrl(url: string, logoIds?: string[]): string {
  const ids = (logoIds ?? []).map((id) => id.trim()).filter(Boolean);
  if (ids.length === 0) return url;
  const params = new URLSearchParams();
  ids.forEach((id) => params.append('logoIds', id));
  return `${url}?${params.toString()}`;
}

function configuratorFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');
  const token = getConfiguratorAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(url, { ...init, credentials: 'omit', headers });
  }
  return fetch(url, { ...init, credentials: 'include', headers });
}

/** GET /api/configurator/projects. Omit `logoIds` to return every membership. */
export async function fetchConfiguratorProjects(logoIds?: string[]): Promise<ProjectRead[]> {
  const response = await configuratorFetch(
    configuratorListUrl(API_ENDPOINTS.CONFIGURATOR_PROJECTS, logoIds),
    { method: 'GET' }
  );

  const data = (await response.json().catch(() => null)) as ProjectListResponse | null;

  if (!response.ok) {
    throw configuratorError(data, 'Failed to load projects', response.status);
  }

  return data?.projects ?? [];
}

/** POST /api/configurator/projects */
export async function createConfiguratorProject(body: {
  logoId: string;
  name: string;
  description?: string;
  color?: string;
}): Promise<ProjectRead> {
  const logoId = body.logoId.trim();
  if (!logoId) throw new Error('Select a customer.');
  const response = await configuratorFetch(API_ENDPOINTS.CONFIGURATOR_PROJECTS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      logoId,
      name: body.name,
      ...(body.description ? { description: body.description } : {}),
      ...(body.color ? { color: body.color } : {}),
    }),
  });

  const data = (await response.json().catch(() => null)) as ProjectRead | null;

  if (!response.ok) {
    throw configuratorError(data, 'Failed to create project', response.status);
  }

  if (!data?.projectId || !data?.name) {
    throw new Error('Project created, but response was missing required fields.');
  }

  return data;
}

/** GET /api/configurator/configurations. Omit `logoIds` to return every membership. */
export async function fetchConfiguratorConfigurations(logoIds?: string[]): Promise<ConfigurationRead[]> {
  const response = await configuratorFetch(
    configuratorListUrl(API_ENDPOINTS.CONFIGURATOR_CONFIGURATIONS, logoIds),
    { method: 'GET' }
  );

  const data = (await response.json().catch(() => null)) as ConfigurationListResponse | null;

  if (!response.ok) {
    throw configuratorError(data, 'Failed to load configs', response.status);
  }

  return data?.configurations ?? [];
}

/** GET /api/configurator/ip-access */
export async function fetchIpAccess(): Promise<IpAccessResponse> {
  const response = await configuratorFetch(API_ENDPOINTS.CONFIGURATOR_IP_ACCESS, {
    method: 'GET',
  });
  const data = (await response.json().catch(() => null)) as IpAccessResponse | null;
  if (!response.ok || !data) {
    throw configuratorError(data, 'Failed to load IP access', response.status);
  }
  return data;
}

/**
 * POST /api/configurator/configurations — creates a draft configuration.
 * `configData` should be the persisted JSON object from the form exporter (`buildConfig`), not the download string.
 */
export async function createNewConfig(
  body: ConfigurationCreateRequest
): Promise<ConfigurationRead> {
  const response = await configuratorFetch(API_ENDPOINTS.CONFIGURATOR_CONFIGURATIONS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = (await response.json().catch(() => null)) as ConfigurationRead | null;

  if (!response.ok) {
    throw configuratorError(data, 'Failed to create configuration', response.status);
  }

  if (!data?.configurationId) {
    throw new Error('Create succeeded but response was missing configurationId');
  }

  return data;
}

/** GET /api/configurator/configurations/{configurationId} */
export async function getConfiguration(configurationId: string): Promise<ConfigurationRead> {
  const response = await configuratorFetch(API_ENDPOINTS.CONFIGURATOR_CONFIGURATION(configurationId), {
    method: 'GET',
  });

  const data = (await response.json().catch(() => null)) as ConfigurationRead | null;

  if (!response.ok) {
    throw configuratorError(data, 'Failed to load configuration', response.status);
  }

  if (!data?.configurationId) {
    throw new Error('Configuration response was missing configurationId');
  }

  return data;
}

/** POST /api/configurator/configurations/{configurationId}/duplicate */
export async function duplicateConfiguration(
  configurationId: string,
  body: ConfigurationDuplicateRequest
): Promise<ConfigurationRead> {
  const response = await configuratorFetch(
    API_ENDPOINTS.CONFIGURATOR_CONFIGURATION_DUPLICATE(configurationId),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );

  const data = (await response.json().catch(() => null)) as ConfigurationRead | null;

  if (!response.ok) {
    throw configuratorError(data, 'Failed to duplicate configuration', response.status);
  }

  if (!data?.configurationId) {
    throw new Error('Duplicate succeeded but response was missing configurationId');
  }

  return data;
}

/** DELETE /api/configurator/configurations/{configurationId} */
export async function deleteConfiguration(configurationId: string): Promise<void> {
  const response = await configuratorFetch(API_ENDPOINTS.CONFIGURATOR_CONFIGURATION(configurationId), {
    method: 'DELETE',
  });

  if (response.status === 204 || response.status === 200) {
    return;
  }

  const data = (await response.json().catch(() => null)) as unknown;
  throw configuratorError(data, 'Failed to delete configuration', response.status);
}

/**
 * PATCH /api/configurator/configurations/{configurationId}
 * Body matches OpenAPI `ConfigurationUpdateRequest`: optional `name`, optional `configData` only (`additionalProperties: false`).
 * Response: `ConfigurationRead`. Author-only per API.
 */
export async function updateConfiguration(
  configurationId: string,
  body: ConfigurationUpdateRequest
): Promise<ConfigurationRead> {
  const response = await configuratorFetch(API_ENDPOINTS.CONFIGURATOR_CONFIGURATION(configurationId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = (await response.json().catch(() => null)) as ConfigurationRead | null;

  if (!response.ok) {
    throw configuratorError(data, 'Failed to update configuration', response.status);
  }

  if (!data?.configurationId) {
    throw new Error('Update succeeded but response was missing configurationId');
  }

  return data;
}

/** GET /api/configurator/projects/{projectId} — project detail including configurations list. */
export async function fetchConfiguratorProjectDetail(
  projectId: string
): Promise<ProjectDetailResponse> {
  const response = await configuratorFetch(API_ENDPOINTS.CONFIGURATOR_PROJECT(projectId), {
    method: 'GET',
  });

  const data = (await response.json().catch(() => null)) as ProjectDetailResponse | null;

  if (!response.ok) {
    throw configuratorError(data, 'Failed to load project', response.status);
  }

  if (!data?.project?.projectId) {
    throw new Error('Project response was missing required fields.');
  }

  return data;
}
