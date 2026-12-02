import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { GFEvalRequestDetails } from "@/components/tickets/GFEvalRequestDetails";
import { useTicketOptions } from "@/hooks/useTicketOptions";

jest.mock("@/hooks/useTicketOptions", () => ({
  useTicketOptions: jest.fn(),
}));

describe("GFEvalRequestDetails", () => {
  const mockFetchEvalFormDesign = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchEvalFormDesign.mockResolvedValue({
      layout: [
        {
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "extension",
                  attrs: { extensionKey: "question", parameters: { id: 1 } },
                },
              ],
            },
          ],
        },
      ],
      questions: {
        "1": { label: "GF Evaluation Product" },
      },
    });
    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchEvalFormDesign: mockFetchEvalFormDesign,
    });
  });

  it("renders direct ticket properties, numbered lists, HTML strings, and fetches form design", async () => {
    const ticket: any = {
      id: "GF-100",
      requestTypeId: "req-gf-1",
      gfEvalProducts: ["MIPS P8700", { name: "MIPS I8500" }],
      licenseType: "Evaluation",
      duration: 60,
      licenseStartDate: "2026-11-01",
      hostId: "HOST-1, HOST-2",
      customerName: "<b>Acme Corp</b>",
      customerEmail: "contact@acme.com",
      d365Opportunity: "OPP-999",
      timeline: { createdAt: "2026-10-30" },
    };

    render(<GFEvalRequestDetails ticket={ticket} />);

    await waitFor(() => {
      expect(mockFetchEvalFormDesign).toHaveBeenCalledWith("req-gf-1");
    });

    expect(screen.getByText("GF-initiated Evaluation License Request Details")).toBeInTheDocument();
    expect(screen.getByText("MIPS P8700")).toBeInTheDocument();
    expect(screen.getByText("MIPS I8500")).toBeInTheDocument();
    expect(screen.getByText("Evaluation")).toBeInTheDocument();
    expect(screen.getByText("60")).toBeInTheDocument();
    expect(screen.getByText("2026-11-01")).toBeInTheDocument();
    expect(screen.getByText("HOST-1")).toBeInTheDocument();
    expect(screen.getByText("HOST-2")).toBeInTheDocument();
    expect(screen.getByText("Acme Corp")).toBeInTheDocument();
    expect(screen.getByText("contact@acme.com")).toBeInTheDocument();
    expect(screen.getByText("OPP-999")).toBeInTheDocument();
  });

  it("resolves values from formData (objects, arrays) and renders empty dash placeholders", () => {
    const ticket: any = {
      id: "GF-101",
      formData: {
        "[GF Evaluation Product]": [{ value: "Atlas Core" }],
        "License Type": { label: "Floating" },
        "License Duration (Days)": "30",
        "Host ID": "SINGLE-HOST",
        "Customer Name": "Jane Doe",
      },
      timeline: { createdAt: "2026-11-05" },
    };

    render(<GFEvalRequestDetails ticket={ticket} />);

    expect(screen.getByText("Atlas Core")).toBeInTheDocument();
    expect(screen.getByText("Floating")).toBeInTheDocument();
    expect(screen.getByText("30")).toBeInTheDocument();
    expect(screen.getByText("SINGLE-HOST")).toBeInTheDocument();
    expect(screen.getByText("Jane Doe")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("resolves values from ticket.fields fallback (strings, objects, arrays)", () => {
    const ticket: any = {
      id: "GF-102",
      fields: {
        customfield_product: "GF Evaluation Product",
        customfield_license_type: { value: "License Type: Node-Locked" },
        customfield_duration: [{ name: "90" }],
        "d365_opportunity": "OPP-FIELDS-1",
      },
      timeline: {},
    };

    render(<GFEvalRequestDetails ticket={ticket} />);

    expect(screen.getByText("GF Evaluation Product")).toBeInTheDocument();
    expect(screen.getByText("License Type: Node-Locked")).toBeInTheDocument();
    expect(screen.getByText("OPP-FIELDS-1")).toBeInTheDocument();
  });
});

