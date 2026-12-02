import { Suspense } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { getServerSession } from '@/lib/auth-server';
import { ConfiguratorViewerProvider } from '@/components/configurator/ConfiguratorViewerContext';
import { ConfiguratorHeaderProvider } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { ConfiguratorSectionHeader } from '@/components/configurator/header/ConfiguratorSectionHeader';
import { PageContent } from '@/components/layout/PageContent';

export default async function Layout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession('/configurator');

  return (
    <DashboardLayout>
      <Suspense fallback={null}>
        <ConfiguratorViewerProvider email={session.email}>
          <ConfiguratorHeaderProvider>
            <ConfiguratorSectionHeader />
            <PageContent className="px-4 md:px-8 py-8 md:py-8 pb-4 md:pb-8">
              {children}
            </PageContent>    
          </ConfiguratorHeaderProvider>
        </ConfiguratorViewerProvider>
      </Suspense>
    </DashboardLayout>
  );
}
