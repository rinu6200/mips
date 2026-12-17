import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Header } from "@/components/layout/Header";
import { MobileDrawer } from "@/components/layout/MobileDrawer";
import { API_ENDPOINTS } from "@/config/api";

jest.unmock("@/hooks/useAdminAccess");

let mockEmail: string | undefined = "assigned@example.com";
let mockApprover = false;
jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: () => ({
    user: mockEmail ? { email: mockEmail, groups: [], initials: "GA" } : null,
    loading: false,
  }),
}));
jest.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/hooks/useTicketService", () => ({ useTicketService: () => ({ hasAccess: true, loading: false }) }));
jest.mock("@/hooks/useFeatureFlag", () => ({ useFeatureFlag: () => ({ enabled: true }) }));
jest.mock("@/hooks/useAccessPermissions", () => ({ useIsAccessApprover: () => ({ data: mockApprover }) }));
jest.mock("@/context/JiraContext", () => ({ useJira: () => ({ config: {}, configLoading: false, hasAccess: true }) }));
jest.mock("@/components/ui", () => ({ Logo: () => <span>Atlas Portal</span>, Tooltip: ({ children }: any) => children }));
jest.mock("@/components/ui/Dropdown/Dropdown", () => ({
  Dropdown: ({ trigger, children }: any) => <div>{trigger}{children}</div>,
}));
jest.mock("@/components/layout/ProfileDropdown", () => ({ ProfileDropdown: () => null }));
jest.mock("@/components/release-notes/ReleaseNotesModal", () => ({ ReleaseNotesModal: () => null }));

const originalFetch = global.fetch;
let client: QueryClient;
let fetchMock: jest.Mock;

beforeEach(() => {
  mockEmail = "assigned@example.com";
  mockApprover = false;
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  fetchMock = jest.fn().mockResolvedValue({
    ok: true, status: 200, json: async () => ({ role: "group_admin", managedGroupIds: ["group-1"] }),
  });
  global.fetch = fetchMock;
});

afterEach(() => {
  client.clear();
  global.fetch = originalFetch;
});

function navigation(mobile: boolean, restricted = false) {
  return <QueryClientProvider client={client}>
    {mobile
      ? <MobileDrawer isOpen onClose={() => {}} activeTab="Admin Panel" isRestrictedView={restricted} />
      : <Header isRestrictedView={restricted} />}
  </QueryClientProvider>;
}

describe.each([false, true])("Admin navigation (mobile=%s)", (mobile) => {
  it("shows assigned Group Admins without any Entra admin group, but not global tools", async () => {
    render(navigation(mobile));
    expect(await screen.findByRole("link", { name: "Admin Panel" })).toHaveAttribute("href", "/admin");
    expect(screen.queryByRole("link", { name: "Product Master" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Customer Master" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Product Explorer" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Access Approvals" })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(API_ENDPOINTS.ADMIN_CONTEXT, expect.objectContaining({
      method: "POST", credentials: "include", body: "{}",
    }));
  });

  it.each(["super_admin", "read_only_admin"])("retains global links for %s", async (role) => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ role }) });
    render(navigation(mobile));
    expect(await screen.findByRole("link", { name: "Admin Panel" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Product Master" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Customer Master" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Product Explorer" })).toHaveAttribute("href", "/product-explorer");
  });

  it.each([401, 403, 500])("hides admin links on HTTP %s", async (status) => {
    fetchMock.mockResolvedValue({ ok: false, status });
    render(navigation(mobile));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByRole("link", { name: "Admin Panel" })).not.toBeInTheDocument();
    expect(screen.queryByText("Admin")).not.toBeInTheDocument();
  });

  it("keeps access approval permissions separate", async () => {
    mockApprover = true;
    render(navigation(mobile));
    expect(await screen.findByRole("link", { name: "Admin Panel" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Access Approvals" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Product Master" })).not.toBeInTheDocument();
  });

  it("does not leak cached admin access to a different user", async () => {
    const { rerender } = render(navigation(mobile));
    await screen.findByRole("link", { name: "Admin Panel" });
    mockEmail = "ordinary@example.com";
    fetchMock.mockResolvedValue({ ok: false, status: 403 });
    rerender(navigation(mobile));
    expect(screen.queryByRole("link", { name: "Admin Panel" })).not.toBeInTheDocument();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByRole("link", { name: "Admin Panel" })).not.toBeInTheDocument();
  });

  it("picks up assignment changes when the context is refreshed", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 });
    render(navigation(mobile));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ role: "group_admin" }) });
    await act(async () => { await client.invalidateQueries({ queryKey: ["admin-context"] }); });
    expect(await screen.findByRole("link", { name: "Admin Panel" })).toBeInTheDocument();
    fetchMock.mockResolvedValue({ ok: false, status: 403 });
    await act(async () => { await client.invalidateQueries({ queryKey: ["admin-context"] }); });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Admin Panel" })).not.toBeInTheDocument());
  });

  it("does not fetch admin context in restricted views or when signed out", () => {
    const { rerender } = render(navigation(mobile, true));
    expect(fetchMock).not.toHaveBeenCalled();
    mockEmail = undefined;
    rerender(navigation(mobile));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Admin Panel" })).not.toBeInTheDocument();
  });
});