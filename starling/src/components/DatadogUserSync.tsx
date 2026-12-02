'use client';

import { useEffect } from 'react';
import { useMsal } from '@azure/msal-react';
import { clearDatadogUser, setDatadogUser, trackLoginOncePerSession } from '@/lib/datadog';
import { useUserSession } from '@/hooks/useUserSession';

export function DatadogUserSync() {
  const { accounts } = useMsal();
  const { user, loading } = useUserSession();

  useEffect(() => {
    if (loading) {
      return;
    }

    if (user && user.username) {
      const profile = {
        id: user.accountId || user.username,
        name: user.name,
        email: user.username,
      };
      setDatadogUser(profile);
      // Emit the login signal the "Monthly Login Hits" dashboard widget counts.
      trackLoginOncePerSession(profile);
      return;
    }

    const account = accounts[0];

    if (account) {
      const profile = {
        id:
          (account as any).idTokenClaims?.oid ||
          (account as any).idTokenClaims?.sub ||
          account.homeAccountId ||
          account.username,
        name: account.name || undefined,
        email: account.username || undefined,
      };
      setDatadogUser(profile);
      // Emit the login signal the "Monthly Login Hits" dashboard widget counts.
      trackLoginOncePerSession(profile);
      return;
    }

    clearDatadogUser();
  }, [accounts, user, loading]);

  return null;
}
