import { notFound } from 'next/navigation';
import { isConfiguratorConfigIdSegment } from '@/utils/configurator/configId';
import { EmbedConfiguratorClient } from './EmbedConfiguratorClient';

export default async function EmbedConfiguratorPage({
  params,
}: {
  params: Promise<{ configId: string }>;
}) {
  const { configId } = await params;
  if (!isConfiguratorConfigIdSegment(configId)) {
    notFound();
  }

  return <EmbedConfiguratorClient configId={configId} />;
}
