/** IPDB PPA service — aligned with OpenAPI `ipdb_api_6-18.json`. */

export type TechNodeInput = {
  name: string;
  timing?: string | null;
  power?: string | null;
};

/** Tech node entry from GET /ppa/{config_id}/nodes (`PPANodeInfo`). */
export type PpaNodeInfo = TechNodeInput & {
  is_source_node?: boolean;
};

/** POST /ppa/query request body (`ConfigPPARequest`). */
export type ConfigPpaRequest = {
  ip: string;
  config_id: string;
  config: Record<string, unknown>;
  config_updated_at?: string | null;
  config_status?: string | null;
};

/** Flat PPA response (`ConfigPPAResponse`). */
export type ConfigPpaResponse = {
  tech_node_translated?: boolean | null;
  is_stale?: boolean;
  ppa_generated_at?: string | null;
  display_name?: string | null;
  ipdb_config_id?: string | null;
  benchmark?: string | null;
  logic_area?: number | null;
  logic_gate_count?: number | null;
  memory_area?: number | null;
  total_area?: number | null;
  other_macros?: number | null;
  fmax?: number | null;
  logic_leakage?: number | null;
  memory_leakage?: number | null;
  logic_dynamic?: number | null;
  memory_dynamic?: number | null;
};

/** GET /ppa/{config_id}/nodes response. */
export type PpaNodesResponse = {
  config_id: string;
  source_node: string;
  available_nodes: PpaNodeInfo[];
};

/** Recursive module node from GET /ppa/{config_id}/hierarchy. */
export type PpaHierarchyNode = {
  display_name: string;
  ppa: ConfigPpaResponse | null;
  children: PpaHierarchyNode[];
  config_id?: string;
  ip_type?: string | null;
};

/** GET /ppa/{config_id}/hierarchy — the response body is the root node. */
export type PpaHierarchyResponse = PpaHierarchyNode & {
  config_id: string;
};

/** One config from GET /ppa/ipdb/{ip}. */
export type IpFamilyPpaConfig = {
  config_id: string;
  display_name: string;
  ip?: string | null;
  updated_at?: string | null;
  last_updated?: string | null;
  ppa_generated_at?: string | null;
};
