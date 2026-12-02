import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useGetArtifactoryTokens } from "@/hooks/artifactory/useGetArtifactoryTokens";
import { getArtifactoryTokens } from "@/lib/artifactory_tokens";

jest.mock("@/lib/artifactory_tokens");

const mockedGetTokens = getArtifactoryTokens as jest.MockedFunction<typeof getArtifactoryTokens>;

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("useGetArtifactoryTokens", () => {
  it("executes getArtifactoryTokens via useQuery successfully", async () => {
    mockedGetTokens.mockResolvedValueOnce({
      tokens: [{ id: "tok-1", token: "artifactory-token-abc" }],
    } as any);

    const { result } = renderHook(() => useGetArtifactoryTokens(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockedGetTokens).toHaveBeenCalled();
    expect(result.current.data).toEqual({
      tokens: [{ id: "tok-1", token: "artifactory-token-abc" }],
    });
  });
});

