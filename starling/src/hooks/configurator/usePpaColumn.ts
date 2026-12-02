'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { UNTITLED_CONFIG_NAME } from '@/components/configurator/header/configuratorHeaderDefaults';
import { usePpaApi } from '@/hooks/configurator/usePpaApi';
import type {
  ConfigPpaResponse,
  PpaHierarchyResponse,
  PpaNodeInfo,
  TechNodeInput,
} from '@/types/configurator/ppa/ppaApiSchemas';
import {
  buildPpaQueryRequest,
  PpaQueryNotFoundError,
  PPA_QUERY_NOT_FOUND_MESSAGE,
  resolveSourceTechNode,
} from '@/utils/configurator/ppa/api';
import { IpdbAuthorizationRequiredError } from '@/utils/configurator/ppa/acquireIpdbToken';
import {
  flattenPpaHierarchy,
  findPpaModuleOption,
  PPA_ROOT_MODULE_ID,
  type FlatPpaModuleOption,
} from '@/utils/configurator/ppa/flattenPpaHierarchy';

const EMPTY_CONFIG_ERROR_MESSAGE =
  'No configuration data is available. Complete the IP config form first.';

type MetricsState = {
  data: ConfigPpaResponse | null;
  isLoading: boolean;
  error: string | null;
  notFound: boolean;
};

type MetricsAction =
  | { type: 'fetch_start'; isRefetch: boolean }
  | { type: 'fetch_success'; data: ConfigPpaResponse }
  | { type: 'fetch_error'; message: string; keepData: boolean; notFound?: boolean };

function metricsReducer(state: MetricsState, action: MetricsAction): MetricsState {
  switch (action.type) {
    case 'fetch_start':
      return {
        ...state,
        isLoading: !action.isRefetch,
        error: null,
        notFound: false,
      };
    case 'fetch_success':
      return { data: action.data, isLoading: false, error: null, notFound: false };
    case 'fetch_error':
      return {
        data: action.keepData ? state.data : null,
        isLoading: false,
        error: action.message,
        notFound: action.notFound ?? false,
      };
  }
}

const initialMetricsState: MetricsState = {
  data: null,
  isLoading: false,
  error: null,
  notFound: false,
};

function ppaNodeToTechNodeInput(node: PpaNodeInfo): TechNodeInput {
  return { name: node.name, timing: node.timing ?? null, power: node.power ?? null };
}

export type PpaColumnStatus = 'loading' | 'ready' | 'error' | 'not_found' | 'needs_auth';

export type UsePpaColumnInput = {
  ipId: string;
  studioConfigId: string;
  isActive: boolean;
  source?: 'studio' | 'library';
  configData?: Record<string, unknown> | null;
  configUpdatedAt?: string | null;
  configStatus?: string | null;
};

export type UsePpaColumnResult = {
  status: PpaColumnStatus;
  metricsError: string | null;
  refetchMetrics: () => void;
  authorizePpa: () => void;

  displayedMetrics: ConfigPpaResponse | null;
  showNoPpaData: boolean;
  techNodeTranslated: boolean | null;
  configName: string;

  moduleOptions: FlatPpaModuleOption[];
  selectedModuleId: string;
  setSelectedModuleId: (id: string) => void;
  hierarchyError: string | null;
  retryHierarchy: () => void;

  nodesError: string | null;
  nodeOptions: PpaNodeInfo[];
  techNode: TechNodeInput | null;
  setTechNodeFromOption: (node: PpaNodeInfo) => void;
  retryNodes: () => void;
};

function derivePpaStatus(
  authorizing: boolean,
  needsAuthorization: boolean,
  metrics: MetricsState
): PpaColumnStatus {
  if (authorizing || metrics.isLoading) {
    return metrics.data ? 'ready' : 'loading';
  }
  if (needsAuthorization && !metrics.data) return 'needs_auth';
  if (metrics.notFound) return 'not_found';
  if (metrics.error && !metrics.data) return 'error';
  if (metrics.data) return 'ready';
  return 'loading';
}

export function usePpaColumn({
  ipId,
  studioConfigId,
  isActive,
  source = 'studio',
  configData,
  configUpdatedAt,
  configStatus,
}: UsePpaColumnInput): UsePpaColumnResult {
  const { config: headerConfig } = useConfiguratorHeader();

  // Held in a ref so a new MSAL token identity never retriggers the fetch effects.
  const ppaApi = usePpaApi();
  const ppaApiRef = useRef(ppaApi);
  ppaApiRef.current = ppaApi;

  const ppaConfigId = studioConfigId.trim();
  const isLibrary = source === 'library';

  const [metrics, dispatchMetrics] = useReducer(metricsReducer, initialMetricsState);
  const [metricsFetchKey, setMetricsFetchKey] = useState(0);
  const [translateFetchKey, setTranslateFetchKey] = useState(0);

  const [ipdbConfigId, setIpdbConfigId] = useState<string | null>(null);
  const [sourceTechNode, setSourceTechNode] = useState<TechNodeInput | null>(null);
  const [techNodeOverride, setTechNodeOverride] = useState<TechNodeInput | null>(null);
  const techNode = techNodeOverride ?? sourceTechNode;

  const [needsAuthorization, setNeedsAuthorization] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);

  const [nodeOptions, setNodeOptions] = useState<PpaNodeInfo[]>([]);
  const [nodesError, setNodesError] = useState<string | null>(null);
  const [nodesFetchKey, setNodesFetchKey] = useState(0);

  const [hierarchy, setHierarchy] = useState<PpaHierarchyResponse | null>(null);
  const [hierarchyError, setHierarchyError] = useState<string | null>(null);
  const [hierarchyFetchKey, setHierarchyFetchKey] = useState(0);
  const [selectedModuleId, setSelectedModuleIdState] = useState(PPA_ROOT_MODULE_ID);

  const moduleOptions = useMemo(
    () => (hierarchy ? flattenPpaHierarchy(hierarchy) : []),
    [hierarchy]
  );

  const selectedModule = findPpaModuleOption(moduleOptions, selectedModuleId) ?? moduleOptions[0];
  const isRootModule = selectedModule?.id === PPA_ROOT_MODULE_ID;
  const displayedMetrics = isRootModule ? metrics.data : (selectedModule?.ppa ?? null);
  const showNoPpaData = Boolean(selectedModule && !isRootModule && selectedModule.ppa === null);
  const status = derivePpaStatus(authorizing, needsAuthorization, metrics);

  const refetchMetrics = useCallback(() => {
    if (techNodeOverride) {
      setTranslateFetchKey((key) => key + 1);
      return;
    }
    setMetricsFetchKey((key) => key + 1);
  }, [techNodeOverride]);

  const retryNodes = useCallback(() => {
    setNodesFetchKey((key) => key + 1);
  }, []);

  const retryHierarchy = useCallback(() => {
    setHierarchyFetchKey((key) => key + 1);
  }, []);

  const authorizePpa = useCallback(() => {
    setAuthorizing(true);
    ppaApiRef.current
      .authorize()
      .then(() => {
        setNeedsAuthorization(false);
        dispatchMetrics({ type: 'fetch_start', isRefetch: false });
        setMetricsFetchKey((key) => key + 1);
        setTranslateFetchKey((key) => key + 1);
        setNodesFetchKey((key) => key + 1);
        setHierarchyFetchKey((key) => key + 1);
      })
      .catch((error: unknown) => {
        dispatchMetrics({
          type: 'fetch_error',
          message: error instanceof Error ? error.message : 'PPA authorization failed',
          keepData: false,
        });
      })
      .finally(() => {
        setAuthorizing(false);
      });
  }, []);

  const setTechNodeFromOption = useCallback((node: PpaNodeInfo) => {
    setTechNodeOverride(ppaNodeToTechNodeInput(node));
  }, []);

  const setSelectedModuleId = useCallback((id: string) => {
    setSelectedModuleIdState(id);
  }, []);

  useEffect(() => {
    if (isLibrary && ppaConfigId) {
      setIpdbConfigId((prev) => (prev === ppaConfigId ? prev : ppaConfigId));
    }
  }, [isLibrary, ppaConfigId]);

  useEffect(() => {
    setTechNodeOverride(null);
    setSourceTechNode(null);
    setNodeOptions([]);
    setNodesError(null);
    setHierarchy(null);
    setHierarchyError(null);
    setSelectedModuleIdState(PPA_ROOT_MODULE_ID);
  }, [ipdbConfigId]);

  const hierarchyConfigId = hierarchy?.config_id;
  useEffect(() => {
    if (hierarchyConfigId) {
      setSelectedModuleIdState(PPA_ROOT_MODULE_ID);
    }
  }, [hierarchyConfigId]);

  useEffect(() => {
    if (!isActive || !ppaConfigId) return;
    if (techNodeOverride?.name?.trim()) return;

    if (!isLibrary) {
      if (!ipId.trim()) return;

      const configPayload =
        configData && Object.keys(configData).length > 0 ? configData : null;
      if (!configPayload) {
        dispatchMetrics({
          type: 'fetch_error',
          message: EMPTY_CONFIG_ERROR_MESSAGE,
          keepData: false,
        });
        return;
      }

      let cancelled = false;

      void (async () => {
        const isRefetch = metrics.data !== null;
        dispatchMetrics({ type: 'fetch_start', isRefetch });

        try {
          const data = await ppaApiRef.current.queryPpa(
            buildPpaQueryRequest({
              ip: ipId,
              configId: ppaConfigId,
              config: configPayload,
              configUpdatedAt: configUpdatedAt ?? null,
              configStatus: configStatus ?? 'DRAFT',
            })
          );

          if (cancelled) return;

          const matchedIpdbId = data.ipdb_config_id?.trim();
          if (matchedIpdbId) {
            setIpdbConfigId((prev) => (prev === matchedIpdbId ? prev : matchedIpdbId));
          }

          setNeedsAuthorization(false);
          dispatchMetrics({ type: 'fetch_success', data });
        } catch (err: unknown) {
          if (cancelled) return;

          if (err instanceof IpdbAuthorizationRequiredError) {
            setNeedsAuthorization(true);
          }

          const notFound = err instanceof PpaQueryNotFoundError;
          const message = notFound
            ? PPA_QUERY_NOT_FOUND_MESSAGE
            : err instanceof Error
              ? err.message
              : 'Failed to load PPA analytics';
          dispatchMetrics({
            type: 'fetch_error',
            message,
            keepData: isRefetch && !notFound,
            notFound,
          });
        }
      })();

      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;

    void (async () => {
      const isRefetch = metrics.data !== null;
      dispatchMetrics({ type: 'fetch_start', isRefetch });

      try {
        const data = await ppaApiRef.current.getPpaConfig(ppaConfigId);
        if (cancelled) return;

        setNeedsAuthorization(false);
        dispatchMetrics({ type: 'fetch_success', data });
      } catch (err: unknown) {
        if (cancelled) return;

        if (err instanceof IpdbAuthorizationRequiredError) {
          setNeedsAuthorization(true);
        }

        const notFound = err instanceof PpaQueryNotFoundError;
        const message = notFound
          ? PPA_QUERY_NOT_FOUND_MESSAGE
          : err instanceof Error
            ? err.message
            : 'Failed to load PPA analytics';
        dispatchMetrics({
          type: 'fetch_error',
          message,
          keepData: isRefetch && !notFound,
          notFound,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isActive,
    isLibrary,
    ipId,
    ppaConfigId,
    configData,
    configUpdatedAt,
    configStatus,
    techNodeOverride,
    metricsFetchKey,
  ]);

  useEffect(() => {
    const targetNode = techNodeOverride?.name?.trim();
    if (!isActive || !ipdbConfigId || !targetNode) return;

    let cancelled = false;

    void (async () => {
      const isRefetch = metrics.data !== null;
      dispatchMetrics({ type: 'fetch_start', isRefetch });

      try {
        const data = await ppaApiRef.current.translatePpa(ipdbConfigId, targetNode);
        if (cancelled) return;

        setNeedsAuthorization(false);
        dispatchMetrics({ type: 'fetch_success', data });
      } catch (err: unknown) {
        if (cancelled) return;

        if (err instanceof IpdbAuthorizationRequiredError) {
          setNeedsAuthorization(true);
        }

        const notFound = err instanceof PpaQueryNotFoundError;
        const message = notFound
          ? PPA_QUERY_NOT_FOUND_MESSAGE
          : err instanceof Error
            ? err.message
            : 'Failed to translate PPA analytics';
        dispatchMetrics({
          type: 'fetch_error',
          message,
          keepData: isRefetch && !notFound,
          notFound,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, ipdbConfigId, techNodeOverride, translateFetchKey]);

  useEffect(() => {
    if (!isActive || !ipdbConfigId) {
      if (!ipdbConfigId) {
        setNodeOptions([]);
        setNodesError(null);
      }
      return;
    }

    let cancelled = false;
    setNodesError(null);

    void (async () => {
      try {
        const nodes = await ppaApiRef.current.getPpaAvailableNodes(ipdbConfigId);
        if (cancelled) return;

        setNodeOptions(nodes.available_nodes);
        setSourceTechNode((prev) => prev ?? resolveSourceTechNode(nodes));
      } catch (err: unknown) {
        if (cancelled) return;
        setNodeOptions([]);
        setNodesError(err instanceof Error ? err.message : 'Failed to load tech nodes');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isActive, ipdbConfigId, nodesFetchKey]);

  useEffect(() => {
    if (!isActive || !ipdbConfigId) {
      if (!ipdbConfigId) {
        setHierarchy(null);
        setHierarchyError(null);
      }
      return;
    }

    let cancelled = false;
    setHierarchyError(null);

    void (async () => {
      try {
        const data = await ppaApiRef.current.getPpaHierarchy(ipdbConfigId);
        if (cancelled) return;
        setHierarchy(data);
      } catch (err: unknown) {
        if (cancelled) return;
        setHierarchy(null);
        setHierarchyError(err instanceof Error ? err.message : 'Failed to load PPA hierarchy');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isActive, ipdbConfigId, hierarchyFetchKey]);

  const techNodeTranslated = displayedMetrics?.tech_node_translated ?? null;
  const configName = headerConfig.title.trim() || UNTITLED_CONFIG_NAME;

  return {
    status,
    metricsError: metrics.error,
    refetchMetrics,
    authorizePpa,

    displayedMetrics,
    showNoPpaData,
    techNodeTranslated,
    configName,

    moduleOptions,
    selectedModuleId: selectedModule?.id ?? PPA_ROOT_MODULE_ID,
    setSelectedModuleId,
    hierarchyError,
    retryHierarchy,

    nodesError,
    nodeOptions,
    techNode,
    setTechNodeFromOption,
    retryNodes,
  };
}
