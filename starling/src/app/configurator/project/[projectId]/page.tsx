import { getServerSession } from '@/lib/auth-server';
import { ConfiguratorProjectPageClient } from './ConfiguratorProjectPageClient';

export default async function ConfiguratorProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  await getServerSession(`/configurator/project/${encodeURIComponent(projectId)}`);

  return <ConfiguratorProjectPageClient projectId={projectId} />;
}
