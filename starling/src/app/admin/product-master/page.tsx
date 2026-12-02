import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { getServerSession } from "@/lib/auth-server";
import { ProductMasterPage } from "@/components/product-master/ProductDataPage";
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Atlas Portal Product Master',
};

export default async function Page() {
  await getServerSession("/admin/product-master");
  return (
    <DashboardLayout>
      <ProductMasterPage />
    </DashboardLayout>
  );
}
