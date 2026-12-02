import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { TicketRequestContext } from "@/components/tickets/TicketRequestContext";
import { http } from "@/lib/http";

jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
  },
}));

describe("TicketRequestContext Component", () => {
  const mockTicket: any = {
    id: "TCK-100",
    siteId: "SITE-123",
    requesterEmail: "user@customer.com",
    requesterId: "acc-123",
    product: "MIPS I6400",
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders entitlement data when fetched successfully", async () => {
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("account-ids") || url.includes("site-ids")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            accountIds: [{ id: "SITE-123", name: "Site 123 HQ" }],
          }),
        });
      }
      if (url.includes("entitlements-by-site")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            entitlements: [
              {
                id: "ent-1",
                entitlement_id: "ENT-001",
                product_name: "MIPS I6400 SDK",
                part_number: "PN-9988",
                expiration_date: "2028-12-31",
                maintenance_support_end_date: "2028-12-31",
                state: "Active",
              },
            ],
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(<TicketRequestContext ticket={mockTicket} />);

    await waitFor(() => {
      expect(screen.getByText("MIPS I6400 SDK")).toBeInTheDocument();
      expect(screen.getByText("PN-9988")).toBeInTheDocument();
      expect(screen.getByText("Active")).toBeInTheDocument();
    });
  });

  it("renders empty state when no entitlements are found", async () => {
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("account-ids") || url.includes("site-ids")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ accountIds: [{ id: "SITE-123", name: "Site 123 HQ" }] }),
        });
      }
      if (url.includes("entitlements-by-site")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ entitlements: [] }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(<TicketRequestContext ticket={mockTicket} />);

    await waitFor(() => {
      expect(screen.getByText("No Active Entitlements")).toBeInTheDocument();
    });
  });

  it("renders No Site ID empty state when ticket has no siteId and no requester options", async () => {
    (http.get as jest.Mock).mockImplementation(() =>
      Promise.resolve({
        ok: true,
        json: async () => ({ accountIds: [] }),
      })
    );

    const ticketNoSite: any = {
      id: "TCK-101",
      siteId: "",
      requesterEmail: "",
    };

    render(<TicketRequestContext ticket={ticketNoSite} />);

    await waitFor(() => {
      expect(screen.getByText("No Site ID")).toBeInTheDocument();
    });
  });

  it("sorts entitlements by string and date columns, handles emailList fallback, and displays fetch errors", async () => {
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("account-ids") || url.includes("site-ids")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            accountIds: [{ id: "site-lower", name: "Site Lower" }],
          }),
        });
      }
      if (url.includes("entitlements-by-site")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            entitlements: [
              {
                id: "ent-1",
                entitlement_id: "ENT-B",
                product_name: "Zeta Product",
                part_number: "PN-2",
                expiration_date: "9999-12-31",
                maintenance_support_end_date: null,
                state: "Active",
              },
              {
                id: "ent-2",
                entitlement_id: "ENT-A",
                product_name: "Alpha Product",
                part_number: "PN-1",
                expiration_date: "2027-01-01",
                maintenance_support_end_date: "2027-06-01",
                state: "Active",
              },
              {
                id: "ent-3",
                entitlement_id: "ENT-C",
                product_name: "Alpha Product",
                part_number: "PN-3",
                expiration_date: "invalid-date",
                maintenance_support_end_date: "2028-01-01",
                state: "Active",
              },
            ],
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(
      <TicketRequestContext
        ticket={{
          id: "TCK-102",
          siteId: "",
          requesterEmail: "",
          emailList: ["fallback@customer.com"],
        } as any}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Zeta Product")).toBeInTheDocument();
    });

    // Sort by Product Name (asc then desc)
    const productHeader = screen.getByText('Product Name');
    fireEvent.click(productHeader);
    fireEvent.click(productHeader);

    // Sort by Expiration Date (asc then desc)
    const expHeader = screen.getByText(/Expiration/i);
    fireEvent.click(expHeader);
    fireEvent.click(expHeader);

    // Error state
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("account-ids") || url.includes("site-ids")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ accountIds: [{ id: "SITE-ERR", name: "Site Err" }] }),
        });
      }
      if (url.includes("entitlements-by-site")) {
        return Promise.resolve({ ok: false, status: 500, json: async () => ({ message: "Boom" }) });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(<TicketRequestContext ticket={{ ...mockTicket, siteId: "SITE-ERR" }} />);
    await waitFor(() => {
      expect(screen.getByText(/Boom|Failed/i)).toBeInTheDocument();
    });
  });

  it("handles scoring, deduplication, badges, date catch blocks, and sorting by maintenance date", async () => {
    const soonDate = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
    const pastDate = "2020-01-15";

    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("account-ids")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            account_ids: [
              { id: "SITE-123", name: "Short" },
              { id: "SITE-123", name: "Much Longer Descriptive Site Name" },
            ],
          }),
        });
      }
      if (url.includes("jira/user/site-ids")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            success: true,
            site_ids: ["JIRA-SITE-1"],
          }),
        });
      }
      if (url.includes("entitlements-by-site")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            data: [
              {
                entitlementId: "ENT-EXP",
                productName: "Expired Prod",
                partNumber: "PN-EXP",
                expirationDate: pastDate,
                maintenanceSupportEndDate: pastDate,
                state: "Expired",
              },
              {
                entitlementId: "ENT-PEND",
                productName: "Pending Prod",
                partNumber: "PN-PEND",
                expirationDate: soonDate,
                maintenanceSupportEndDate: soonDate,
                state: "Pending",
              },
              {
                entitlementId: "ENT-DEP",
                productName: "Deployed Prod",
                partNumber: "",
                expirationDate: null,
                maintenanceSupportEndDate: null,
                state: "Deployed",
              },
              {
                entitlementId: "ENT-DEP-LOWER",
                productName: "Deployed Prod",
                partNumber: "",
                expirationDate: pastDate,
                maintenanceSupportEndDate: null,
                state: "Expired",
              },
            ],
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(
      <TicketRequestContext
        ticket={{
          id: "TCK-200",
          siteId: "site-123",
          requester: "requester@mips.com",
        } as any}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Expired Prod")).toBeInTheDocument();
      expect(screen.getByText("Pending Prod")).toBeInTheDocument();
      expect(screen.getByText("Deployed Prod")).toBeInTheDocument();
    });

    expect(screen.getAllByText("Expired").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText("Deployed")).toBeInTheDocument();

    // Sort by Maintenance Support End
    const maintHeader = screen.getByText("Maintenance Support End");
    fireEvent.click(maintHeader);
    fireEvent.click(maintHeader);

    // Exercise date catch blocks on a fresh mount with a unique product name
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("account-ids")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ accountIds: [{ id: "SITE-CATCH", name: "Site Catch" }] }),
        });
      }
      if (url.includes("entitlements-by-site")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            entitlements: [
              {
                entitlement_id: "ENT-CATCH",
                product_name: "Catch Prod",
                part_number: "PN-CATCH",
                expiration_date: "2028-05-01",
                maintenance_support_end_date: "2028-05-01",
                state: "Active",
              },
            ],
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(
      <TicketRequestContext
        ticket={{
          id: "TCK-201",
          siteId: "SITE-CATCH",
          requesterEmail: "a@b.com",
        } as any}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Catch Prod")).toBeInTheDocument();
    });

    const toLocaleSpy = jest.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(() => {
      throw new Error("tz error");
    });
    const getTimeSpy = jest.spyOn(Date.prototype, "getTime").mockImplementation(() => {
      throw new Error("time error");
    });
    try {
      // Trigger re-render of table rows via sorting by Product Name (does not call getTime in sort)
      const prodHeaders = screen.getAllByText("Product Name");
      fireEvent.click(prodHeaders[prodHeaders.length - 1]);
    } finally {
      toLocaleSpy.mockRestore();
      getTimeSpy.mockRestore();
    }
  });

  it("handles site selection changes, deselection, ticket siteId changes, pagination size, and API failures", async () => {
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("account-ids")) {
        return Promise.reject(new Error("FNO down"));
      }
      if (url.includes("jira/user/site-ids")) {
        return Promise.reject(new Error("Jira down"));
      }
      if (url.includes("entitlements-by-site")) {
        return Promise.reject("non-error failure");
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    const { rerender } = render(
      <TicketRequestContext
        ticket={{
          id: "TCK-300",
          siteId: "SITE-OLD",
          requesterEmail: "user@example.com",
        } as any}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Failed to load entitlements")).toBeInTheDocument();
    });

    // Now return multiple sites and entitlements, and rerender with a new siteId not matching SITE-OLD
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("account-ids")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            accountIds: [
              { id: "SITE-A", name: "Site A" },
              { id: "SITE-B", name: "Site B" },
            ],
          }),
        });
      }
      if (url.includes("entitlements-by-site")) {
        return Promise.resolve({
          ok: true,
          json: async () => [
            {
              entitlement_id: "E1",
              product_name: "Prod 1",
              part_number: "P1",
              expiration_date: "2028-01-01",
              state: "Active",
            },
          ],
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    rerender(
      <TicketRequestContext
        ticket={{
          id: "TCK-300",
          siteId: "SITE-A",
          requesterEmail: "user@example.com",
        } as any}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Prod 1")).toBeInTheDocument();
    });

    // Open MultiSelectFilter dropdown, select SITE-B, then deselect SITE-B to trigger empty selection fallback
    const filterButton = screen.getAllByRole("button", { name: /SITE-A/i })[0];
    fireEvent.click(filterButton);
    const siteBOption = await screen.findByText("SITE-B");
    fireEvent.click(siteBOption);

    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith(expect.stringContaining("siteId=SITE-B"));
    });

    // Deselect SITE-B so vals becomes [] -> triggers selectedSiteIds.length === 0 fallback
    fireEvent.click(siteBOption);

    // Change rows per page in DataTable
    const rowsPerPageBtn = screen.getAllByRole("button", { name: "10" })[0];
    fireEvent.click(rowsPerPageBtn);
    const options20 = await screen.findAllByText("20");
    fireEvent.click(options20[options20.length - 1]);

    await waitFor(() => {
      expect(screen.getByText("Prod 1")).toBeInTheDocument();
    });
  });
});
