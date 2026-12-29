import { renderHook, waitFor, act } from "@testing-library/react";
import { useMsal } from "@azure/msal-react";
import {
  useUserSession,
  clearSessionCache,
  refreshSession,
} from "@/hooks/useUserSession";

jest.mock("@azure/msal-react", () => ({
  useMsal: jest.fn(),
}));

const mockedUseMsal = useMsal as jest.MockedFunction<typeof useMsal>;

describe("useUserSession", () => {
  let originalFetch: any;

  beforeEach(() => {
    sessionStorage.clear();
    clearSessionCache();
    originalFetch = global.fetch;
    mockedUseMsal.mockReturnValue({ accounts: [] } as any);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    clearSessionCache();
  });

  it("prefers backend identity and groups over stale MSAL claims", async () => {
    mockedUseMsal.mockReturnValue({
      accounts: [
        {
          name: "Old Name",
          username: "old-name@mips.com",
          idTokenClaims: {
            picture: "https://example.com/avatar.jpg",
            oid: "oid-12345",
            groups: ["Engineering", "Admins"],
            companyName: "MIPS Tech",
            jobTitle: "Senior Architect",
          },
        },
      ],
    } as any);

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        displayName: "John Doe",
        email: "johndoe@mips.com",
        picture: "https://example.com/avatar.jpg",
        accountId: "jira-acc-1",
        accountType: "employee",
        sessionToken: "sec-token-123",
        groups: ["BackendDevs"],
        companyName: "MIPS Tech",
        jobTitle: "Senior Architect",
        canViewTrainingVideos: true,
      }),
    });

    const { result } = renderHook(() => useUserSession());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.user).toEqual({
      name: "John Doe",
      username: "johndoe@mips.com",
      email: "johndoe@mips.com",
      initials: "JD",
      profileImage: "https://example.com/avatar.jpg",
      accountId: "jira-acc-1",
      groups: ["BackendDevs"], // Backend groups override MSAL claims
      company: "MIPS Tech",
      title: "Senior Architect",
      accountType: "employee",
      jiraAccountId: "jira-acc-1",
      isImpersonating: false,
      impersonatedUserId: null,
      impersonatedUserEmail: null,
      canViewTrainingVideos: true,
      canAccessTropos: false,
    });

    expect(result.current.sessionToken).toBe("sec-token-123");
    expect(result.current.hasBackendSession).toBe(true);
  });

  it.each([true, false])("keeps customer identity and impersonation flags (MSAL present: %s)", async (hasMsalAccount) => {
    mockedUseMsal.mockReturnValue({
      ...mockedUseMsal(),
      accounts: hasMsalAccount ? [{
        homeAccountId: "admin-home-id", localAccountId: "admin-id",
        environment: "login.microsoftonline.com", tenantId: "admin-tenant",
        name: "Admin User", username: "admin@mips.com",
        idTokenClaims: { groups: ["Admins"], oid: "admin-id", picture: "admin.png", company: "Admin Company" },
      }] : [],
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        displayName: "Customer User", email: "customer@example.com", groups: [],
        isImpersonating: true, impersonatedUserId: "customer@example.com",
      }),
    });

    const { result } = renderHook(() => useUserSession());
    await waitFor(() => { expect(result.current.loading).toBe(false); });

    expect(result.current.user).toMatchObject({
      name: "Customer User", email: "customer@example.com", groups: [],
      isImpersonating: true, impersonatedUserId: "customer@example.com",
      impersonatedUserEmail: "customer@example.com",
      profileImage: null,
    });
    expect(result.current.user?.accountId).toBeUndefined();
    expect(result.current.user?.company).toBeUndefined();
  });

  it("does not fill missing backend identity fields from a leftover PPA MSAL account", async () => {
    mockedUseMsal.mockReturnValue({
      ...mockedUseMsal(),
      accounts: [{
        homeAccountId: "ppa-home-id", localAccountId: "ppa-id",
        environment: "login.microsoftonline.com", tenantId: "ppa-tenant",
        name: "PPA User", username: "ppa@example.com",
        idTokenClaims: {
          oid: "ppa-id", picture: "ppa-picture.png", groups: ["PPA Group"],
          companyName: "PPA Company", jobTitle: "PPA Title",
        },
      }],
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        displayName: "Portal User", email: "portal@example.com", groups: ["Portal Group"],
        accountId: null, companyName: null, jobTitle: null,
      }),
    });

    const { result } = renderHook(() => useUserSession());
    await waitFor(() => { expect(result.current.loading).toBe(false); });

    expect(result.current.user).toMatchObject({
      name: "Portal User", email: "portal@example.com",
      groups: ["Portal Group"], profileImage: null,
    });
    expect(result.current.user?.accountId).toBeUndefined();
    expect(result.current.user?.company).toBeUndefined();
    expect(result.current.user?.title).toBeUndefined();
  });

  it("does not restore stale MSAL groups when the backend returns no groups", async () => {
    mockedUseMsal.mockReturnValue({
      accounts: [{
        name: "User", username: "user@mips.com",
        idTokenClaims: { groups: ["Admins"] },
      }],
    } as any);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, json: async () => ({ email: "user@mips.com", groups: [] }),
    });

    const { result } = renderHook(() => useUserSession());
    await waitFor(() => { expect(result.current.loading).toBe(false); });

    expect(result.current.user?.groups).toEqual([]);
  });

  it("handles fallback to backend user when no MSAL accounts exist", async () => {
    mockedUseMsal.mockReturnValue({ accounts: [] } as any);

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        displayName: "Alice Smith",
        email: "alice@partner.com",
        picture: "https://partner.com/pic.png",
        account_id: "backend-id-99",
        groups: ["Partners"],
        company: "Partner Corp",
        title: "Lead Consultant",
        accountType: "customer",
      }),
    });

    const { result } = renderHook(() => useUserSession());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.user).toEqual({
      name: "Alice Smith",
      username: "alice@partner.com",
      email: "alice@partner.com",
      initials: "AS",
      profileImage: "https://partner.com/pic.png",
      accountId: "backend-id-99",
      groups: ["Partners"],
      company: "Partner Corp",
      title: "Lead Consultant",
      accountType: "customer",
      jiraAccountId: undefined,
      isImpersonating: false,
      impersonatedUserId: null,
      impersonatedUserEmail: null,
      canViewTrainingVideos: false,
      canAccessTropos: false,
    });
  });

  it("handles single-word names for initials calculation", async () => {
    mockedUseMsal.mockReturnValue({
      accounts: [
        {
          name: "Administrator",
          username: "admin@mips.com",
          idTokenClaims: { sub: "sub-1" },
        },
      ],
    } as any);

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
    });

    const { result } = renderHook(() => useUserSession());

    await waitFor(() => {
      expect(result.current.user?.initials).toBe("AD");
    });
    expect(result.current.user?.accountId).toBe("sub-1");
  });

  it("handles unauthenticated state and clearSessionCache correctly", async () => {
    mockedUseMsal.mockReturnValue({ accounts: [] } as any);

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
    });

    const { result } = renderHook(() => useUserSession());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.user).toBeNull();
    expect(result.current.hasBackendSession).toBe(false);
    expect(result.current.sessionToken).toBeNull();
  });

  it("handles refreshSession explicitly", async () => {
    mockedUseMsal.mockReturnValue({ accounts: [] } as any);

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        displayName: "Refreshed User",
        email: "refreshed@mips.com",
        sessionToken: "new-token-456",
      }),
    });

    await act(async () => {
      await refreshSession();
    });

    const { result } = renderHook(() => useUserSession());
    expect(result.current.user?.name).toBe("Refreshed User");
    expect(result.current.sessionToken).toBe("new-token-456");
  });

  it("covers clearSessionCache with att_log keys, refreshSession failure, concurrent fetches, and module init", async () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => { });

    // 1. clearSessionCache removes att_log keys (lines 53-54)
    sessionStorage.setItem("att_log:test1", "abc");
    sessionStorage.setItem("att_log:test2", "xyz");
    clearSessionCache();
    expect(sessionStorage.getItem("att_log:test1")).toBeNull();

    // 2. refreshSession with res.ok = false (lines 76-77)
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
    });
    await act(async () => {
      await refreshSession();
    });

    // 3. refreshSession throwing error (lines 78-79)
    global.fetch = jest.fn().mockRejectedValueOnce(new Error("Network fail"));
    await act(async () => {
      await refreshSession();
    });

    // 4. Concurrent fetchBackendSession calls triggering activeFetchPromise (lines 123-128)
    let resolveFetch: any;
    global.fetch = jest.fn().mockImplementation(() => new Promise((resolve) => {
      resolveFetch = resolve;
    }));
    clearSessionCache();

    const hook1 = renderHook(() => useUserSession());
    const hook2 = renderHook(() => useUserSession());

    resolveFetch({
      ok: true,
      json: async () => ({
        displayName: "Concurrent User",
        email: "c@mips.com",
      }),
    });

    await waitFor(() => {
      expect(hook1.result.current.loading).toBe(false);
      expect(hook2.result.current.loading).toBe(false);
    });

    // 5. fetchBackendSession rejection (line 149)
    global.fetch = jest.fn().mockRejectedValueOnce(new Error("Fetch crash"));
    clearSessionCache();
    const hookCrash = renderHook(() => useUserSession());
    await waitFor(() => {
      expect(hookCrash.result.current.loading).toBe(false);
    });

    // 6. Module initialization with pre-stored sessionStorage (line 32)
    sessionStorage.setItem("starling_backend_user", JSON.stringify({ displayName: "Stored User" }));
    jest.isolateModules(() => {
      require("@/hooks/useUserSession");
    });

    consoleErrorSpy.mockRestore();
  });
});

