import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { getServerSession } from '@/lib/auth-server';
import DocumentViewPage from '@/components/knowledge-base/DocumentViewPage';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Knowledge Base',
};

export default async function Page() {
    await getServerSession("/knowledge-base/documents");
    return (
        <DashboardLayout>
            <DocumentViewPage />
        </DashboardLayout>
    );
}
