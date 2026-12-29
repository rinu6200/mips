import { redirect } from 'next/navigation';
import { getServerSession, requireFeatureFlag } from '@/lib/auth-server';
import TrainingVideosPage from '@/modules/knowledge-base/pages/TrainingVideosPage';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Atlas Portal — Training Videos',
  description: 'Watch product demos, training sessions, and technical tutorials.',
};

export default async function Page() {
  const session = await getServerSession('/knowledge-base/training-videos');
  await requireFeatureFlag('KNOWLEDGE_BASE');
  if (!session.canViewTrainingVideos) {
    redirect('/unauthorized?reason=training_videos');
  }
  return <TrainingVideosPage />;
}

