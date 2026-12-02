import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { getServerSession } from '@/lib/auth-server';
import ArticleViewPage from '@/components/knowledge-base/ArticleViewPage';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Knowledge Base',
};

export default async function Page() {
    await getServerSession("/knowledge-base/articles");
    return (
        <DashboardLayout>
            <ArticleViewPage />
        </DashboardLayout>
    );
}
