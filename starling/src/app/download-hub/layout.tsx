import DownloadHubHeader from "@/components/download-hub/DownloadHubHeader";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageContent } from "@/components/layout/PageContent";
import { getServerSession } from "@/lib/auth-server";
import React from "react";
import { redirect } from "next/navigation";
import type { Metadata } from 'next';
import { getJiraConfig } from "@/lib/jiraConfig";
import { getNavAccessType } from "@/utils/navAccess";

export const metadata: Metadata = {
  title: 'Atlas Portal Download Hub',
};
export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug?: string[] }>;
}) {
  const resolvedParams = await params;
  const intendedPath =
    resolvedParams?.slug && resolvedParams.slug.length > 0
      ? `/download-hub/${ resolvedParams.slug.join("/") }`
      : "/download-hub";
  const session = await getServerSession(intendedPath);
  const groups = Array.isArray(session.groups) ? session.groups : [];

  const config = await getJiraConfig();

  const navAccessType = getNavAccessType(
    groups,
    config,
  );

  if (navAccessType === "ACCESS_ONLY") {
    redirect("/unauthorized?reason=download_hub");
  }
  return (
    <DashboardLayout>
      <PageContent className="flex flex-col gap-y-4">
        <DownloadHubHeader />
        <div className="w-full">
          {children}
        </div>
      </PageContent>
    </DashboardLayout>
  );
}
