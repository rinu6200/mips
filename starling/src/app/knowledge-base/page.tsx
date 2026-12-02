import { getServerSession, requireFeatureFlag } from '@/lib/auth-server';
import KnowledgeBasePage from '@/modules/knowledge-base/pages/KnowledgeBasePage';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Knowledge Base',
};

export default async function Page() {
    await getServerSession("/knowledge-base");
    await requireFeatureFlag('KNOWLEDGE_BASE');
    return <KnowledgeBasePage />;
}
