"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { ActionRight, PageHeader, TitleMain } from "@/components/layout/PageHeader";
import { PageContent } from "@/components/layout/PageContent";
import { Button, Heading, Input, Modal, Text, Title } from "@/components/ui";
import {
  useProductComponentExplorer,
} from "@/hooks/useProductComponentExplorer";
import { buildArtifactoryFolderUrl, getArtifactoryRepository } from "@/lib/artifactory";

const getLmdLabel = (productId: string): string => {
  if (productId.endsWith("-1")) return "MIPS";
  if (productId.endsWith("-0")) return "SNPS";
  return "—";
};

const getDisplayedProductId = (productId: string): string =>
  productId.replace(/-1$/, "-0");

export default function ProductComponentExplorer() {
  const [searchValue, setSearchValue] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const {
    products,
    loadedCount,
    totalRecords,
    productsQuery,
    components,
    componentsQuery,
    bofFeatures,
    bofFeaturesQuery,
  } = useProductComponentExplorer(searchQuery, selectedProductId);
  const selectedProduct = products.find(
    (product) => product.productId === selectedProductId,
  );
  const mappedComponents = selectedProduct?.componentsMapped?.length
    ? selectedProduct.componentsMapped.map((mapped, index) => {
        const detail = components.find(
          (component) => component.componentId === mapped.componentId,
        );
        return {
          id: mapped.componentId || detail?.id || `${selectedProduct.productId}-${index}`,
          componentId: mapped.componentId,
          name: mapped.componentName || detail?.name || `Component ${index + 1}`,
          artifactPaths: detail?.artifactPaths || [],
        };
      })
    : components;
  const productError = productsQuery.error?.message;
  const componentError = componentsQuery.error?.message;
  const bofError = bofFeaturesQuery.error?.message;

  useEffect(() => {
    const timeout = setTimeout(() => setSearchQuery(searchValue.trim()), 300);
    return () => clearTimeout(timeout);
  }, [searchValue]);

  useEffect(() => {
    setSelectedProductId("");
  }, [searchQuery]);

  const handleProductListScroll = (
    event: React.UIEvent<HTMLDivElement>,
  ) => {
    const element = event.currentTarget;
    const nearBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight < 96;

    if (
      nearBottom &&
      productsQuery.hasNextPage &&
      !productsQuery.isFetchingNextPage &&
      !productError
    ) {
      void productsQuery.fetchNextPage();
    }
  };

  const artifactoryRepository = selectedProduct
    ? getArtifactoryRepository(selectedProduct, components)
    : null

  return (
    <>
      <PageHeader>
        <TitleMain>
          <div>
            <Title level={3} className="text-foreground dark:text-foreground">
              Product Explorer
            </Title>
            <Text as="p" variant="muted" size="sm" className="mt-1">
                Explore products and their components, including artifact paths and BOF features.
            </Text>
          </div>
        </TitleMain>
        <ActionRight className="w-full md:max-w-[560px]">
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              type="search"
              aria-label="Search by Material ID, product name, product line, or family"
              placeholder="Search Material ID, product name, line, family..."
              value={searchValue}
              onChange={(event) => setSearchValue(event.target.value)}
              icon={Search}
              size="sm"
              containerClassName="w-full"
            />
          </div>
        </ActionRight>
      </PageHeader>

      <PageContent className="py-4 md:py-6">
        <div className="mx-auto max-w-[1600px]">
          <div className="mb-2 flex justify-start">
            <Text as="p" variant="muted" size="sm" weight="bold">
              Total Records: ({loadedCount} / {totalRecords ?? "—"})
            </Text>
          </div>
          <section
            aria-label="Products"
            className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
          >
            <div
              className="max-h-[min(70vh,720px)] min-h-[320px] overflow-auto"
              onScroll={handleProductListScroll}
            >
              <table className="w-full min-w-[1024px] table-fixed border-collapse text-left text-sm">
                <colgroup>
                  <col className="w-[12%]" />
                  <col className="w-[8%]" />
                  <col className="w-[26%]" />
                  <col className="w-[42%]" />
                  <col className="w-[12%]" />
                </colgroup>
                <thead className="sticky top-0 z-10 bg-neutral-10 text-neutral-700 dark:bg-muted dark:text-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-left text-xs font-semibold">
                      Material ID
                    </th>
                    <th scope="col" className="px-3 py-3 text-center text-xs font-semibold">
                      LMD
                    </th>
                    <th scope="col" className="px-4 py-3 text-left text-xs font-semibold">
                      Product / Product Line
                    </th>
                    <th scope="col" className="px-4 py-3 text-left text-xs font-semibold">
                      Components
                    </th>
                    <th scope="col" className="px-4 py-3 text-right text-xs font-semibold">
                      Component Count
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {products.map((product) => {
                    const selected = selectedProductId === product.productId;
                    return (
                      <tr
                        key={product.productId}
                        className={`transition-colors hover:bg-neutral-10 dark:hover:bg-muted ${
                          selected ? "bg-neutral-10 dark:bg-muted" : "bg-card"
                        }`}
                      >
                        <td className="whitespace-nowrap px-4 py-3.5 align-middle font-medium text-brand-primary">
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setSelectedProductId(product.productId)}
                            className="rounded-sm text-left font-medium text-brand-primary outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
                          >
                            {getDisplayedProductId(product.productId)}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-center align-middle font-medium text-foreground">
                          {getLmdLabel(product.productId)}
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          <Text
                            as="p"
                            size="sm"
                            weight="semibold"
                            className="break-words text-foreground"
                          >
                            {product.name || "—"}
                          </Text>
                          <Text
                            as="p"
                            variant="muted"
                            size="xs"
                            className="mt-1 break-words"
                          >
                            {[product.productLine, product.productFamily]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </Text>
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          {product.componentsMapped?.length ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {product.componentsMapped.map((component) => (
                                <span
                                  key={component.componentId}
                                  className="inline-flex max-w-full min-w-0 items-center rounded-md border border-accent-teal/30 bg-accent-teal/10 px-2.5 py-1.5 text-xs font-medium leading-4 text-foreground dark:border-accent-teal/40 dark:bg-accent-teal/15"
                                  title={component.componentName}
                                >
                                  <span className="break-words text-foreground">
                                    {component.componentName}
                                  </span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <Text variant="muted" size="xs">
                              No Components
                            </Text>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right align-middle font-medium text-foreground">
                          {product.componentCount}
                        </td>
                      </tr>
                    );
                  })}
                  {productsQuery.isLoading && (
                    <tr>
                      <td colSpan={5} className="px-4 py-12 text-center">
                        <Text
                          as="p"
                          display="flex"
                          variant="muted"
                          size="sm"
                          className="items-center justify-center gap-2"
                        >
                          <Loader2 aria-hidden="true" size={18} className="animate-spin" />
                          Loading products...
                        </Text>
                      </td>
                    </tr>
                  )}
                  {!productsQuery.isLoading &&
                    !productsQuery.isFetchingNextPage &&
                    productError &&
                    products.length === 0 && (
                      <tr>
                        <td colSpan={5} role="alert" className="px-4 py-8 text-center">
                          <Text as="p" variant="danger" size="sm">
                            {productError}
                          </Text>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void productsQuery.refetch()}
                            className="mt-2"
                          >
                            Try again
                          </Button>
                        </td>
                      </tr>
                    )}
                  {!productsQuery.isLoading &&
                    !productsQuery.isFetchingNextPage &&
                    !productError &&
                    products.length === 0 &&
                    !productsQuery.hasNextPage && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center">
                          <Text as="p" variant="muted" size="sm">
                            No products found.
                          </Text>
                        </td>
                      </tr>
                    )}
                  {productsQuery.isFetchingNextPage && (
                    <tr>
                      <td colSpan={5} className="px-4 py-3 text-center">
                        <Text
                          as="p"
                          display="flex"
                          variant="muted"
                          size="xs"
                          className="items-center justify-center gap-2"
                        >
                          <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                          Loading more products...
                        </Text>
                      </td>
                    </tr>
                  )}
                  {!productsQuery.isLoading &&
                    !productsQuery.isFetchingNextPage &&
                    !productError &&
                    productsQuery.hasNextPage && (
                      <tr>
                        <td colSpan={5} className="px-4 py-3 text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void productsQuery.fetchNextPage()}
                          >
                            Load more
                          </Button>
                        </td>
                      </tr>
                    )}
                  {!productsQuery.isFetchingNextPage &&
                    productError &&
                    products.length > 0 && (
                      <tr>
                        <td colSpan={5} role="alert" className="px-4 py-3 text-center">
                          <Text variant="danger" size="xs">
                            {productError}
                          </Text>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => void productsQuery.fetchNextPage()}
                            className="ml-2"
                          >
                            Retry
                          </Button>
                        </td>
                      </tr>
                    )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </PageContent>
      <Modal
        isOpen={Boolean(selectedProduct)}
        onClose={() => setSelectedProductId("")}
        title="Product Details"
        maxWidth="max-w-3xl"
      >
        {selectedProduct && (
          <div className="space-y-5 p-5 sm:p-6">
            <div>
              <Heading level={3} className="break-words font-semibold">
                {selectedProduct.name || "Unnamed product"}
              </Heading>
              <div className="mt-3 flex flex-wrap gap-2">
                <span className="rounded-full border border-brand-primary/20 bg-neutral-10 px-2.5 py-1 text-xs font-semibold text-brand-primary dark:bg-muted">
                  {getDisplayedProductId(selectedProduct.productId)}
                </span>
                <span className="rounded-full border border-border bg-neutral-10 px-2.5 py-1 text-xs text-foreground dark:bg-muted">
                  LMD: {getLmdLabel(selectedProduct.productId)}
                </span>
              </div>
            </div>

            <dl className="grid gap-3 rounded-lg border border-border bg-neutral-10 p-4 dark:bg-muted/30 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-muted-foreground">Product Line</dt>
                <dd className="mt-1 text-sm font-medium text-foreground">
                  {selectedProduct.productLine || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Family</dt>
                <dd className="mt-1 text-sm font-medium text-foreground">
                  {selectedProduct.productFamily || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Component Count</dt>
                <dd className="mt-1 text-sm font-medium text-foreground">
                  {selectedProduct.componentCount}
                </dd>
              </div>
            </dl>

            <section aria-labelledby="mapped-components-heading">
              <div className="mb-3 flex items-center justify-between gap-2">
                <Title level={4} id="mapped-components-heading">
                  Components
                </Title>
                {componentsQuery.isFetching && (
                  <Text
                    display="flex"
                    variant="muted"
                    size="xs"
                    className="items-center gap-2"
                  >
                    <Loader2 aria-hidden="true" size={14} className="animate-spin" />
                    Loading artifact details...
                  </Text>
                )}
              </div>

              {componentError && (
                <div role="alert" className="mb-3 rounded-lg border border-status-danger/30 bg-status-danger/5 p-3">
                  <Text as="p" variant="danger" size="sm">
                    {componentError}
                  </Text>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void componentsQuery.refetch()}
                    className="mt-1"
                  >
                    Try again
                  </Button>
                </div>
              )}

              {mappedComponents.length > 0 ? (
                <ul className="space-y-3">
                  {mappedComponents.map((component) => (
                    <li
                      key={component.id}
                      className="rounded-lg border border-border p-4"
                    >
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <Heading level={4} className="font-semibold">
                          {component.name}
                        </Heading>
                        {component.componentId && (
                          <Text variant="muted" size="xs">
                            ID: {component.componentId}
                          </Text>
                        )}
                      </div>
                      {component.artifactPaths.length > 0 ? (
                        <div className="mt-3 border-t border-border pt-2">
                          <Text
                            as="p"
                            variant="muted"
                            size="xs"
                            weight="medium"
                            className="mb-1"
                          >
                            Artifact Paths
                          </Text>
                          <ul className="space-y-1">
                            {component.artifactPaths.map((path, index) => {
                              const folderUrl = artifactoryRepository
                                ? buildArtifactoryFolderUrl(path, artifactoryRepository)
                                : null;
                              return (
                                <li
                                  key={`${component.id}-${index}`}
                                  className="break-all rounded-md bg-neutral-10 px-2 py-1 font-mono text-xs leading-relaxed text-neutral-700 dark:bg-muted dark:text-muted-foreground"
                                >
                                  {folderUrl ? (
                                    <a
                                      href={folderUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-brand-primary underline underline-offset-2 hover:text-brand-primary/80"
                                    >
                                      {path}
                                    </a>
                                  ) : (
                                    <span>{path || "Invalid artifact path"}</span>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : (
                        <Text as="p" variant="muted" size="xs" className="mt-2">
                          {componentsQuery.isFetching
                            ? "Loading artifact paths..."
                            : "No artifact paths available."}
                        </Text>
                      )}
                    </li>
                  ))}
                </ul>
              ) : componentsQuery.isLoading ? (
                <Text
                  as="p"
                  display="flex"
                  variant="muted"
                  size="sm"
                  className="items-center gap-2"
                >
                  <Loader2 aria-hidden="true" size={17} className="animate-spin" />
                  Loading components...
                </Text>
              ) : (
                <Text as="p" variant="muted" size="sm">
                  No mapped components found.
                </Text>
              )}
            </section>

            <section aria-labelledby="bof-features-heading">
              <div className="mb-3 flex items-center justify-between gap-2">
                <Title level={4} id="bof-features-heading">
                  BOF Features
                </Title>
                {bofFeaturesQuery.isFetching && (
                  <Text
                    display="flex"
                    variant="muted"
                    size="xs"
                    className="items-center gap-2"
                  >
                    <Loader2 aria-hidden="true" size={14} className="animate-spin" />
                    Loading BOF features...
                  </Text>
                )}
              </div>

              {bofError && (
                <div role="alert" className="mb-3 rounded-lg border border-status-danger/30 bg-status-danger/5 p-3">
                  <Text as="p" variant="danger" size="sm">
                    {bofError}
                  </Text>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void bofFeaturesQuery.refetch()}
                    className="mt-1"
                  >
                    Try again
                  </Button>
                </div>
              )}

              {bofFeatures.length > 0 ? (
                <ul className="space-y-2">
                  {bofFeatures.map((feature, index) => (
                    <li
                      key={`${feature.name}-${feature.versions}-${feature.versionDescription}-${index}`}
                      className="rounded-lg border border-border p-3"
                    >
                      <Heading level={4} className="break-words font-semibold">
                        {feature.name || "Unnamed feature"}
                      </Heading>
                      <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                        <div>
                          <dt className="text-xs text-muted-foreground">Version</dt>
                          <dd className="mt-0.5 break-words text-foreground">{feature.versions || "—"}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Version Description</dt>
                          <dd className="mt-0.5 break-words text-foreground">{feature.versionDescription || "—"}</dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              ) : bofFeaturesQuery.isLoading ? (
                <Text
                  as="p"
                  display="flex"
                  variant="muted"
                  size="sm"
                  className="items-center gap-2"
                >
                  <Loader2 aria-hidden="true" size={17} className="animate-spin" />
                  Loading BOF features...
                </Text>
            ) : !bofError ? (
                <Text as="p" variant="muted" size="sm">
                  No BOF features found.
                </Text>
              ) : null}
            </section>
          </div>
        )}
      </Modal>
    </>
  );
}
