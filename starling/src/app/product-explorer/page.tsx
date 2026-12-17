import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { getServerSession } from "@/lib/auth-server";
import ProductComponentExplorer from "./ProductExplorer";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Product Component Explorer",
};

export default async function Page() {
  await getServerSession("/product-explorer");

  return (
    <DashboardLayout>
      <ProductComponentExplorer />
    </DashboardLayout>
  );
}