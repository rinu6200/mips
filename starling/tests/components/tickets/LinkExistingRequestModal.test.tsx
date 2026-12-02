import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { LinkExistingRequestModal } from "@/components/tickets/LinkExistingRequestModal";
import { http } from "@/lib/http";

const mockShowToast = jest.fn();
const mockFetchProjects = jest.fn();
const mockUserSession = jest.fn().mockReturnValue({ user: { email: "agent@mips.com", accountType: "atlassian" } });

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: () => mockUserSession(),
}));

jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return {
    ...actual,
    useToast: () => ({
      showToast: mockShowToast,
    }),
  };
});

jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock("@/hooks/useTicketOptions", () => ({
  useTicketOptions: () => ({
    fetchProjects: mockFetchProjects,
  }),
}));

describe("LinkExistingRequestModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchProjects.mockResolvedValue([
      { value: "NEWSCRUM", label: "New Scrum" },
      { value: "SCRUM", label: "Scrum" },
    ]);
    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, issues: [] }),
    });
  });

  it("renders the modal with the unified label for work items and support requests", () => {
    render(
      <LinkExistingRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    expect(screen.getByText("Link Issue")).toBeInTheDocument();
    expect(screen.getByText(/Work items \/ Support Requests/i)).toBeInTheDocument();
  });

  it("calls the link API and handles linking another portal ticket", async () => {
    const mockOnSuccess = jest.fn();
    const mockOnClose = jest.fn();

    (http.get as jest.Mock).mockImplementation(async (url: string) => {
      if (url.includes("/linked-requests")) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            linked_issues: [{ jiraId: "SUP-1" }],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          success: true,
          issues: [
            {
              key: "UN-200",
              summary: "Related support ticket",
              issueType: "Support Request",
              status: "Open",
            },
          ],
        }),
      };
    });

    (http.post as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        linked: ["UN-200"],
        total_linked: 1,
      }),
    });

    render(
      <LinkExistingRequestModal
        isOpen={true}
        onClose={mockOnClose}
        ticketKey="UN-100"
        organization="Acme"
        onSuccess={mockOnSuccess}
      />
    );

    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith("/api/jira/tickets/UN-100/linked-requests");
    });

    const input = screen.getByPlaceholderText(/Search by ticket ID/i);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "UN-200" } });

    await waitFor(() => {
      expect(screen.getByText("UN-200")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("UN-200"));

    const linkButton = screen.getByRole("button", { name: /link/i });
    expect(linkButton).not.toBeDisabled();

    fireEvent.click(linkButton);

    await waitFor(() => {
      expect(http.post).toHaveBeenCalledWith(
        "/api/jira/tickets/UN-100/link-existing",
        expect.objectContaining({
          issueKeys: ["UN-200"],
          linkType: "Relates",
          organization: "Acme",
        })
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining("Successfully linked 1 issue"),
        "success"
      );
      expect(mockOnSuccess).toHaveBeenCalled();
      expect(mockOnClose).toHaveBeenCalled();
    });
  });

  it("passes organization parameter to search API and client-filters mismatched organizations", async () => {
    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        issues: [
          {
            key: "UN-295",
            summary: "Incident from CompanyY",
            issueType: "Support Request",
            status: "Open",
            organization: "CompanyY",
          },
          {
            key: "UN-4766",
            summary: "Incident from UniTestJSM3",
            issueType: "Support Request",
            status: "Open",
            organization: "UniTestJSM3-org",
          },
          {
            key: "UN-5000",
            summary: "Incident from UniTestJSM2",
            issueType: "Support Request",
            status: "Open",
            organization: "UniTestJSM2-org",
          },
        ],
      }),
    });

    render(
      <LinkExistingRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-4063"
        organization="UniTestJSM2-org"
      />
    );

    const input = screen.getByPlaceholderText(/Search by ticket ID/i);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "UN" } });

    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith(
        expect.stringContaining("organization=UniTestJSM2-org"),
        expect.anything()
      );
    });

    await waitFor(() => {
      // UN-5000 (same organization) must be visible
      expect(screen.getByText("UN-5000")).toBeInTheDocument();
      // UN-295 and UN-4766 (different organizations) must NOT be visible
      expect(screen.queryByText("UN-295")).not.toBeInTheDocument();
      expect(screen.queryByText("UN-4766")).not.toBeInTheDocument();
    });
  });

  it("filters out Eval, Access, and GF Eval portal tickets even if from same organization", async () => {
    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        issues: [
          {
            key: "UN-5001",
            summary: "Eval license request",
            issueType: "Eval License Request",
            status: "Open",
            organization: "UniTestJSM2-org",
          },
          {
            key: "UN-5002",
            summary: "Access request",
            issueType: "Access Request",
            status: "Open",
            organization: "UniTestJSM2-org",
          },
          {
            key: "UN-5003",
            summary: "GF eval request",
            issueType: "GF Eval Request",
            status: "Open",
            organization: "UniTestJSM2-org",
          },
          {
            key: "UN-5000",
            summary: "Legitimate support case",
            issueType: "Support Request",
            status: "Open",
            organization: "UniTestJSM2-org",
          },
        ],
      }),
    });

    render(
      <LinkExistingRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-4063"
        organization="UniTestJSM2-org"
      />
    );

    const input = screen.getByPlaceholderText(/Search by ticket ID/i);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "UN" } });

    await waitFor(() => {
      // Support Request must be visible
      expect(screen.getByText("UN-5000")).toBeInTheDocument();
      // Eval, Access, and GF Eval must NOT be visible
      expect(screen.queryByText("UN-5001")).not.toBeInTheDocument();
      expect(screen.queryByText("UN-5002")).not.toBeInTheDocument();
      expect(screen.queryByText("UN-5003")).not.toBeInTheDocument();
    });
  });

  it("handles API failure, network error, and Cancel/Close", async () => {
    const onClose = jest.fn();

    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        issues: [
          {
            key: "SUP-10",
            summary: "Issue 10",
            issueType: "Bug",
            status: "Open",
          },
        ],
      }),
    });

    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, error: "Already linked" }),
    });

    render(
      <LinkExistingRequestModal
        isOpen={true}
        onClose={onClose}
        ticketKey="SUP-100"
        existingLinkedKeys={["SUP-2"]}
      />
    );

    const input = screen.getByPlaceholderText(/Search by ticket ID/i);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "SUP-10" } });

    await waitFor(() => {
      expect(screen.getByText("SUP-10")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("SUP-10"));

    const linkBtn = screen.getByRole("button", { name: /link/i });
    fireEvent.click(linkBtn);

    await waitFor(() => {
      expect(screen.getByText("Already linked")).toBeInTheDocument();
      expect(mockShowToast).toHaveBeenCalledWith("Already linked", "error");
    });

    // Network error
    (http.post as jest.Mock).mockRejectedValueOnce(new Error("Network down"));
    fireEvent.click(linkBtn);

    await waitFor(() => {
      expect(screen.getByText("A network error occurred while linking issues")).toBeInTheDocument();
    });

    // Cancel resets & closes
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("disables Link button and shows toast 'Read Only mode' when clicked by a readonlyagent", async () => {
    mockUserSession.mockReturnValue({
      user: { email: "readonly@mips.com", accountType: "readonlyagent" },
    });

    render(
      <LinkExistingRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    const linkBtn = screen.getByRole("button", { name: "Link" });
    expect(linkBtn).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(linkBtn);
    expect(mockShowToast).toHaveBeenCalledWith("Read Only mode", "info");
    expect(http.post).not.toHaveBeenCalled();
  });
});
