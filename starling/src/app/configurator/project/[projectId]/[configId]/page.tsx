import { notFound } from 'next/navigation';
import { isConfiguratorConfigIdSegment } from '@/utils/configurator/configId';
import { getServerSession } from '@/lib/auth-server';
import { ConfiguratorSavedConfigPageClient } from './ConfiguratorSavedConfigPageClient';

export default async function ConfiguratorSavedConfigPage({
  params,
}: {
  params: Promise<{ projectId: string; configId: string }>;
}) {
  const { projectId, configId } = await params;
  if (!isConfiguratorConfigIdSegment(configId)) {
    notFound();
  }

  await getServerSession(
    `/configurator/project/${encodeURIComponent(projectId)}/${encodeURIComponent(configId)}`
  );

  return (
    <ConfiguratorSavedConfigPageClient
      projectId={projectId}
      serverProjectName={null}
      configId={configId}
    />
  );
}
