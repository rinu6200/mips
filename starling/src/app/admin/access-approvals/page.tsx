import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { getServerSession } from "@/lib/auth-server";
import { AccessApprovalsPage } from "@/components/access-approvals/AccessApprovalsPage";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Atlas Portal Access Approvals",
};

export default async function Page() {
  await getServerSession("/admin/access-approvals");
  return (
    <DashboardLayout>
      <AccessApprovalsPage />
    </DashboardLayout>
  );
}
