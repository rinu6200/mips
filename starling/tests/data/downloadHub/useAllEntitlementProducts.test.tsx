import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAllEntitlementProducts } from "@/data/downloadHub/useAllEntitlementProducts";
import { fetchAllPagesSequential } from "@/data/downloadHub/fetchers";

jest.mock("@/data/downloadHub/fetchers");

const mockedFetchSequential = fetchAllPagesSequential as jest.MockedFunction<typeof fetchAllPagesSequential>;

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("useAllEntitlementProducts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("does not fetch when siteId is omitted or enabled is false", () => {
    const { result } = renderHook(() => useAllEntitlementProducts(undefined, true), {
      wrapper: createWrapper(),
    });
    expect(result.current.isLoading).toBe(false);
    expect(mockedFetchSequential).not.toHaveBeenCalled();
  });

  it("fetches items sequentially and builds sorted product hierarchy tree", async () => {
    mockedFetchSequential.mockResolvedValueOnce([
      {
        productId: "p-2",
        name: "MetaWare 2.0",
        productLine: "Compilers",
        productFamily: "MetaWare",
      },
      {
        productId: "p-1",
        name: "MetaWare 1.0",
        productLine: "Compilers",
        productFamily: "MetaWare",
      },
      {
        productId: "p-3",
        name: "MIPS Core",
        productLine: "Processors",
        productFamily: "RISC-V",
      },
    ]);

    const { result } = renderHook(() => useAllEntitlementProducts("SITE-001"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockedFetchSequential).toHaveBeenCalledWith("SITE-001");
    const tree = result.current.data;
    expect(tree?.length).toBe(2);

    const compilersLine = tree?.find((l) => l.name === "Compilers");
    expect(compilersLine?.family[0].name).toBe("MetaWare");
    // Sorted alphabetically
    expect(compilersLine?.family[0].products[0].name).toBe("MetaWare 1.0");
    expect(compilersLine?.family[0].products[1].name).toBe("MetaWare 2.0");
  });

  it("handles nullish productLine, productFamily, and names when building tree", async () => {
    mockedFetchSequential.mockResolvedValueOnce([
      {
        productId: "p-null-1",
        name: undefined as any,
        productLine: null as any,
        productFamily: null as any,
      },
      {
        productId: "p-null-2",
        name: null as any,
        productLine: undefined,
        productFamily: undefined,
      },
    ]);

    const { result } = renderHook(() => useAllEntitlementProducts("SITE-001"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    const tree = result.current.data;
    expect(tree?.length).toBe(1);
    expect(tree?.[0].name).toBe("Unknown Line");
    expect(tree?.[0].family[0].name).toBe("General");
    expect(tree?.[0].family[0].products.length).toBe(2);
  });
});

