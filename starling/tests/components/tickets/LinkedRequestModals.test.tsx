import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CreateLinkedRequestModal } from "@/components/tickets/CreateLinkedRequestModal";
import { LinkExistingRequestModal } from "@/components/tickets/LinkExistingRequestModal";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useToast } from "@/components/ui";
import { http } from "@/lib/http";

jest.mock("@/hooks/useTicketOptions", () => ({
  useTicketOptions: jest.fn(),
}));

jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return {
    ...actual,
    useToast: jest.fn(),
  };
});

describe("Linked Request Modals", () => {
  const mockShowToast = jest.fn();
  const mockFetchProjects = jest.fn();
  const mockFetchIssueTypes = jest.fn();
  const mockFetchPriorities = jest.fn();
  const mockFetchOccurredAtOptions = jest.fn();
  const mockFetchProjectProductHierarchy = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    (useToast as jest.Mock).mockReturnValue({
      showToast: mockShowToast,
    });

    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchProjects: mockFetchProjects,
      fetchIssueTypes: mockFetchIssueTypes,
      fetchPriorities: mockFetchPriorities,
      fetchOccurredAtOptions: mockFetchOccurredAtOptions,
      fetchProjectProductHierarchy: mockFetchProjectProductHierarchy,
    });

    mockFetchProjects.mockResolvedValue([{ value: "PROJ-1", label: "Project Alpha" }]);
    mockFetchProjectProductHierarchy.mockResolvedValue({ hasProductHierarchy: false, l2Options: [] });
    mockFetchIssueTypes.mockResolvedValue([
      { value: "issue-1", label: "Bug" },
      { value: "subtask-1", label: "Subtask" },
    ]);
    mockFetchPriorities.mockResolvedValue([{ value: "prio-1", label: "High" }]);
    mockFetchOccurredAtOptions.mockResolvedValue([
      { value: "Regression Testing", label: "Regression Testing" },
      { value: "Release", label: "Release" },
    ]);
    mockFetchProjectProductHierarchy.mockResolvedValue({
      hasProductHierarchy: false,
      l2Options: [],
    });
  });

  describe("CreateLinkedRequestModal", () => {
    it("renders modal, fetches project options, and submits form successfully", async () => {
      (http.post as jest.Mock).mockResolvedValueOnce({
        json: async () => ({ success: true, key: "TCK-999" }),
      });

      const handleClose = jest.fn();
      const handleSuccess = jest.fn();

      render(
        <CreateLinkedRequestModal
          isOpen={true}
          onClose={handleClose}
          ticketKey="TCK-100"
          onSuccess={handleSuccess}
        />
      );

      expect(screen.getByText("Create Linked Request")).toBeInTheDocument();

      await waitFor(() => {
        expect(mockFetchProjects).toHaveBeenCalled();
        expect(mockFetchIssueTypes).toHaveBeenCalledWith("PROJ-1");
        expect(mockFetchOccurredAtOptions).toHaveBeenCalled();
      });

      // Fill summary and description
      const summaryInput = screen.getByPlaceholderText("Brief summary of the request");
      fireEvent.change(summaryInput, { target: { value: "New linked bug report" } });

      const descInput = screen.getByPlaceholderText("Detailed description...");
      fireEvent.change(descInput, { target: { value: "This is a detailed description of the bug" } });

      // Submit
      const submitBtn = screen.getByRole("button", { name: "Create" });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(http.post).toHaveBeenCalledWith(
          "/api/jira/tickets/TCK-100/linked-requests",
          expect.objectContaining({
            summary: "New linked bug report",
            description: "This is a detailed description of the bug",
            occurredAt: "Regression Testing",
          }),
          { headers: { "Idempotency-Key": expect.any(String) } }
        );
        expect(mockShowToast).toHaveBeenCalledWith("Linked request created successfully", "success");
        expect(handleClose).toHaveBeenCalled();
        expect(handleSuccess).toHaveBeenCalled();
      });
    });

    it("handles network error and various parseErrorMessage branches", async () => {
      // 1. Network error (catch block lines 141-142)
      (http.post as jest.Mock).mockRejectedValueOnce(new Error("Network disconnect"));

      render(
        <CreateLinkedRequestModal
          isOpen={true}
          onClose={jest.fn()}
          ticketKey="TCK-100"
        />
      );

      await waitFor(() => {
        expect(screen.getByDisplayValue("Bug")).toHaveValue("issue-1");
        expect(screen.getByDisplayValue("High")).toHaveValue("prio-1");
        expect(screen.getByDisplayValue("Regression Testing")).toHaveValue("Regression Testing");
        expect(screen.getByRole("button", { name: "Create" })).toBeEnabled();
      });

      fireEvent.change(screen.getByPlaceholderText("Brief summary of the request"), {
        target: { value: "Linked request error handling" },
      });

      const submitBtn = screen.getByRole("button", { name: "Create" });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith("Network error occurred", "error");
      });

      // 2. Stringified JSON error
      (http.post as jest.Mock).mockResolvedValueOnce({
        json: async () => ({
          success: false,
          error: JSON.stringify({ message: "Parsed JSON error message" }),
        }),
      });

      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith("Parsed JSON error message", "error");
      });

      // 3. String error not JSON
      (http.post as jest.Mock).mockResolvedValueOnce({
        json: async () => ({
          success: false,
          message: "Plain error string",
        }),
      });

      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith("Plain error string", "error");
      });

      // 4. errorMessages array
      (http.post as jest.Mock).mockResolvedValueOnce({
        json: async () => ({
          success: false,
          errorMessages: ["Error A", "Error B"],
        }),
      });

      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith("Error A, Error B", "error");
      });

      // 4b. errors object with values
      (http.post as jest.Mock).mockResolvedValueOnce({
        json: async () => ({
          success: false,
          errors: { summary: "Summary error message" },
        }),
      });

      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith("Summary error message", "error");
      });

      // 5. Fallback without errors
      (http.post as jest.Mock).mockResolvedValueOnce({
        json: async () => ({
          success: false,
        }),
      });

      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith("Failed to create linked request", "error");
      });
    });
  });

  describe("LinkExistingRequestModal", () => {
    it("renders modal and closes on cancel", async () => {
      const handleClose = jest.fn();

      render(
        <LinkExistingRequestModal
          isOpen={true}
          onClose={handleClose}
          ticketKey="TCK-100"
          existingLinkedKeys={["TCK-200"]}
        />
      );

      expect(screen.getByText("Link Issue")).toBeInTheDocument();

      await waitFor(() => {
        expect(mockFetchProjects).toHaveBeenCalled();
      });

      const cancelBtn = screen.getByRole("button", { name: "Cancel" });
      fireEvent.click(cancelBtn);
      expect(handleClose).toHaveBeenCalled();
    });
  });
});
