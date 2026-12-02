import { EmbedNewConfigClient } from './EmbedNewConfigClient';

function firstQueryValue(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value[0]?.trim() ?? '';
  return '';
}

export default async function EmbedNewConfigPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;

  return (
    <EmbedNewConfigClient
      projectId={firstQueryValue(sp.projectId)}
      ipId={firstQueryValue(sp.id)}
      initialConfigName={firstQueryValue(sp.name)}
    />
  );
}
