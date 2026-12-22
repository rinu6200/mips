"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ActionRight, PageHeader, TitleMain } from "../layout/PageHeader";
import { PageContent } from "../layout/PageContent";
import { Title, Text } from "@/components/ui/Typography/Typography";
import { Button } from "@/components/ui/Button/Button";
import { Flex } from "@/components/ui/Flex/Flex";
import { Grid } from "@/components/ui/Grid/Grid";
import { Spin } from "@/components/ui/Spin/Spin";
import { Dropdown } from "@/components/ui/Dropdown/Dropdown";

import { TicketOverviewCard } from "./TicketOverviewCard";
import { JumpBackInCard } from "./JumpBackInCard";
import { NeedsAttentionCard } from "./NeedsAttentionCard";
import { PinnedProjectsCard } from "./PinnedProjectsCard";
import { PinnedTicketsCard } from "./PinnedTicketsCard";
import { PinnedCustomersCard } from "./PinnedCustomersCard";
import { KnowledgeBaseCard } from "./KnowledgeBaseCard";
import { WhatsNewCard } from "./WhatsNewCard";

import jumpBackInData from "@/data/dashboard/jumpBackIn.json";
import needsAttentionData from "@/data/dashboard/needsAttention.json";
import pinnedProjectsData from "@/data/dashboard/pinnedProjects.json";
import pinnedCustomersData from "@/data/dashboard/pinnedCustomers.json";
import knowledgeBaseData from "@/data/dashboard/knowledgeBase.json";

import { Plus, Ticket, Package, Users } from "lucide-react";
import { useTicketService } from "@/hooks/useTicketService";
import { useUserSession } from "@/hooks/useUserSession";
import { isInternalAccount } from "@/lib/accountRole";

import { RestrictedAccessContent } from "./RestrictedAccessContent";

interface DashboardContentProps {
  /** If true, action buttons in the header are rendered but do nothing (no routing). */
  disableNavigation?: boolean;
  isRestricted?: boolean;
}

export default function DashboardContent({
  disableNavigation = false,
  isRestricted = false,
}: DashboardContentProps) {
  const router = useRouter();
  const {
    tickets,
    loading: ticketsLoading,
    hasAccess,
    fetchOrganization,
    fetchTickets,
    fetchCounts,
  } = useTicketService();

  const { user, loading: userLoading } = useUserSession();
  const [dashboardCounts, setDashboardCounts] = React.useState<{ unassigned: number; urgent: number; in_progress: number } | null>(null);

  const isInternal = isInternalAccount(user?.accountType, user?.email, user?.groups);

  const loading = ticketsLoading || userLoading;

  useEffect(() => {
    if (hasAccess) {
      fetchTickets();
      fetchCounts().then(counts => {
        if (counts) setDashboardCounts(counts);
      });
    }
  }, [hasAccess]); // Only trigger when access state changes

  const ticketStats = dashboardCounts
    ? {
      unassigned: dashboardCounts.unassigned,
      urgentTickets: dashboardCounts.urgent,
      inProgress: dashboardCounts.in_progress,
    }
    : { unassigned: 0, urgentTickets: 0, inProgress: 0 };

  const recentTickets = hasAccess
    ? tickets
      .sort((a, b) => new Date(b.createdDate).getTime() - new Date(a.createdDate).getTime())
      .slice(0, 5)
      .map((t) => ({
        id: t.issueKey,
        title: t.summary,
        status: t.status,
        priority: t.priority,
        date: new Date(t.createdDate).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        }),
      }))
    : [];

  if (isRestricted) {
    return <RestrictedAccessContent />;
  }

  return (
    <>
      <PageHeader>
        <TitleMain>
          <Title level={1}>
            &#128075; <span className="font-thin">Welcome,</span> <span className="font-extrabold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">{user?.name?.split(" ")[0] || "User"}</span>
          </Title>
          <Text as="p" size="sm" color="neutral-400">
            Last login{" "}
            {new Date().toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
          </Text>
        </TitleMain>

        {/* <ActionRight>
          {hasAccess && !loading && canCreate && (
            <Dropdown
              trigger={
                <Button variant="primary" icon={Plus}>
                  Create New
                </Button>
              }
              align="right"
              items={
                disableNavigation
                  ? [
                    { label: "Create Request", icon: Ticket },
                    { label: "Create Product", icon: Package },
                    { label: "Create Customer", icon: Users },
                  ]
                  : [
                    {
                      label: "Create Request",
                      icon: Ticket,
                      onClick: () => router.push("/tickets/new"),
                    },
                    { label: "Create Product", icon: Package },
                    { label: "Create Customer", icon: Users },
                  ]
              }
            />
          )}
        </ActionRight> */}
      </PageHeader>

      <PageContent>
        <Grid template={{ base: "1fr", lg: "2fr 1fr" }} gap="1.5rem" align="start">
          <Flex direction="column" gap="1.5rem" justify="start">
            {hasAccess && (
              <TicketOverviewCard
                data={ticketStats}
                isInternal={isInternal}
                loading={loading || !dashboardCounts}
              />
            )}
            <WhatsNewCard />
            {/* <Grid cols={{ base: 1, lg: 2 }} gap="1.5rem" align="start">
              <JumpBackInCard items={jumpBackInData} />
              <NeedsAttentionCard items={needsAttentionData} />
            </Grid>
            <KnowledgeBaseCard items={knowledgeBaseData} /> */}
          </Flex>
          {/* <Flex direction="column" gap="1.5rem">
            {hasAccess && !loading && recentTickets.length > 0 && (
              <PinnedTicketsCard items={recentTickets} />
            )}
            <PinnedProjectsCard items={pinnedProjectsData} />
            <PinnedCustomersCard items={pinnedCustomersData} />
          </Flex> */}
        </Grid>
      </PageContent>
    </>
  );
}
