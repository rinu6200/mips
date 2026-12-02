import { renderHook, act } from "@testing-library/react";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { http } from "@/lib/http";

jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
  },
}));

const mockedHttp = http as jest.Mocked<typeof http>;

describe("useTicketOptions (isolated static cache keys)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("covers array/values payload shapes and non-ok eligibility on first call", async () => {
    mockedHttp.get
      .mockResolvedValueOnce({ ok: false, status: 500 } as any) // fetchEvalEligibility non-ok
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: "o1", name: "Org 1" }] } as any) // fetchAllOrganizations array
      .mockResolvedValueOnce({ ok: true, json: async () => [{ accountId: "u1", displayName: "User 1" }] } as any) // fetchUsersByOrganization array
      .mockResolvedValueOnce({ ok: true, json: async () => ({ values: [{ accountId: "u2", displayName: "User 2" }] }) } as any); // fetchUsersByOrganization values

    const { result } = renderHook(() => useTicketOptions());
    await act(async () => {
      expect(await result.current.fetchEvalEligibility()).toEqual({ canCreateEval: false });
      expect(await result.current.fetchAllOrganizations()).toHaveLength(1);
      expect(await result.current.fetchUsersByOrganization("org-arr")).toHaveLength(1);
      expect(await result.current.fetchUsersByOrganization("org-vals")).toHaveLength(1);
    });
  });

  it("covers catch blocks on static-key fetch methods", async () => {
    // Use a separate file or uncached keys + rejected fetch
    mockedHttp.get.mockRejectedValue(new Error("Network fail"));
    const { result } = renderHook(() => useTicketOptions());
    await act(async () => {
      await result.current.fetchAllServiceDeskUsers();
      await result.current.fetchServiceDeskAgents();
      await result.current.fetchGFEvalProductOptions("req-gf-err");
      await result.current.fetchProjects();
    });
  });
});

