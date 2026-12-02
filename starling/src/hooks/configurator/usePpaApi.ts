'use client';

import { useCallback, useEffect } from 'react';
import { useUserSession } from '@/hooks/useUserSession';
import type {
  ConfigPpaRequest,
  ConfigPpaResponse,
  IpFamilyPpaConfig,
  PpaNodesResponse,
  PpaHierarchyResponse,
} from '@/types/configurator/ppa/ppaApiSchemas';
import {
  getPpaAvailableNodes as getPpaAvailableNodesRequest,
  getPpaConfig as getPpaConfigRequest,
  getPpaConfigsByIp as getPpaConfigsByIpRequest,
  getPpaHierarchy as getPpaHierarchyRequest,
  getIpdbConfigParams as getIpdbConfigParamsRequest,
  queryPpa as queryPpaRequest,
  translatePpa as translatePpaRequest,
} from '@/utils/configurator/ppa/api';
import {
  acquireIpdbAccessToken,
  authorizeIpdbAccess,
  getIpdbMsalInstance,
} from '@/utils/configurator/ppa/acquireIpdbToken';

const ANONYMOUS_EMAIL = 'user@example.com';

export type UsePpaApiResult = {
  queryPpa: (body: ConfigPpaRequest) => Promise<ConfigPpaResponse>;
  getPpaConfig: (configId: string) => Promise<ConfigPpaResponse>;
  translatePpa: (configId: string, targetNode: string) => Promise<ConfigPpaResponse>;
  getPpaConfigsByIp: (ip: string) => Promise<IpFamilyPpaConfig[]>;
  getPpaAvailableNodes: (ipdbConfigId: string) => Promise<PpaNodesResponse>;
  getPpaHierarchy: (configId: string) => Promise<PpaHierarchyResponse>;
  getIpdbConfigParams: (configId: string) => Promise<Record<string, unknown>>;
  /** Interactive PPA authorization. Must be called from a click handler. */
  authorize: () => Promise<string>;
};

export function usePpaApi(): UsePpaApiResult {
  const { user } = useUserSession();
  const loginHint = user?.email && user.email !== ANONYMOUS_EMAIL ? user.email : undefined;

  useEffect(() => {
    void getIpdbMsalInstance().catch(() => undefined);
  }, []);

  const acquireToken = useCallback(() => acquireIpdbAccessToken(loginHint), [loginHint]);
  const authorize = useCallback(() => authorizeIpdbAccess(loginHint), [loginHint]);

  const queryPpa = useCallback(
    async (body: ConfigPpaRequest) => queryPpaRequest(body, await acquireToken()),
    [acquireToken]
  );

  const getPpaConfig = useCallback(
    async (configId: string) => getPpaConfigRequest(configId, await acquireToken()),
    [acquireToken]
  );

  const translatePpa = useCallback(
    async (configId: string, targetNode: string) =>
      translatePpaRequest(configId, targetNode, await acquireToken()),
    [acquireToken]
  );

  const getPpaConfigsByIp = useCallback(
    async (ip: string) => getPpaConfigsByIpRequest(ip, await acquireToken()),
    [acquireToken]
  );

  const getPpaAvailableNodes = useCallback(
    async (ipdbConfigId: string) =>
      getPpaAvailableNodesRequest(ipdbConfigId, await acquireToken()),
    [acquireToken]
  );

  const getPpaHierarchy = useCallback(
    async (configId: string) => getPpaHierarchyRequest(configId, await acquireToken()),
    [acquireToken]
  );

  const getIpdbConfigParams = useCallback(
    async (configId: string) => getIpdbConfigParamsRequest(configId, await acquireToken()),
    [acquireToken]
  );

  return {
    queryPpa,
    getPpaConfig,
    translatePpa,
    getPpaConfigsByIp,
    getPpaAvailableNodes,
    getPpaHierarchy,
    getIpdbConfigParams,
    authorize,
  };
}
