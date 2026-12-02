import { renderHook, act } from "@testing-library/react";
import { useMsal } from "@azure/msal-react";
import { useUserManagement } from "@/hooks/useUserManagement";
import { http } from "@/lib/http";
import { API_ENDPOINTS } from "@/config/api";

jest.mock("@azure/msal-react", () => ({
  useMsal: jest.fn(),
}));
jest.mock("@/lib/http");

const mockedUseMsal = useMsal as jest.MockedFunction<typeof useMsal>;
const mockedHttp = http as jest.Mocked<typeof http>;

describe("useUserManagement", () => {
  const mockAcquireTokenSilent = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseMsal.mockReturnValue({
      instance: { acquireTokenSilent: mockAcquireTokenSilent },
      accounts: [{ username: "bob@mips.com" }],
    } as any);
  });

  it("successfully onboards user by acquiring MSAL token and posting to onboarding endpoint", async () => {
    mockAcquireTokenSilent.mockResolvedValueOnce({
      idToken: "acquired-token",
    });

    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        created: true,
        message: "User onboarded successfully",
        groups: { added: ["GRP-1"], failed: [] },
      }),
    } as any);

    const { result } = renderHook(() => useUserManagement());

    let res: any;
    await act(async () => {
      res = await result.current.onboardUser(undefined, { company: "MIPS" });
    });

    expect(mockAcquireTokenSilent).toHaveBeenCalled();
    expect(mockedHttp.post).toHaveBeenCalledWith(API_ENDPOINTS.ONBOARD, {
      idToken: "acquired-token",
      user: { company: "MIPS" },
    });
    expect(res.created).toBe(true);
    expect(result.current.lastResult?.created).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it("uses provided idToken directly without acquiring new one", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ created: true }),
    } as any);

    const { result } = renderHook(() => useUserManagement());

    await act(async () => {
      await result.current.onboardUser("explicit-token");
    });

    expect(mockAcquireTokenSilent).not.toHaveBeenCalled();
    expect(mockedHttp.post).toHaveBeenCalledWith(API_ENDPOINTS.ONBOARD, {
      idToken: "explicit-token",
      user: undefined,
    });
  });

  it("handles failure response, sets error state, and allows clearError", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: "Database error during onboarding" }),
    } as any);

    const { result } = renderHook(() => useUserManagement());

    let res: any;
    await act(async () => {
      res = await result.current.onboardUser("any-token");
    });

    expect(res.created).toBe(false);
    expect(result.current.error).toBe("Database error during onboarding");
    expect(result.current.lastResult?.created).toBe(false);

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });
});

