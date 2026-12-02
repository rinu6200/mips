import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  getIssueTypeConfig,
  IssueTypeIcon,
  getRelatedRequestStatusVariant,
} from "@/components/tickets/issueTypeUtils";
import {
  CustomerStatusInfoIcon,
  getCustomerStatusExplanation,
  getCustomerStatusExplanationText,
} from "@/components/tickets/CustomerStatusInfoIcon";
import { SaveFilterModal } from "@/components/tickets/SaveFilterModal";
import { EvaluationAgreementModal } from "@/components/tickets/EvaluationAgreementModal";
import { TicketPreloader } from "@/components/tickets/TicketPreloader";
import { http } from "@/lib/http";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useUserSession } from "@/hooks/useUserSession";

jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
  },
}));

const mockPreload = jest.fn();
jest.mock("@/hooks/useTicketOptions", () => ({
  useTicketOptions: () => ({
    preload: mockPreload,
  }),
}));

let mockUserSessionState: any = {
  user: { username: "alice" },
  loading: false,
};
jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: () => mockUserSessionState,
}));

describe("Ticket Utility Components", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("issueTypeUtils", () => {
    it("returns correct icon and colorClass for each issue type", () => {
      expect(getIssueTypeConfig("Bug").colorClass).toBe("text-red-500");
      expect(getIssueTypeConfig("Epic").colorClass).toBe("text-purple-500");
      expect(getIssueTypeConfig("Feature").colorClass).toBe("text-amber-500");
      expect(getIssueTypeConfig("Story").colorClass).toBe("text-green-500");
      expect(getIssueTypeConfig("Task").colorClass).toBe("text-blue-500");
      expect(getIssueTypeConfig(undefined).colorClass).toBe("text-blue-500");
    });

    it("renders IssueTypeIcon component", () => {
      const { container } = render(<IssueTypeIcon issueType="Bug" />);
      expect(container.querySelector("svg")).toHaveClass("text-red-500");
    });

    it("returns correct badge variant for related request statuses", () => {
      expect(getRelatedRequestStatusVariant("To Do")).toBe("neutral");
      expect(getRelatedRequestStatusVariant("Done")).toBe("amber-light");
      expect(getRelatedRequestStatusVariant("In Progress")).toBe("success-light");
      expect(getRelatedRequestStatusVariant("Custom")).toBe("neutral");
    });
  });

  describe("CustomerStatusInfoIcon", () => {
    it("returns explanation for known waiting statuses and renders icon", () => {
      expect(getCustomerStatusExplanationText("Waiting for Customer")).toContain("The Customer Success Team has asked");
      expect(getCustomerStatusExplanationText("Waiting on Customer")).toContain("The Customer Success Team has asked");
      expect(getCustomerStatusExplanationText("Customer Ack")).toContain("The Customer Success Team believes");
      expect(getCustomerStatusExplanationText("Closed")).toContain("resolved and closed");
      expect(getCustomerStatusExplanation(null)).toBeUndefined();

      render(<CustomerStatusInfoIcon status="Waiting for Customer" />);
      expect(screen.getByLabelText("What Waiting for Customer means")).toBeInTheDocument();
    });

    it("renders nothing when status has no explanation", () => {
      const { container } = render(<CustomerStatusInfoIcon status="Unknown Status" />);
      expect(container).toBeEmptyDOMElement();
    });
  });

  describe("SaveFilterModal", () => {
    it("renders input and handles saving", async () => {
      const handleSave = jest.fn().mockResolvedValue(undefined);
      const handleClose = jest.fn();

      render(
        <SaveFilterModal
          isOpen={true}
          onClose={handleClose}
          onSave={handleSave}
          hasActiveFilters={true}
        />
      );

      expect(screen.getByText("Save Filter")).toBeInTheDocument();

      const input = screen.getByPlaceholderText("e.g. Critical Open Tickets");
      fireEvent.change(input, { target: { value: "My Active Tickets" } });

      const saveBtn = screen.getByRole("button", { name: "Save" });
      expect(saveBtn).not.toBeDisabled();

      fireEvent.click(saveBtn);
      await waitFor(() => {
        expect(handleSave).toHaveBeenCalledWith("My Active Tickets");
        expect(handleClose).toHaveBeenCalled();
      });
    });

    it("disables save button when input is empty or hasActiveFilters is false", () => {
      render(
        <SaveFilterModal
          isOpen={true}
          onClose={jest.fn()}
          onSave={jest.fn()}
          hasActiveFilters={false}
        />
      );

      const saveBtn = screen.getByRole("button", { name: "Save" });
      expect(saveBtn).toBeDisabled();
    });

    it("uses the default inactive-filter state", () => {
      const handleSave = jest.fn();
      render(
        <SaveFilterModal
          isOpen={true}
          onClose={jest.fn()}
          onSave={handleSave}
        />
      );

      const saveButton = screen.getByRole("button", { name: "Save" });
      expect(saveButton).toBeDisabled();
      expect(handleSave).not.toHaveBeenCalled();
    });
  });

  describe("EvaluationAgreementModal", () => {
    it("fetches agreement content and renders it in modal", async () => {
      (http.get as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          content: "<p>Agreement terms and conditions</p>",
          version: "v1.2",
        }),
      });

      const handleAccept = jest.fn();
      render(
        <EvaluationAgreementModal
          isOpen={true}
          onClose={jest.fn()}
          onAccept={handleAccept}
          version="v1.2"
        />
      );

      await waitFor(() => {
        expect(screen.getByText("Agreement terms and conditions")).toBeInTheDocument();
      });
    });

    it("handles fetch failure gracefully", async () => {
      const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => { });
      (http.get as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      render(
        <EvaluationAgreementModal
          isOpen={true}
          onClose={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(consoleSpy).toHaveBeenCalled();
      });
      consoleSpy.mockRestore();
    });
  });

  describe("TicketPreloader", () => {
    it("preloads ticket options for active logged in user", () => {
      mockUserSessionState = { user: { username: "bob" }, loading: false };
      render(<TicketPreloader />);
      expect(mockPreload).toHaveBeenCalledWith("bob");
    });

    it("does not preload when loading", () => {
      mockPreload.mockClear();
      mockUserSessionState = { user: null, loading: true };
      render(<TicketPreloader />);
      expect(mockPreload).not.toHaveBeenCalled();
    });
  });
});
