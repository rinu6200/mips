"use client";

import { useState, useEffect } from "react";

export function useFeatureFlag(feature: string): { enabled: boolean; loading: boolean } {
    const cacheKey = `flag_${feature}`;
    const cached = typeof window !== 'undefined' ? sessionStorage.getItem(cacheKey) : null;

    const [enabled, setEnabled] = useState(cached === 'true');
    const [loading, setLoading] = useState(cached === null);
    const env = process.env.NEXT_PUBLIC_ENV || 'development';

    useEffect(() => {
        fetch(`/api/feature-flags/${feature}/${env}`, {
            credentials: 'include',
        })
            .then(r => r.json())
            .then(data => {
                const val = data?.result?.status === 1;
                sessionStorage.setItem(cacheKey, String(val));
                setEnabled(val);
            })
            .catch(() => setEnabled(false))
            .finally(() => setLoading(false));
    }, [feature, env, cacheKey]);

    return { enabled, loading };
}