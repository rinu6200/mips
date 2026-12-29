import { useCallback } from 'react';
import { http } from '@/lib/http';
import { HIDDEN_EVAL_PRODUCT_LABELS } from '@/config/constants';
import { EvalEligibilityResponse } from '@/types/ticket';


export interface TicketOption {
  value: string;
  label: string;
  disabled?: boolean;
  emailAddress?: string;
  children?: any[];
  key?: string;
  name?: string;
}

// Global cache to persist data across component remounts
export const globalOptionsCache: Record<string, any> = {};
export let globalJiraConfig: any = null;

export function useTicketOptions() {
  const fetchJiraConfig = useCallback(async () => {
    if (globalJiraConfig) return globalJiraConfig;
    try {
      const response = await http.get("/api/jira/config");
      if (!response.ok) return null;
      const data = await response.json();
      globalJiraConfig = data;
      return data;
    } catch (err) {
      console.error('Error fetching config:', err);
      return null;
    }
  }, []);

  const fetchWithCache = async (cacheKey: string, fetcher: () => Promise<any>) => {
    // Check in-memory cache first
    if (globalOptionsCache[cacheKey]) {
      return globalOptionsCache[cacheKey];
    }

    // Network fetch and store in memory only
    const data = await fetcher();
    globalOptionsCache[cacheKey] = data;
    return data;
  };

  const fetchBulkOptions = useCallback(async (
    requestTypeId: string
  ): Promise<Record<string, TicketOption[]>> => {
    const cacheKey = `bulk-${requestTypeId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get(`/api/jira/requesttype/${requestTypeId}/bulk-options`);

        if (!response.ok) return {};
        const data = await response.json();
        return data.options || {};
      } catch (err) {
        console.error(`Error fetching bulk options:`, err);
        return {};
      }
    });
  }, []);

  const fetchFieldOptions = useCallback(async (
    requestTypeId: string,
    fieldId: string
  ): Promise<TicketOption[]> => {
    const cacheKey = `field-${requestTypeId}-${fieldId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get(`/api/jira/requesttype/${requestTypeId}/field/${fieldId}/options`);

        if (!response.ok) return [];
        const data = await response.json();

        const optionsArray = Array.isArray(data) ? data : (data.values || data.allowedValues || []);

        return optionsArray.map((opt: any) => {
          // Safeguard against objects being used as IDs
          const rawId = opt.id || opt.value || opt.key || "";
          const resolvedId = typeof rawId === 'object' && rawId !== null
            ? (rawId.id || rawId.value || rawId.key || JSON.stringify(rawId))
            : rawId;

          return {
            value: resolvedId?.toString() || "",
            label: opt.label || opt.name || opt.displayName || opt.value || "Unknown",
            disabled: opt.disabled === true,
            children: opt.children
          };
        });
      } catch (err) {
        console.error(`Error fetching options for ${fieldId}:`, err);
        return [];
      }
    });
  }, []);

  const fetchAllServiceDeskUsers = useCallback(async (): Promise<TicketOption[]> => {
    const cacheKey = `all-users-sd`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get("/api/jira/all-organization-users");
        if (!response.ok) return [];

        const data = await response.json();
        const userArray = Array.isArray(data) ? data : (data.values || data.users || []);

        return userArray.map((u: any) => {
          const rawLabel = u.displayName || u.name || u.full_name || u.label || u.emailAddress || u.email || (typeof u === "string" ? u : "Unknown User");
          return {
            value: u.accountId || u.id || u.user_id || u.account_id || u.value || (typeof u === "string" ? u : ""),
            label: rawLabel.includes("@") ? rawLabel.split("@")[0] : rawLabel,
            emailAddress: u.emailAddress || u.email || (rawLabel.includes("@") ? rawLabel : undefined)
          };
        });
      } catch (err) {
        console.error("Error in fetchAllServiceDeskUsers:", err);
        return [];
      }
    });
  }, []);

  const fetchServiceDeskAgents = useCallback(async (): Promise<TicketOption[]> => {
    const cacheKey = `service-desk-agents`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get("/api/jira/service-desk-agents");
        if (!response.ok) return [];

        const data = await response.json();
        const userArray = Array.isArray(data) ? data : (data.values || data.users || []);

        return userArray.map((u: any) => {
          const rawLabel = u.displayName || u.name || u.full_name || u.label || u.emailAddress || u.email || (typeof u === "string" ? u : "Unknown Agent");
          const email = u.emailAddress || u.email || (rawLabel.includes("@") ? rawLabel : undefined);
          return {
            value: u.accountId || u.id || u.user_id || u.account_id || u.value || (typeof u === "string" ? u : ""),
            label: rawLabel.includes("@") ? rawLabel.split("@")[0] : rawLabel,
            emailAddress: email
          };
        });
      } catch (err) {
        console.error("Error in fetchServiceDeskAgents:", err);
        return [];
      }
    });
  }, []);

  const fetchColleagues = useCallback(async (accountId: string): Promise<TicketOption[]> => {
    const cacheKey = `colleagues-${accountId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get(`/api/jira/user/${accountId}/organization-colleagues`);
        if (!response.ok) return [];

        const data = await response.json();
        const userArray = Array.isArray(data) ? data : (data.values || data.users || []);

        return userArray.map((u: any) => {
          const rawLabel = u.displayName || u.name || u.full_name || u.label || u.emailAddress || u.email || (typeof u === "string" ? u : "Unknown User");
          const email = u.emailAddress || u.email || (rawLabel.includes("@") ? rawLabel : undefined);
          return {
            value: u.accountId || u.id || u.user_id || u.account_id || u.value || (typeof u === "string" ? u : ""),
            label: rawLabel.includes("@") ? rawLabel.split("@")[0] : rawLabel,
            emailAddress: email
          };
        });
      } catch (err) {
        console.error("Error in fetchColleagues:", err);
        return [];
      }
    });
  }, []);

  const fetchAccountType = useCallback(async (email?: string): Promise<{ userCategory: string; accountId?: string; isMapped?: boolean; organizations?: any[], accountType?: string }> => {
    const cacheKey = `account-type-${email || 'no-email'}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const url = email
          ? `/api/jira/account-type?email=${encodeURIComponent(email)}`
          : "/api/jira/account-type";

        const typeRes = await http.get(url);
        if (!typeRes.ok) return { userCategory: "external", isMapped: false };
        const typeData = await typeRes.json();
        const category = typeData.userCategory?.toLowerCase() ||
          typeData.user_category?.toLowerCase() ||
          typeData.account_type?.toLowerCase() ||
          typeData.type?.toLowerCase() ||
          (typeof typeData === 'string' ? typeData.toLowerCase() : "external");

        const orgs = typeData.organizations || typeData.organizationIds || [];
        const isMapped = typeData.isMapped ?? (orgs.length > 0);
        return {
          userCategory: category,
          accountId: typeData.accountId || typeData.account_id,
          isMapped: isMapped,
          organizations: orgs,
          accountType: typeData.accountType
        };
      } catch (e) {
        return { userCategory: "external", isMapped: false };
      }
    });
  }, []);

  const fetchOrganizationList = useCallback(async (accountId: string): Promise<number[]> => {
    const cacheKey = `orgs-${accountId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const encodedId = encodeURIComponent(accountId);
        const response = await http.get(`/api/jira/user/${encodedId}/organizations/lookup`);
        if (!response.ok) {
          console.error(`--- [NETWORK] Organization fetch failed with status: ${response.status}`);
          return [];
        }

        const data = await response.json();

        let orgArray: any[] = [];
        if (data && Array.isArray(data.organizationIds)) {
          orgArray = data.organizationIds;
        } else if (Array.isArray(data)) {
          orgArray = data;
        } else if (data && data.values && Array.isArray(data.values)) {
          orgArray = data.values;
        } else if (data && data.organizations && Array.isArray(data.organizations)) {
          orgArray = data.organizations;
        }

        const parsedOrgs = orgArray.map((org: any) => {
          if (typeof org === "object") {
            return parseInt(org.id || org.organizationId, 10);
          }
          return parseInt(org, 10);
        }).filter((id: number) => !isNaN(id));
        return parsedOrgs;
      } catch (err) {
        console.error("Error in fetchOrganizationList:", err);
        return [];
      }
    });
  }, []);

  const fetchAllOrganizations = useCallback(async (): Promise<TicketOption[]> => {
    const cacheKey = `all-orgs-sd`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get("/api/jira/all-organizations");
        if (!response.ok) return [];

        const data = await response.json();

        let orgArray: any[] = [];
        if (Array.isArray(data)) {
          orgArray = data;
        } else if (data && data.values && Array.isArray(data.values)) {
          orgArray = data.values;
        } else if (data && data.organizations && Array.isArray(data.organizations)) {
          orgArray = data.organizations;
        }

        return orgArray.map((org: any) => ({
          value: org.id?.toString() || org.organizationId?.toString() || "",
          label: org.name || org.label || "Unknown Organization"
        }));
      } catch (err) {
        console.error("Error in fetchAllOrganizations:", err);
        return [];
      }
    });
  }, []);

  const fetchUsersByOrganization = useCallback(async (orgId: string): Promise<TicketOption[]> => {
    const cacheKey = `org-users-${orgId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const url = `/api/jira/organization/${orgId}/users`;
        const response = await http.get(url);

        if (!response.ok) {
          console.error(`--- [NETWORK] Organization users fetch failed. Status: ${response.status}`);
          return [];
        }

        const data = await response.json();

        let userArray: any[] = [];
        if (Array.isArray(data)) {
          userArray = data;
        } else if (data && data.values && Array.isArray(data.values)) {
          userArray = data.values;
        } else if (data && data.users && Array.isArray(data.users)) {
          userArray = data.users;
        }

        return userArray.map((u: any) => {
          const rawLabel = u.displayName || u.name || u.full_name || u.label || u.emailAddress || u.email || (typeof u === "string" ? u : "Unknown User");
          const email = u.emailAddress || u.email || (rawLabel.includes("@") ? rawLabel : undefined);
          return {
            value: u.accountId || u.id || u.user_id || u.account_id || u.value || (typeof u === "string" ? u : ""),
            label: rawLabel.includes("@") ? rawLabel.split("@")[0] : rawLabel,
            emailAddress: email
          };
        });
      } catch (err) {
        console.error("Error in fetchUsersByOrganization:", err);
        return [];
      }
    });
  }, []);

  const fetchEvalProductOptions = useCallback(async (requestTypeId: string): Promise<TicketOption[]> => {
    const cacheKey = `eval-product-options-v3-${requestTypeId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get(`/api/jira/requesttype/${requestTypeId}/field/eval-license-products/options`);
        if (!response.ok) return [];

        const data = await response.json();
        const opts: any[] = Array.isArray(data) ? data : (data.options || []);
        return opts
          .filter((opt: any) => !HIDDEN_EVAL_PRODUCT_LABELS.includes(opt.label))
          .map((opt: any) => ({
            value: opt.value || opt.label || '',
            label: opt.label || opt.value || 'Unknown'
          }));
      } catch (err) {
        console.error('Error fetching eval product options:', err);
        return [];
      }
    });
  }, []);

  const fetchTrainingProductOptions = useCallback(async (requestTypeId: string): Promise<TicketOption[]> => {
    const cacheKey = `training-product-options-v1-${requestTypeId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get(`/api/jira/requesttype/${requestTypeId}/field/training-request-products/options`);
        if (!response.ok) return [];

        const data = await response.json();
        const opts: any[] = Array.isArray(data) ? data : (data.options || []);
        return opts.map((opt: any) => ({
          value: opt.value || opt.label || '',
          label: opt.label || opt.value || 'Unknown'
        }));
      } catch (err) {
        console.error('Error fetching training product options:', err);
        return [];
      }
    });
  }, []);

  const fetchGFEvalProductOptions = useCallback(async (requestTypeId: string): Promise<TicketOption[]> => {
    const cacheKey = `gf-eval-product-options-${requestTypeId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get(`/api/jira/requesttype/${requestTypeId}/field/gf-eval-license-products/options`);
        if (!response.ok) return [];

        const data = await response.json();
        const opts: any[] = Array.isArray(data) ? data : (data.options || []);
        return opts.map((opt: any) => ({
          value: opt.value || opt.label || '',
          label: opt.label || opt.value || 'Unknown'
        }));
      } catch (err) {
        console.error('Error fetching GF eval product options:', err);
        return [];
      }
    });
  }, []);


  const fetchProjects = useCallback(async (linkedOnly = false): Promise<TicketOption[]> => {
    const cacheKey = linkedOnly ? `jira-projects-linked-only` : `jira-projects`;

    if (globalOptionsCache[cacheKey]) {
      return globalOptionsCache[cacheKey];
    }

    try {
      const url = linkedOnly ? "/api/jira/projects?linkedOnly=true" : "/api/jira/projects";
      const response = await http.get(url);
      if (!response.ok) return [];

      const data = await response.json();
      const projects = data.projects || [];

      const mapped = projects.map((p: any) => ({
        value: p.id?.toString() || p.key || "",
        label: p.name || p.key || "Unknown Project",
        key: p.key,
        name: p.name
      }));

      if (mapped.length > 0) {
        globalOptionsCache[cacheKey] = mapped;
      }
      return mapped;
    } catch (err) {
      console.error("Error in fetchProjects:", err);
      return [];
    }
  }, []);

  const fetchIssueTypes = useCallback(async (projectId: string): Promise<TicketOption[]> => {
    const cacheKey = `jira-issuetypes-${projectId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get(`/api/jira/projects/${projectId}/issuetypes`);
        if (!response.ok) return [];

        const data = await response.json();
        const issueTypes = data.issue_types || [];

        return issueTypes.map((it: any) => ({
          value: it.id?.toString() || "",
          label: it.name || "Unknown Issue Type"
        }));
      } catch (err) {
        console.error(`Error in fetchIssueTypes for ${projectId}:`, err);
        return [];
      }
    });
  }, []);

  const fetchPriorities = useCallback(async (projectId: string, issueTypeId?: string): Promise<TicketOption[]> => {
    const cacheKey = `jira-priorities-${projectId}-${issueTypeId || 'all'}`;

    if (Object.prototype.hasOwnProperty.call(globalOptionsCache, cacheKey)) {
      return globalOptionsCache[cacheKey];
    }

    try {
      const queryStr = issueTypeId ? `?issueTypeId=${encodeURIComponent(issueTypeId)}` : "";
      const response = await http.get(`/api/jira/projects/${encodeURIComponent(projectId)}/priorities${queryStr}`);
      if (!response.ok) return [];

      const data = await response.json();
      const priorities = data.priorities || [];

      const mapped = priorities.map((p: any) => ({
        value: p.id?.toString() || p.name || "",
        label: p.name || "Unknown Priority"
      }));

      if (data?.success !== false) {
        globalOptionsCache[cacheKey] = mapped;
      }
      return mapped;
    } catch (err) {
      console.error(`Error in fetchPriorities for ${projectId}:`, err);
      return [];
    }
  }, []);

  const fetchOccurredAtOptions = useCallback(async (projectId?: string, issueTypeId?: string): Promise<TicketOption[]> => {
    const cacheKey = `jira-occurred-at-options-${projectId || 'all'}-${issueTypeId || 'all'}`;

    if (Object.prototype.hasOwnProperty.call(globalOptionsCache, cacheKey)) {
      return globalOptionsCache[cacheKey];
    }

    try {
      const params = new URLSearchParams();
      if (projectId) params.set("projectId", projectId);
      if (issueTypeId) params.set("issueTypeId", issueTypeId);
      const queryStr = params.toString() ? `?${params.toString()}` : "";
      const response = await http.get(`/api/jira/occurred-at/options${queryStr}`);
      if (!response.ok) return [];

      const data = await response.json();
      const options = data.options || [];

      const mapped = options.map((opt: any) => ({
        value: opt.value || opt.id || "",
        label: opt.label || opt.value || opt.name || "Unknown",
      }));

      if (data?.success !== false) {
        globalOptionsCache[cacheKey] = mapped;
      }
      return mapped;
    } catch (err) {
      console.error("Error in fetchOccurredAtOptions:", err);
      return [];
    }
  }, []);

  const fetchProjectProductHierarchy = useCallback(async (
    projectId: string,
    projectName?: string,
    projectKey?: string
  ): Promise<{ hasProductHierarchy: boolean; projectName?: string; l1?: string; l2Options: TicketOption[] }> => {
    const cacheKey = `jira-product-hierarchy-${projectId}-${projectName || ''}-${projectKey || ''}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const params = new URLSearchParams();
        if (projectName) params.set("project_name", projectName);
        if (projectKey) params.set("project_key", projectKey);
        const queryStr = params.toString() ? `?${params.toString()}` : "";
        const response = await http.get(`/api/jira/projects/${encodeURIComponent(projectId)}/product-hierarchy${queryStr}`);
        if (!response.ok) return { hasProductHierarchy: false, l2Options: [] };

        const data = await response.json();
        if (!data.hasProductHierarchy) {
          delete globalOptionsCache[cacheKey];
        }
        return {
          hasProductHierarchy: !!data.hasProductHierarchy,
          projectName: data.projectName,
          l1: data.l1,
          l2Options: Array.isArray(data.l2Options) ? data.l2Options : []
        };
      } catch (err) {
        console.error(`Error in fetchProjectProductHierarchy for ${projectId}:`, err);
        return { hasProductHierarchy: false, l2Options: [] };
      }
    });
  }, []);

  const fetchEvalEligibility = useCallback(async (): Promise<EvalEligibilityResponse> => {
    const cacheKey = "eval-eligibility";

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get("/api/jira/eval-request/eligibility");
        if (!response.ok) {
          return { canCreateEval: false };
        }
        return await response.json();
      } catch (err) {
        console.error("Error fetching eval eligibility:", err);
        return { canCreateEval: false };
      }
    });
  }, []);

  const preload = useCallback(async (email?: string) => {
    // Fetch config first to ensure we have the correct IDs
    const config = await fetchJiraConfig();
    const supportId = config?.support_request_type_id || "";

    // Fire and forget - results will be cached globally
    fetchAccountType(email);
    // fetchAllServiceDeskUsers(); // Commented out to prevent backend proxy timeouts/socket hangups
    fetchAllOrganizations();
    fetchFieldOptions(supportId, "priority");
    fetchFieldOptions(supportId, "support-request-type");
    fetchFieldOptions(supportId, "product-hierarchy");
  }, [fetchAccountType, fetchAllOrganizations, fetchFieldOptions, fetchJiraConfig]);

  const fetchEvalFormDesign = useCallback(async (requestTypeId: string): Promise<any> => {
    const cacheKey = `eval-form-design-${requestTypeId}`;

    return fetchWithCache(cacheKey, async () => {
      try {
        const response = await http.get(`/api/jira/requesttype/${requestTypeId}/forms/design`);
        if (!response.ok) return null;
        return await response.json();
      } catch (err) {
        console.error('Error fetching eval form design:', err);
        return null;
      }
    });
  }, []);

  return {
    fetchBulkOptions,
    fetchFieldOptions,
    fetchAllServiceDeskUsers,
    fetchServiceDeskAgents,
    fetchColleagues,
    fetchAccountType,
    fetchOrganizationList,
    fetchAllOrganizations,
    fetchUsersByOrganization,
    fetchEvalProductOptions,
    fetchTrainingProductOptions,
    fetchGFEvalProductOptions,
    fetchEvalFormDesign,

    fetchEvalEligibility,
    fetchProjects,
    fetchIssueTypes,
    fetchPriorities,
    fetchOccurredAtOptions,
    fetchProjectProductHierarchy,
    fetchJiraConfig,
    preload,
    jiraConfig: globalJiraConfig
  };
}
