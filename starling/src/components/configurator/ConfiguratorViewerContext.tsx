'use client';

import { createContext, useContext } from 'react';

const ConfiguratorViewerEmailContext = createContext<string | null>(null);

export function ConfiguratorViewerProvider({
  email,
  children,
}: {
  email: string | null;
  children: React.ReactNode;
}) {
  return (
    <ConfiguratorViewerEmailContext.Provider value={email}>
      {children}
    </ConfiguratorViewerEmailContext.Provider>
  );
}

export function useConfiguratorViewerEmail(): string | null {
  return useContext(ConfiguratorViewerEmailContext);
}
