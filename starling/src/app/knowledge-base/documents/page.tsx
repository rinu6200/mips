import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { getServerSession, requireFeatureFlag } from '@/lib/auth-server';
import DocumentsPage from '@/modules/knowledge-base/pages/Documents';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Documents',
};

export default async function Page() {
    await getServerSession("/knowledge-base/documents");
    await requireFeatureFlag('KNOWLEDGE_BASE');
    return <DashboardLayout><DocumentsPage /></DashboardLayout>;
}
