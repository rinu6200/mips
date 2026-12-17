import API_BASE_URL from "@/config/api";

export async function setImpersonation(customerId: string) {
  const res = await fetch(`${API_BASE_URL}/api/set-impersonation`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customer_id: customerId }),
  });
  if (!res.ok) throw new Error('Failed to set impersonation');
  // Store impersonation flag locally for immediate UI update
  try {
    sessionStorage.setItem('impersonated_user_id', customerId);
  } catch (e) {
    // ignore storage errors
  }
}

export async function clearImpersonation() {
  const res = await fetch(`${API_BASE_URL}/api/clear-impersonation`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Failed to clear impersonation');
}

export async function getImpersonationStatus() {
  const res = await fetch(`${API_BASE_URL}/api/impersonation/status`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('Failed to get impersonation status');
  return await res.json(); // { impersonated_user_id: string | null }
}

export async function logImpersonationPageView(path: string, title?: string) {
  try {
    await fetch(`${API_BASE_URL}/api/admin/impersonation-audit/page-view`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, title }),
    });
  } catch (e) {
    // Audit write failures must not affect user navigation
  }
}

export interface ImpersonationAuditParams {
  cae_email?: string;
  customer_email?: string;
  partial_match?: boolean;
  sessions_only?: boolean;
  event_type?: string;
  limit?: number;
  next_key?: string;
}

export async function fetchImpersonationAuditLogs(params: ImpersonationAuditParams = {}) {
  const query = new URLSearchParams();
  if (params.cae_email) query.set("cae_email", params.cae_email);
  if (params.customer_email) query.set("customer_email", params.customer_email);
  if (params.partial_match) query.set("partial_match", "true");
  if (params.sessions_only) query.set("sessions_only", "true");
  if (params.event_type && params.event_type !== "ALL") query.set("event_type", params.event_type);
  if (params.limit) query.set("limit", String(params.limit));
  if (params.next_key) query.set("next_key", params.next_key);

  const res = await fetch(`${API_BASE_URL}/api/admin/impersonation-audit?${query.toString()}`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Failed to fetch impersonation audit logs');
  }
  return await res.json();
}

export async function fetchImpersonationSessionTimeline(sessionId: string, nextKey?: string) {
  const query = nextKey ? `?next_key=${encodeURIComponent(nextKey)}` : "";
  const res = await fetch(`${API_BASE_URL}/api/admin/impersonation-audit/${encodeURIComponent(sessionId)}${query}`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Failed to fetch session timeline');
  }
  return await res.json();
}
