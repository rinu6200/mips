import React from 'react';
import type { Metadata } from 'next';
import { getServerSession } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import { getJiraConfig } from "@/lib/jiraConfig";
import { getNavAccessType } from "@/utils/navAccess";
export const metadata: Metadata = {
    title: 'Atlas Portal Knowledge Base',
};

export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ slug?: string[] }> }) {
    const resolvedParams = await params;

    const intendedPath =
        resolvedParams?.slug && resolvedParams.slug.length > 0
            ? `/knowledge-base/${resolvedParams.slug.join("/")}`
            : "/knowledge-base";

    const session = await getServerSession(intendedPath);

    const groups = Array.isArray(session.groups) ? session.groups : [];

    const config = await getJiraConfig();

    const navAccessType = getNavAccessType(
        groups,
        config,
    );
    if (
        (navAccessType === "ACCESS_ONLY" ||
            navAccessType === "EVAL_USER") &&
        !session.canViewTrainingVideos
    ) {
        redirect("/unauthorized?reason=knowledge_base");
    }
    return <>{children}</>;
}
