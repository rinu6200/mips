"use client";
import { ReactNode, useEffect, useState } from 'react';
import { MsalProvider } from '@azure/msal-react';
import { PublicClientApplication } from '@azure/msal-browser';
import { msalConfig } from '../../authConfig';
import { purgeCiamMsalCache } from '@/lib/ciam';

let msalInstance: PublicClientApplication | null = null;

type MsalProviderWrapperProps = {
    children: ReactNode;
};

export default function MsalProviderWrapper({ children }: MsalProviderWrapperProps) {
  const [isClient, setIsClient] = useState(false);

  useEffect(() => {
    purgeCiamMsalCache(window.localStorage);
    if (!msalInstance) {
      msalInstance = new PublicClientApplication(msalConfig);
    }
    setIsClient(true);
  }, []);

  // Don't render MSAL provider until we're on the client
  if (!isClient || !msalInstance) {
    return <div>{children}</div>;
  }

  return (
    <MsalProvider instance={msalInstance}>
      {children}
    </MsalProvider>
  );
}
