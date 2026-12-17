/**
 * Shapes aligned with the FastAPI OpenAPI schemas for `/api/configurator/*`.
 */

export interface IpTypeSummary {
  ipId: string;
  displayName: string;
}

/** IP types granted for one logo. `logoId` and `logoName` are the same case-sensitive logo name. */
export interface LogoIpAccess {
  logoId: string;
  logoName: string;
  allowedIpTypes: IpTypeSummary[];
}

/** GET /api/configurator/ip-access */
export interface IpAccessResponse {
  allowedIpTypesByLogo: Record<string, LogoIpAccess>;
  entraGroupDisplayNames: string[];
}

export interface ProjectRead {
  projectId: string;
  logoId: string;
  name: string;
  description?: string | null;
  color?: string | null;
  ownerUserId: string;
  ownerEmail: string;
  ownerDisplayName: string;
  configurationCount?: number;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  updatedByUserId: string;
}

export interface ProjectDetailResponse {
  project: ProjectRead;
  configurations: ConfigurationRead[];
}

export interface ProjectListResponse {
  projects: ProjectRead[];
}

export interface ConfigurationRead {
  configurationId: string;
  logoId: string;
  projectId: string;
  projectNameSnapshot?: string | null;
  name: string;
  ipId: string;
  ipDisplayName?: string | null;
  releaseIpVersion?: number | null;
  configSchemaVersion?: string | null;
  configData?: Record<string, unknown> | null;
  status: string;
  authorUserId: string;
  authorEmail: string;
  authorDisplayName: string;
  createdAt: string;
  updatedAt: string;
  updatedByUserId: string;
}

export interface ConfigurationListResponse {
  configurations: ConfigurationRead[];
}

/** POST /api/configurator/configurations */
export interface ConfigurationCreateRequest {
  projectId: string;
  name: string;
  /** Opaque IP id from `/ip-access` (`ip####`). */
  ipId: string;
  releaseIpVersion: number;
  configData?: Record<string, unknown> | null;
}

/** PATCH /api/configurator/configurations/{configurationId} */
export interface ConfigurationUpdateRequest {
  name?: string | null;
  configData?: Record<string, unknown> | null;
}

/** POST …/duplicate */
export interface ConfigurationDuplicateRequest {
  targetProjectId?: string | null;
}
