import { Suspense } from 'react';
import { ConfiguratorHeaderProvider } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { EmbedAuthShell } from './EmbedAuthShell';

export default function EmbedLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={null}>
      <ConfiguratorHeaderProvider>
        <EmbedAuthShell>
          <div className="flex h-dvh min-h-0 flex-col">{children}</div>
        </EmbedAuthShell>
      </ConfiguratorHeaderProvider>
    </Suspense>
  );
}
