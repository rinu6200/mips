import { redirect } from 'next/navigation';
import { getServerSession, requireFeatureFlag } from '@/lib/auth-server';
import KnowledgeBasePage from '@/modules/knowledge-base/pages/KnowledgeBasePage';
import { getJiraConfig } from '@/lib/jiraConfig';
import { getNavAccessType } from '@/utils/navAccess';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Knowledge Base',
};

export default async function Page() {
    const session = await getServerSession("/knowledge-base");
    await requireFeatureFlag('KNOWLEDGE_BASE');
    if (session?.canViewTrainingVideos) {
        const config = await getJiraConfig();
        const navAccessType = getNavAccessType(session.groups, config);
        if (navAccessType === "ACCESS_ONLY" || navAccessType === "EVAL_USER") {
            redirect("/knowledge-base/training-videos");
        }
    }
    return <KnowledgeBasePage canViewTrainingVideos={Boolean(session?.canViewTrainingVideos)} />;
}
