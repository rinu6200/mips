type SessionCookieStore = {
  get(name: string): { value: string } | null | undefined;
};

export function buildSessionCookieHeader(cookieStore: SessionCookieStore): string {
  const userSession = cookieStore.get("user_session");
  if (!userSession) return "";

  const cookies = [`user_session=${userSession.value}`];
  const impersonationSession = cookieStore.get("impersonation_session");
  const impersonate = cookieStore.get("impersonate");
  if (impersonationSession?.value && impersonate?.value) {
    cookies.push(
      `impersonation_session=${impersonationSession.value}`,
      `impersonate=${impersonate.value}`,
    );
  }
  return cookies.join("; ");
}
