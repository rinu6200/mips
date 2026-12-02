"use client";

import React from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { TitleMain, PageHeader } from "@/components/layout/PageHeader";
import { PageContent } from "@/components/layout/PageContent";
import { AdminTabs } from "./AdminTabs";
import { Title } from "@/components/ui";

export default function AdminPage() {
  return (
    <DashboardLayout>
      <PageHeader sticky={true}>
        <TitleMain>
          <Title level={1}>Admin</Title>
        </TitleMain>
      </PageHeader>
      <PageContent>
        <AdminTabs />
      </PageContent>
    </DashboardLayout>
  );
}
