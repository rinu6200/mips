jest.unmock("@/context/JiraContext");

import React from "react";
import { render, screen, act, waitFor, renderHook } from "@testing-library/react";
import { JiraProvider, useJira } from "@/context/JiraContext";
import { useUserSession } from "@/hooks/useUserSession";
import { http } from "@/lib/http";

jest.mock("@/hooks/useUserSession");
jest.mock("@/lib/http");

const mockedUseUserSession = useUserSession as jest.MockedFunction<typeof useUserSession>;
const mockedHttp = http as jest.Mocked<typeof http>;

function TestConsumer() {
  const {
    organizations,
    hasAccess,
    loading,
    configLoading,
    organizationLoading,
    error,
    sessionToken,
    config,
    refreshAccess,
  } = useJira();

  return (
    <div>
      <span data-testid="loading">{loading ? "loading" : "ready"}</span>
      <span data-testid="org-loading">{organizationLoading ? "org-loading" : "org-ready"}</span>
      <span data-testid="config-loading">{configLoading ? "config-loading" : "config-ready"}</span>
      <span data-testid="has-access">{hasAccess ? "access-granted" : "access-denied"}</span>
      <span data-testid="error">{error || "no-error"}</span>
      <span data-testid="token">{sessionToken || "no-token"}</span>
      <span data-testid="config-product">{config?.products?.[0] || "no-product"}</span>
      <span data-testid="orgs-count">{organizations.length}</span>
      <button onClick={() => refreshAccess()}>Refresh</button>
    </div>
  );
}

describe("JiraContext", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("throws error when useJira is used outside JiraProvider", () => {
    expect(() => renderHook(() => useJira())).toThrow("Must be used within a Provider");
  });

  it("does not fetch when session is loading", () => {
    mockedUseUserSession.mockReturnValue({
      user: null,
      loading: true,
      sessionToken: null,
    } as any);

    render(
      <JiraProvider>
        <TestConsumer />
      </JiraProvider>
    );

    expect(screen.getByTestId("loading")).toHaveTextContent("loading");
    expect(mockedHttp.get).not.toHaveBeenCalled();
  });

  it("stops loading without fetching if user is not logged in", () => {
    mockedUseUserSession.mockReturnValue({
      user: null,
      loading: false,
      sessionToken: null,
    } as any);

    render(
      <JiraProvider>
        <TestConsumer />
      </JiraProvider>
    );

    expect(screen.getByTestId("loading")).toHaveTextContent("ready");
    expect(mockedHttp.get).not.toHaveBeenCalled();
  });

  it("successfully fetches organizations and config when user is authenticated", async () => {
    mockedUseUserSession.mockReturnValue({
      user: { username: "alice@mips.com" },
      loading: false,
      sessionToken: "token-123",
    } as any);

    mockedHttp.get.mockImplementation((url: string) => {
      if (url === "/api/jira/organization") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            organizations: [{ id: "org-1", name: "Acme Corp" }],
          }),
        } as any);
      }
      if (url === "/api/jira/config") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            products: ["MIPS I8500"],
            severities: ["High"],
          }),
        } as any);
      }
      return Promise.reject(new Error("Unknown URL"));
    });

    render(
      <JiraProvider>
        <TestConsumer />
      </JiraProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("ready");
    });

    expect(screen.getByTestId("has-access")).toHaveTextContent("access-granted");
    expect(screen.getByTestId("orgs-count")).toHaveTextContent("1");
    expect(screen.getByTestId("config-product")).toHaveTextContent("MIPS I8500");
    expect(screen.getByTestId("token")).toHaveTextContent("token-123");
    expect(screen.getByTestId("error")).toHaveTextContent("no-error");
  });

  it("handles 403 Forbidden on organization endpoint", async () => {
    mockedUseUserSession.mockReturnValue({
      user: { username: "external@vendor.com" },
      loading: false,
      sessionToken: "token-456",
    } as any);

    mockedHttp.get.mockImplementation((url: string) => {
      if (url === "/api/jira/organization") {
        return Promise.resolve({
          ok: false,
          status: 403,
          json: async () => ({}),
        } as any);
      }
      if (url === "/api/jira/config") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => null,
        } as any);
      }
      return Promise.reject(new Error("Unknown URL"));
    });

    render(
      <JiraProvider>
        <TestConsumer />
      </JiraProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("ready");
    });

    expect(screen.getByTestId("has-access")).toHaveTextContent("access-denied");
    expect(screen.getByTestId("orgs-count")).toHaveTextContent("0");
  });

  it("handles empty organizations list", async () => {
    mockedUseUserSession.mockReturnValue({
      user: { username: "user@mips.com" },
      loading: false,
      sessionToken: "tok",
    } as any);

    mockedHttp.get.mockImplementation((url: string) => {
      if (url === "/api/jira/organization") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            organizations: [],
          }),
        } as any);
      }
      if (url === "/api/jira/config") {
        return Promise.resolve({
          ok: false,
          status: 500,
          json: async () => ({}),
        } as any);
      }
      return Promise.reject(new Error("Unknown URL"));
    });

    render(
      <JiraProvider>
        <TestConsumer />
      </JiraProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("ready");
    });

    expect(screen.getByTestId("has-access")).toHaveTextContent("access-denied");
    expect(screen.getByTestId("orgs-count")).toHaveTextContent("0");
  });

  it("handles network failure and sets error message", async () => {
    mockedUseUserSession.mockReturnValue({
      user: { username: "user@mips.com" },
      loading: false,
      sessionToken: "tok",
    } as any);

    mockedHttp.get.mockRejectedValue(new Error("Network connection dropped"));

    render(
      <JiraProvider>
        <TestConsumer />
      </JiraProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("ready");
    });

    expect(screen.getByTestId("error")).toHaveTextContent("Network connection dropped");
    expect(screen.getByTestId("has-access")).toHaveTextContent("access-denied");
  });

  it("refreshes access when refreshAccess is invoked", async () => {
    mockedUseUserSession.mockReturnValue({
      user: { username: "user@mips.com" },
      loading: false,
      sessionToken: "tok",
    } as any);

    mockedHttp.get.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, organizations: [] }),
    } as any);

    render(
      <JiraProvider>
        <TestConsumer />
      </JiraProvider>
    );

    await waitFor(() => {
      expect(mockedHttp.get).toHaveBeenCalledTimes(2);
    });

    await act(async () => {
      screen.getByText("Refresh").click();
    });

    expect(mockedHttp.get).toHaveBeenCalledTimes(4);
  });
});
