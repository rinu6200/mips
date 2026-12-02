import { getServerSession } from '@/lib/auth-server';
import { ConfiguratorNewConfigPageClient } from './ConfiguratorNewConfigPageClient';

export default async function ConfiguratorNewConfigPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { projectId } = await params;
  await getServerSession(`/configurator/project/${encodeURIComponent(projectId)}/new`);
  const sp = await searchParams;
  const raw = sp.id;
  const ipId = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw[0] : undefined;
  const nameRaw = sp.name;
  const initialConfigName =
    typeof nameRaw === 'string'
      ? nameRaw
      : Array.isArray(nameRaw)
        ? nameRaw[0]
        : undefined;

  return (
    <ConfiguratorNewConfigPageClient
      projectId={projectId}
      serverProjectName={null}
      ipId={ipId}
      initialConfigName={initialConfigName}
    />
  );
}
