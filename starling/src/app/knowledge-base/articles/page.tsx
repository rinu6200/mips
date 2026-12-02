import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { getServerSession, requireFeatureFlag } from '@/lib/auth-server';
import ArticlesPage from '@/components/knowledge-base/ArticlesPage';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Articles',
};

export default async function Page() {
    await getServerSession("/knowledge-base/articles");
    await requireFeatureFlag('KNOWLEDGE_BASE');
    return <DashboardLayout><ArticlesPage /></DashboardLayout>
}
