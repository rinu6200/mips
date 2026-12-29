import type { Metadata } from 'next';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { requireTroposAccess } from '@/app/tropos/requireTroposAccess';
import { TroposRequestsListPage } from '@/components/tropos/TroposRequestsListPage';

export const metadata: Metadata = {
  title: 'Atlas Portal Tropos',
};

// Gated by the TROPOS feature flag and Entra group (see requireTroposAccess).
export default async function Page() {
  await requireTroposAccess('/tropos/requests');
  return (
    <DashboardLayout>
      <TroposRequestsListPage />
    </DashboardLayout>
  );
}
