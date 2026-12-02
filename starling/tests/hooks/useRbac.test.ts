import { renderHook, act } from "@testing-library/react";
import { useMsal } from "@azure/msal-react";
import { useRbac } from "@/hooks/useRbac";
import { http } from "@/lib/http";
import { API_ENDPOINTS } from "@/config/api";

jest.mock("@azure/msal-react", () => ({
  useMsal: jest.fn(),
}));
jest.mock("@/lib/http");

const mockedUseMsal = useMsal as jest.MockedFunction<typeof useMsal>;
const mockedHttp = http as jest.Mocked<typeof http>;

describe("useRbac", () => {
  const mockAcquireTokenSilent = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseMsal.mockReturnValue({
      instance: {
        acquireTokenSilent: mockAcquireTokenSilent,
      },
      accounts: [
        {
          username: "alice@mips.com",
        },
      ],
    } as any);
  });

  it("successfully verifies group access when token is acquired and backend confirms access", async () => {
    mockAcquireTokenSilent.mockResolvedValueOnce({
      idToken: "mock-jwt-token",
    });

    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        hasAccess: true,
        user: { mail: "alice@mips.com", displayName: "Alice" },
        groups: [{ id: "grp-1", displayName: "Admins" }],
      }),
    } as any);

    const { result } = renderHook(() => useRbac());

    let checkPromise: any;
    await act(async () => {
      checkPromise = await result.current.checkAccess("Admins");
    });

    expect(mockAcquireTokenSilent).toHaveBeenCalledWith({
      scopes: ["User.Read"],
      account: { username: "alice@mips.com" },
    });

    expect(mockedHttp.post).toHaveBeenCalledWith(API_ENDPOINTS.CHECK_ACCESS, {
      idToken: "mock-jwt-token",
      groupName: "Admins",
    });

    expect(checkPromise).toEqual({
      hasAccess: true,
      user: { mail: "alice@mips.com", displayName: "Alice" },
      groups: [{ id: "grp-1", displayName: "Admins" }],
    });
    expect(result.current.isChecking).toBe(false);
  });

  it("returns hasAccess: false when no authenticated user is found", async () => {
    mockedUseMsal.mockReturnValue({
      instance: { acquireTokenSilent: mockAcquireTokenSilent },
      accounts: [],
    } as any);

    const { result } = renderHook(() => useRbac());

    let res: any;
    await act(async () => {
      res = await result.current.checkAccess("Admins");
    });

    expect(res).toEqual({ hasAccess: false });
    expect(mockAcquireTokenSilent).not.toHaveBeenCalled();
  });

  it("returns hasAccess: false when backend check returns 403 or error", async () => {
    mockAcquireTokenSilent.mockResolvedValueOnce({
      idToken: "mock-jwt-token",
    });

    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ error: "Forbidden access" }),
    } as any);

    const { result } = renderHook(() => useRbac());

    let res: any;
    await act(async () => {
      res = await result.current.checkAccess("SuperAdmin");
    });

    expect(res).toEqual({ hasAccess: false });
  });
});

