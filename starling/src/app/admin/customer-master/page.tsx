import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { getServerSession } from "@/lib/auth-server";
import { CustomerMasterPage } from "@/components/customer-master/CustomerMasterPage";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Atlas Portal Customer Master",
};

export default async function Page() {
  await getServerSession("/admin/customer-master");
  return (
    <DashboardLayout>
      <CustomerMasterPage />
    </DashboardLayout>
  );
}
