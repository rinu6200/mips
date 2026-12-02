import { ArticlePage } from "@/components/knowledge-base/ArticlePage";
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Knowledge Base',
};

export default async function Page({ params }: { params: Promise<{ slug: string[] }> }) {
  const resolvedParams = await params;
  return <ArticlePage slug={resolvedParams.slug} />;
}
