'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PpaStudioConfigPayload } from '@/components/configurator/ppa/comparison/grids/PpaCompareValueColumn';
import type { PpaCompareColumn } from '@/utils/configurator/ppa/compareColumns';
import { usePpaApi } from '@/hooks/configurator/usePpaApi';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';
import { getConfiguration } from '@/utils/configurator/api';
import { IpdbAuthorizationRequiredError } from '@/utils/configurator/ppa/acquireIpdbToken';
import {
  buildDesignParamRows,
  flattenParams,
  unionParamKeys,
  unwrapParams,
  type DesignParamRow,
} from '@/utils/configurator/ppa/designParameterRows';

export type DesignParamPayload = {
  flattened: Record<string, unknown>;
  isLoading: boolean;
  failed: boolean;
  needsAuth: boolean;
};

const configurationCache = new Map<string, Promise<ConfigurationRead>>();
const libraryParamsCache = new Map<string, Promise<Record<string, unknown>>>();

function getCachedConfiguration(id: string): Promise<ConfigurationRead> {
  const existing = configurationCache.get(id);
  if (existing) return existing;

  const request = getConfiguration(id).catch((error: unknown) => {
    configurationCache.delete(id);
    throw error;
  });
  configurationCache.set(id, request);
  return request;
}

function getCachedLibraryParams(
  id: string,
  fetchParams: (id: string) => Promise<Record<string, unknown>>
): Promise<Record<string, unknown>> {
  const existing = libraryParamsCache.get(id);
  if (existing) return existing;

  const request = fetchParams(id).catch((error: unknown) => {
    libraryParamsCache.delete(id);
    throw error;
  });
  libraryParamsCache.set(id, request);
  return request;
}

export function designParamPayloadKey(
  column: Pick<PpaCompareColumn, 'source' | 'configId'>
): string {
  return `${column.source}:${column.configId}`;
}

function uniqueCompareColumns(columns: PpaCompareColumn[]): PpaCompareColumn[] {
  const seen = new Set<string>();
  const unique: PpaCompareColumn[] = [];
  for (const column of columns) {
    const key = designParamPayloadKey(column);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(column);
  }
  return unique;
}

export function useDesignParameterPayloads({
  columns,
  studio,
  isActive,
}: {
  columns: PpaCompareColumn[];
  studio: PpaStudioConfigPayload;
  isActive: boolean;
}): {
  rows: DesignParamRow[];
  getPayload: (column: PpaCompareColumn) => DesignParamPayload;
  needsAuth: boolean;
  authorizing: boolean;
  authorize: () => void;
} {
  const ipdbApi = usePpaApi();
  const ipdbApiRef = useRef(ipdbApi);
  ipdbApiRef.current = ipdbApi;

  const uniqueColumns = useMemo(() => uniqueCompareColumns(columns), [columns]);
  const uniqueColumnsRef = useRef(uniqueColumns);
  uniqueColumnsRef.current = uniqueColumns;

  const uniqueKey = uniqueColumns.map(designParamPayloadKey).join('|');
  const baseKey = designParamPayloadKey({
    source: 'studio',
    configId: studio.configurationId,
  });

  const baseFlattened = useMemo(
    () => flattenParams(unwrapParams(studio.configData ?? {})),
    [studio.configData]
  );

  const [payloads, setPayloads] = useState<Record<string, DesignParamPayload>>({});
  const [authNonce, setAuthNonce] = useState(0);
  const [authorizing, setAuthorizing] = useState(false);
  const readyKeysRef = useRef(new Set<string>());

  useEffect(() => {
    if (!isActive) return;

    let cancelled = false;
    const columnsToLoad = uniqueColumnsRef.current;

    if (authNonce > 0) {
      for (const column of columnsToLoad) {
        if (column.source === 'library') {
          readyKeysRef.current.delete(designParamPayloadKey(column));
        }
      }
    }

    const keysToLoad = columnsToLoad.filter((column) => {
      const key = designParamPayloadKey(column);
      if (key === baseKey) return false;
      return !readyKeysRef.current.has(key);
    });

    for (const column of keysToLoad) {
      const key = designParamPayloadKey(column);
      setPayloads((current) => ({
        ...current,
        [key]: {
          flattened: current[key]?.flattened ?? {},
          isLoading: true,
          failed: false,
          needsAuth: false,
        },
      }));
    }

    void Promise.all(
      keysToLoad.map(async (column) => {
        const key = designParamPayloadKey(column);
        try {
          const raw =
            column.source === 'library'
              ? await getCachedLibraryParams(column.configId, (id) =>
                  ipdbApiRef.current.getIpdbConfigParams(id)
                )
              : (await getCachedConfiguration(column.configId)).configData;
          if (cancelled) return;
          readyKeysRef.current.add(key);
          setPayloads((current) => ({
            ...current,
            [key]: {
              flattened: flattenParams(unwrapParams(raw ?? {})),
              isLoading: false,
              failed: false,
              needsAuth: false,
            },
          }));
        } catch (error: unknown) {
          if (cancelled) return;
          setPayloads((current) => ({
            ...current,
            [key]: {
              flattened: {},
              isLoading: false,
              failed: true,
              needsAuth: error instanceof IpdbAuthorizationRequiredError,
            },
          }));
        }
      })
    );

    return () => {
      cancelled = true;
    };
  }, [isActive, uniqueKey, baseKey, authNonce]);

  const authorize = useCallback(() => {
    setAuthorizing(true);
    ipdbApiRef.current
      .authorize()
      .then(() => {
        for (const column of uniqueColumnsRef.current) {
          if (column.source === 'library') libraryParamsCache.delete(column.configId);
        }
        setAuthNonce((value) => value + 1);
      })
      .finally(() => {
        setAuthorizing(false);
      });
  }, []);

  const getPayload = useCallback(
    (column: PpaCompareColumn): DesignParamPayload => {
      if (designParamPayloadKey(column) === baseKey) {
        return {
          flattened: baseFlattened,
          isLoading: false,
          failed: false,
          needsAuth: false,
        };
      }
      return (
        payloads[designParamPayloadKey(column)] ?? {
          flattened: {},
          isLoading: true,
          failed: false,
          needsAuth: false,
        }
      );
    },
    [baseKey, baseFlattened, payloads]
  );

  const rows = useMemo(() => {
    const extras = uniqueColumns
      .filter((column) => designParamPayloadKey(column) !== baseKey)
      .map((column) => payloads[designParamPayloadKey(column)]?.flattened ?? {});
    return buildDesignParamRows(unionParamKeys(baseFlattened, extras));
  }, [baseFlattened, baseKey, payloads, uniqueColumns]);

  const needsAuth = uniqueColumns.some(
    (column) => payloads[designParamPayloadKey(column)]?.needsAuth
  );

  return {
    rows,
    getPayload,
    needsAuth,
    authorizing,
    authorize,
  };
}
