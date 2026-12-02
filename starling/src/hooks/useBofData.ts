"use client";

import { useState, useEffect, useCallback } from "react";
import { bofDb } from "@/lib/bofDatabase";
import { API_ENDPOINTS } from "@/config/api";
import { BOF_COLUMNS } from "@/types/productData";
import type { BofDetail } from "@/types/productData";
import { http } from "@/lib/http";

function mapBofRecord(f: any): BofDetail {
  // Material + Feature_Name is the table key, so it is unique across all rows.
  const record = { id: `${f.Material}#${f.Feature_Name}` } as BofDetail;
  for (const column of BOF_COLUMNS) {
    record[column] = f[column] != null ? String(f[column]) : "";
  }
  return record;
}

export function useBofData() {
  const [allRecords, setAllRecords] = useState<BofDetail[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAndStore = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    if (!silent) setError(null);
    try {
      const res = await http.get(API_ENDPOINTS.PRODUCT_BOF_ALL);
      if (!res.ok) throw new Error(`Failed to fetch BOF data (${res.status})`);
      const json = await res.json();
      const records: BofDetail[] = (json.features ?? []).map(mapBofRecord);
      await bofDb.bofRecords.clear();
      await bofDb.bofRecords.bulkPut(records);
      setAllRecords(records);
    } catch (err: any) {
      if (silent) {
        console.warn("BOF background refresh failed:", err?.message);
      } else {
        setError(err?.message ?? "Something went wrong");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const count = await bofDb.bofRecords.count();
      if (count > 0) {
        const records = await bofDb.bofRecords.toArray();
        setAllRecords(records);
        fetchAndStore(true); // background refresh — no loading spinner
      } else {
        await fetchAndStore(false);
      }
    })();
  }, [fetchAndStore]);

  const refresh = useCallback(async () => {
    await fetchAndStore();
  }, [fetchAndStore]);

  return { allRecords, loading, error, refresh };
}
