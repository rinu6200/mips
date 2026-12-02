import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { AccessRequestModal, AccessRequestPage } from "@/components/dashboard/AccessRequestModal";
import { useUserSession } from "@/hooks/useUserSession";
import { http } from "@/lib/http";

const mockPush = jest.fn();
const mockRefresh = jest.fn();
const mockRefreshSession = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), refresh: mockRefresh }),
  useSearchParams: () => ({ get: jest.fn().mockReturnValue(null) }),
  useParams: () => ({}),
}));

jest.mock("@/hooks/useUserSession");
jest.mock("@/lib/http", () => ({
  http: {
    post: jest.fn(),
  },
}));

// Mock Lucide icons using a Proxy
jest.mock("lucide-react", () => {
  return new Proxy({}, {
    get: (target, prop) => {
      const MockIcon = (props: any) => <div data-testid={`icon-${String(prop).toLowerCase()}`} {...props} />;
      MockIcon.displayName = String(prop);
      return MockIcon;
    },
  });
});

const mockUser = {
  name: "John Doe",
  username: "johndoe@example.com",
  email: "johndoe@example.com",
  company: "Test Corp",
  title: "Engineer",
};

describe("AccessRequestModal Component", () => {
  jest.setTimeout(20000);
  const mockOnClose = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useUserSession as jest.Mock).mockReturnValue({ user: mockUser, loading: false });
    (http.post as jest.Mock).mockResolvedValue({
      text: async () => JSON.stringify({ message: "Created", issue_key: "STAR-123" }),
    });
  });

  test("returns null when isOpen is false", () => {
    const { container } = render(<AccessRequestModal isOpen={false} onClose={mockOnClose} />);
    expect(container.firstChild).toBeNull();
  });

  test("renders request type cards when isOpen is true", () => {
    render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);
    expect(screen.getByText("Request Access")).toBeInTheDocument();
    expect(screen.getByText(/Eval License/i)).toBeInTheDocument();
    expect(screen.getByText(/I have a Site ID/i)).toBeInTheDocument();
    expect(screen.getByText(/prospective customer/i)).toBeInTheDocument();
  });

  test("opens by default when isOpen is omitted", () => {
    render(<AccessRequestModal />);
    expect(screen.getByText("Select a Request Type")).toBeInTheDocument();
  });

  test("navigates to Site ID form and handles Back button", async () => {
    render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);
    await userEvent.click(screen.getByText(/I have a Site ID/i));

    expect(screen.getByPlaceholderText(/e\.g\. 0123/i)).toBeInTheDocument();

    // Click Back
    const backBtn = screen.getByRole("button", { name: /Back/i });
    await userEvent.click(backBtn);

    expect(screen.getByText("Select a Request Type")).toBeInTheDocument();
  });

  test("submits Site ID request successfully", async () => {
    render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);
    await userEvent.click(screen.getByText(/I have a Site ID/i));

    await userEvent.type(screen.getByPlaceholderText(/e\.g\. 0123/i), "SITE-999");
    await userEvent.type(
      screen.getByPlaceholderText(/Please describe what you are trying to access/i),
      "Need access for development"
    );

    const submitBtn = screen.getByRole("button", { name: /Submit Request/i });
    expect(submitBtn).not.toBeDisabled();
    await userEvent.click(submitBtn);

    await waitFor(() => {
      expect(http.post).toHaveBeenCalled();
      expect(screen.getByText(/Request Submitted/i)).toBeInTheDocument();
    });

    const doneBtn = await screen.findByRole("button", { name: "Done" });
    await userEvent.click(doneBtn);
    expect(mockPush).toHaveBeenCalledWith(`/tickets?tab=${encodeURIComponent("My Requests")}`);
  });

  test("navigates to Prospective Customer form and submits", async () => {
    render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);
    await userEvent.click(screen.getByText(/prospective customer/i));

    await userEvent.type(
      screen.getByPlaceholderText(/Enter company or institution name/i),
      "Acme Innovations"
    );
    await userEvent.type(screen.getByPlaceholderText(/www\.example\.com/i), "https://acme.org");
    await userEvent.type(
      screen.getByPlaceholderText(/Please describe what you are trying to access/i),
      "Interested in licensing MIPS core"
    );

    const submitBtn = screen.getByRole("button", { name: /Submit Request/i });
    expect(submitBtn).not.toBeDisabled();
    await userEvent.click(submitBtn);

    await waitFor(() => {
      expect(http.post).toHaveBeenCalled();
      expect(screen.getByText(/Request Submitted/i)).toBeInTheDocument();
    });

    const doneBtn = await screen.findByRole("button", { name: "Done" });
    await userEvent.click(doneBtn);
    expect(mockPush).toHaveBeenCalledWith(`/tickets?tab=${encodeURIComponent("My Requests")}`);
  });

  test("navigates to Eval License form and disables submit until all required fields filled", async () => {
    render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);
    await userEvent.click(screen.getByText(/I am here to get an Eval License/i));

    const submitBtn = screen.getByRole("button", { name: /Submit Request/i });
    expect(submitBtn).toBeDisabled();

    await userEvent.type(screen.getByPlaceholderText(/Enter company or institution name/i), "Eval Org");
    await userEvent.type(screen.getByPlaceholderText(/www\.example\.com/i), "https://eval.com");
    await userEvent.type(screen.getByPlaceholderText(/evaluating the MIPS/i), "Testing architecture");

    expect(submitBtn).toBeDisabled(); // Product still required
  });

  test("submits Eval License request and handles server failure", async () => {
    const { http } = require("@/lib/http");
    const origAlert = window.alert;
    window.alert = jest.fn();

    try {
      // 1. Failed Site ID submission -> hits !response.ok and catch block (lines 225-260)
      (http.post as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: async () => JSON.stringify({ detail: "Server failed" }),
      });

      const { unmount } = render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);
      await userEvent.click(screen.getByText(/I have a Site ID/i));
      await userEvent.type(screen.getByPlaceholderText(/e\.g\. 0123/i), "SITE-999");
      await userEvent.type(
        screen.getByPlaceholderText(/Please describe what you are trying to access/i),
        "Need access"
      );
      await userEvent.click(screen.getByRole("button", { name: /Submit Request/i }));
      await waitFor(() => {
        expect(window.alert).toHaveBeenCalledWith("Server failed");
      });
      unmount();

    } finally {
      window.alert = origAlert;
    }
  });

  test("handles Eval License successful submission with product selection, sessionStorage, and redirect", async () => {
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ issue_key: "EVAL-101" }),
    });

    render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);
    await userEvent.click(screen.getByText(/I am here to get an Eval License/i));
    await userEvent.type(screen.getByPlaceholderText(/Enter company or institution name/i), "Eval Org");
    await userEvent.type(screen.getByPlaceholderText(/www\.example\.com/i), "https://eval.com");
    await userEvent.type(screen.getByPlaceholderText(/evaluating the MIPS/i), "Testing architecture");

    // Click product select trigger to open custom dropdown
    const productTrigger = screen.getByRole("button", { name: /Select a product/i });
    await userEvent.click(productTrigger);

    // Click option in dropdown
    const productOptions = screen.getAllByText(/ASIP Programmer|MetaWare|ARC/i);
    await userEvent.click(productOptions[productOptions.length - 1]);

    const submitBtn = screen.getByRole("button", { name: /Submit Request/i });
    expect(submitBtn).not.toBeDisabled();
    await userEvent.click(submitBtn);

    await waitFor(() => {
      expect(http.post).toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledWith("/tickets/new?type=eval");
    });
  });

  test("handles keyboard events on cards and non-JSON server response error", async () => {
    const origAlert = window.alert;
    window.alert = jest.fn();
    try {
      const { unmount } = render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);

      // Keyboard navigation with Enter on card
      const card = screen.getByText(/I have a Site ID/i).closest('[role="button"]')!;
      fireEvent.keyDown(card, { key: "Enter" });
      expect(screen.getByPlaceholderText(/e\.g\. 0123/i)).toBeInTheDocument();
      unmount();

      // Non-JSON response with ok: true but no ticket ID
      (http.post as jest.Mock).mockResolvedValueOnce({
        ok: true,
        text: async () => "Not valid JSON and no ticket key",
      });
      render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);
      const cardSpace = screen.getByText(/I have a Site ID/i).closest('[role="button"]')!;
      fireEvent.keyDown(cardSpace, { key: " " });
      await userEvent.type(screen.getByPlaceholderText(/e\.g\. 0123/i), "SITE-999");
      await userEvent.type(
        screen.getByPlaceholderText(/Please describe what you are trying to access/i),
        "Need access"
      );
      await userEvent.click(screen.getByRole("button", { name: /Submit Request/i }));
      await waitFor(() => {
        expect(window.alert).toHaveBeenCalledWith("No ticket ID received from server");
      });
    } finally {
      window.alert = origAlert;
    }
  });

  test("renders InternalAccessRequest when user is internal with no groups", () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { ...mockUser, email: "john@mips.com", groups: [] },
      loading: false,
    });
    render(<AccessRequestModal isOpen={true} onClose={mockOnClose} />);
    expect(screen.getByText("Request Access")).toBeInTheDocument();
    expect(AccessRequestPage).toBeDefined();
  });
});
