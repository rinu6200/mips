export function getCiamConfig() {
  const tenantName = process.env.NEXT_PUBLIC_CIAM_TENANT_NAME;
  const tenantId = process.env.NEXT_PUBLIC_CIAM_TENANT_ID;
  const clientId = process.env.NEXT_PUBLIC_CIAM_CLIENT_ID;
  const policy = process.env.NEXT_PUBLIC_CIAM_POLICY;

  if (!tenantName || !tenantId || !clientId || !policy) {
    return null;
  }

  return {
    tenantName,
    tenantId,
    clientId,
    policy,
  };
}

export function buildCiamAuthorizeUrl(returnTo: string, loginHint?: string) {
  const ciamConfig = getCiamConfig();

  if (!ciamConfig || typeof window === "undefined") {
    return null;
  }

  const redirectUri =
    process.env.NEXT_PUBLIC_CIAM_REDIRECT_URI || `${window.location.origin}/login/callback`;

  return (
    `https://${ciamConfig.tenantName}.ciamlogin.com/${ciamConfig.tenantId}/oauth2/v2.0/authorize?` +
    `client_id=${encodeURIComponent(ciamConfig.clientId)}` +
    "&response_type=id_token" +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    "&scope=openid%20profile%20email" +
    "&response_mode=fragment" +
    `&p=${encodeURIComponent(ciamConfig.policy)}` +
    `&state=${encodeURIComponent(returnTo)}` +
    `&nonce=${Math.random().toString(36)}` +
    (loginHint?.trim() ? `&login_hint=${encodeURIComponent(loginHint.trim())}` : "")
  );
}

export function buildCiamLogoutUrl(returnToPath: string = "/login", logoutHint?: string) {
  const ciamConfig = getCiamConfig();

  if (!ciamConfig || typeof window === "undefined") {
    return null;
  }

  const postLogoutRedirectUri =
    process.env.NEXT_PUBLIC_CIAM_POST_LOGOUT_REDIRECT_URI ||
    `${window.location.origin}${returnToPath}`;

  const normalizedLogoutHint = (logoutHint || "").trim();

  return (
    `https://${ciamConfig.tenantName}.ciamlogin.com/${ciamConfig.tenantId}/oauth2/v2.0/logout?` +
    `post_logout_redirect_uri=${encodeURIComponent(postLogoutRedirectUri)}` +
    (normalizedLogoutHint
      ? `&logout_hint=${encodeURIComponent(normalizedLogoutHint)}`
      : "") +
    `&p=${encodeURIComponent(ciamConfig.policy)}`
  );
}

/** Strip CIAM/PPA MSAL entries so they cannot surface on the internal tenant PCA. */
export function purgeCiamMsalCache(storage: Storage): void {
  try {
    const ciamId = process.env.NEXT_PUBLIC_CIAM_CLIENT_ID || "";
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key) keys.push(key);
    }
    for (const key of keys) {
      const value = storage.getItem(key) || "";
      if (
        key.includes("ciamlogin.com") ||
        value.includes("ciamlogin.com") ||
        (ciamId && (key.includes(ciamId) || value.includes(ciamId)))
      ) {
        storage.removeItem(key);
      }
    }
    const raw = storage.getItem("msal.account.keys");
    if (!raw) return;
    const kept = (JSON.parse(raw) as unknown[]).filter(
      (key) => typeof key === "string" && storage.getItem(key)
    );
    if (kept.length) storage.setItem("msal.account.keys", JSON.stringify(kept));
    else storage.removeItem("msal.account.keys");
  } catch {
    // Ignore corrupt cache.
  }
}