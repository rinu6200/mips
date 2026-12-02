import ProductDetailClient from "@/components/download-hub/ProductDetailClient";

export default async function Page({
  searchParams,
}: {
  searchParams?: Promise<{ siteId?: string }>;
}) {
  const params = await searchParams;
  const siteId = params?.siteId || "";

  return (
    <div className="w-full">
      <ProductDetailClient productId={siteId} />
    </div>
  );
}
