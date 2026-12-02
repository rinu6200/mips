import ProductDetailClient from "@/components/download-hub/ProductDetailClient";

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  if (slug && slug.length <= 2) return null;
  const productId = slug[slug.length - 1];

  return (
    <div className="w-full">
      <ProductDetailClient productId={productId} />
    </div>
  );
}
