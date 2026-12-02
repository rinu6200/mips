import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom";
import { useCustomerMasterService } from "@/hooks/useCustomerMasterService";

// Fetch mock
const mockFetch = jest.fn();
global.fetch = mockFetch;

const makeFetchResponse = (body: object, ok = true) =>
  Promise.resolve({ ok, status: ok ? 200 : 500, json: async () => body });

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: 0 }, mutations: { retry: 0 } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

beforeEach(() => {
  mockFetch.mockClear();
});

describe("useCustomerMasterService", () => {
  it("fetches customer master records from API", async () => {
    mockFetch.mockResolvedValue(
      makeFetchResponse({
        success: true,
        table: "starling-account-master",
        count: 1,
        items: [
          {
            accountID: "ACC-001",
            accountName: "Acme Corp",
            notes: null,
          },
        ],
      })
    );

    const { result } = renderHook(() => useCustomerMasterService(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0].accountID).toBe("ACC-001");
    expect(result.current.items[0].id).toBe("ACC-001");
    expect(result.current.tableName).toBe("starling-account-master");
    expect(mockFetch).toHaveBeenCalledWith(
      "/api/admin/customer-master",
      expect.any(Object)
    );
  });

  it("handles and propagates error when API fails", async () => {
    mockFetch.mockResolvedValue(
      makeFetchResponse(
        {
          success: false,
          error: "DynamoDB scan failed: AccessDeniedException",
        },
        false
      )
    );

    const { result } = renderHook(() => useCustomerMasterService(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toContain("AccessDeniedException");
    expect(result.current.items).toHaveLength(0);
  });

  it("handles non-JSON error response from API", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new Error("Invalid JSON");
      },
    });

    const { result } = renderHook(() => useCustomerMasterService(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toContain("Failed to fetch Customer Master records (502)");
    expect(result.current.items).toHaveLength(0);
  });
});
