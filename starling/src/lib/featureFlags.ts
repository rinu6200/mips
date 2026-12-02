import { API_ENDPOINTS } from '@/config/api';

const backendUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';
const env = process.env.NEXT_PUBLIC_ENV || 'development';

export async function isFeatureEnabled(
    feature: string,
    cookieHeader?: string
): Promise<boolean> {
    if (feature === 'ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST') {
        const envValue = process.env.NEXT_PUBLIC_ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST;
        console.log('[featureFlags] NEXT_PUBLIC_ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST raw env:', JSON.stringify(envValue));
        if (envValue !== undefined) {
            return envValue.trim().toLowerCase() === 'true';
        }
        console.log('[featureFlags] NEXT_PUBLIC_ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST is not enabled; falling back to backend flag');
    }
    const url = `${backendUrl}${API_ENDPOINTS.FEATURE_FLAG(feature, env)}`;

    const response = await fetch(url, {
        headers: { cookie: cookieHeader || '' },
        cache: 'no-store',
    });

    const data = await response.json();
    return data?.result?.status === 1;
}