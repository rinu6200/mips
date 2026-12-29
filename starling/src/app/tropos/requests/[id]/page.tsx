import type { Metadata } from 'next';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { requireTroposAccess } from '@/app/tropos/requireTroposAccess';
import { TroposRequestStatusPage } from '@/components/tropos/TroposRequestStatusPage';

export const metadata: Metadata = {
  title: 'Atlas Portal Tropos Request',
};

// Gated by the TROPOS feature flag and Entra group (see requireTroposAccess).
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireTroposAccess(`/tropos/requests/${encodeURIComponent(id)}`);
  return (
    <DashboardLayout>
      <TroposRequestStatusPage sessionId={id} />
    </DashboardLayout>
  );
}
