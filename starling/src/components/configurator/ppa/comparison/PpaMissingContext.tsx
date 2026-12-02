'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

const ReportContext = createContext<((id: string, missing: boolean) => void) | null>(null);
const MissingIdsContext = createContext<ReadonlySet<string>>(new Set());

export function PpaMissingProvider({
  selectedIds,
  children,
}: {
  selectedIds: readonly string[];
  children: ReactNode;
}) {
  const [byId, setById] = useState<Record<string, boolean>>({});
  const selectedKey = selectedIds.join('|');

  useEffect(() => {
    const allowed = new Set(selectedIds);
    setById((prev) => {
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const [id, missing] of Object.entries(prev)) {
        if (!allowed.has(id)) {
          changed = true;
          continue;
        }
        next[id] = missing;
      }
      return changed ? next : prev;
    });
  }, [selectedKey, selectedIds]);

  const report = useCallback((id: string, missing: boolean) => {
    setById((prev) => (prev[id] === missing ? prev : { ...prev, [id]: missing }));
  }, []);

  const missingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, missing] of Object.entries(byId)) {
      if (missing) ids.add(id);
    }
    return ids;
  }, [byId]);

  return (
    <ReportContext.Provider value={report}>
      <MissingIdsContext.Provider value={missingIds}>{children}</MissingIdsContext.Provider>
    </ReportContext.Provider>
  );
}

export function useReportPpaMissing() {
  return useContext(ReportContext);
}

export function usePpaMissingIds() {
  return useContext(MissingIdsContext);
}
