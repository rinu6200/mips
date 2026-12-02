'use client';

import { useEffect, useState } from 'react';
import { ConfiguratorViewerProvider } from '@/components/configurator/ConfiguratorViewerContext';
import {
  ATLAS_THEME_MESSAGE,
  ATLAS_TOKEN_MESSAGE,
  applyEmbedColorTheme,
  emailFromEntraAccessToken,
  embedColorTheme,
  getConfiguratorAccessToken,
  isAllowedEmbedParentOrigin,
  postStarling,
  setConfiguratorAccessToken,
} from '@/utils/configurator/embedAuth';

export function EmbedAuthShell({ children }: { children: React.ReactNode }) {
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    function applyToken(token: string): boolean {
      const viewerEmail = emailFromEntraAccessToken(token);
      if (!viewerEmail) {
        setError(true);
        postStarling('unauthorized');
        return false;
      }
      setConfiguratorAccessToken(token);
      setEmail(viewerEmail);
      setError(false);
      return true;
    }

    const themeFromUrl = embedColorTheme(new URLSearchParams(window.location.search).get('theme'));
    if (themeFromUrl) applyEmbedColorTheme(themeFromUrl);

    function onMessage(event: MessageEvent) {
      if (!isAllowedEmbedParentOrigin(event.origin)) return;
      const data = event.data as { type?: unknown; accessToken?: unknown; theme?: unknown } | null;
      if (!data) return;
      if (data.type === ATLAS_THEME_MESSAGE) {
        const theme = embedColorTheme(data.theme);
        if (theme) applyEmbedColorTheme(theme);
        return;
      }
      if (data.type !== ATLAS_TOKEN_MESSAGE) return;
      const token = typeof data.accessToken === 'string' ? data.accessToken.trim() : '';
      if (token) applyToken(token);
    }

    window.addEventListener('message', onMessage);
    postStarling('ready-for-token');
    const ping = window.setInterval(() => {
      if (cancelled || getConfiguratorAccessToken()) {
        window.clearInterval(ping);
        return;
      }
      postStarling('ready-for-token');
    }, 500);

    if (window.parent === window) {
      void fetch('/api/auth/session', { credentials: 'include' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { email?: unknown } | null) => {
          if (cancelled || getConfiguratorAccessToken()) return;
          if (typeof data?.email === 'string' && data.email.trim()) {
            setEmail(data.email.trim());
          }
        })
        .catch(() => {
          /* wait for atlasExplorer:token */
        });
    }

    return () => {
      cancelled = true;
      window.clearInterval(ping);
      window.removeEventListener('message', onMessage);
      setConfiguratorAccessToken(null);
    };
  }, []);

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm font-medium text-red-800">
        Not authorized. Atlas Explorer must send a valid access token.
      </div>
    );
  }

  if (!email) {
    return (
      <p className="text-sm font-medium text-muted-foreground">Waiting for host authentication…</p>
    );
  }

  return <ConfiguratorViewerProvider email={email}>{children}</ConfiguratorViewerProvider>;
}
