import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PageContent } from "@/components/layout/PageContent";
import { InternalAccessRequest } from "@/components/dashboard/access-request/InternalAccessRequest";
import { getServerSession } from "@/lib/auth-server";
import { isInternalRequestEmail } from "@/lib/accountRole";

export const metadata: Metadata = { title: "Atlas Portal Request Access" };

export default async function Page() {
  const session = await getServerSession("/request-access");
  if (!isInternalRequestEmail(session.email)) redirect("/unauthorized");
  return (
    <DashboardLayout>
      <PageContent>
        <InternalAccessRequest />
      </PageContent>
    </DashboardLayout>
  );
}