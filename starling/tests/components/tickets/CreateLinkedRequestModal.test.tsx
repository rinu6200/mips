import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { CreateLinkedRequestModal } from "@/components/tickets/CreateLinkedRequestModal";
import { http } from "@/lib/http";

const mockShowToast = jest.fn();
const mockFetchProjects = jest.fn();
const mockFetchIssueTypes = jest.fn();
const mockFetchPriorities = jest.fn();
const mockFetchOccurredAtOptions = jest.fn();
const mockFetchProjectProductHierarchy = jest.fn();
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
    Select: ({ label, value, onValueChange, options, placeholder }: any) => {
      const [val, setVal] = React.useState(value || "");
      React.useEffect(() => {
        setVal(value || "");
      }, [value]);
      return (
        <div>
          {label && <label>{label}</label>}
          <select
            aria-label={label || placeholder}
            value={val}
            onChange={(e) => {
              setVal(e.target.value);
              onValueChange?.(e.target.value);
            }}
          >
            {placeholder && <option value="">{placeholder}</option>}
            {options?.map((opt: any) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      );
    },
  };
});

jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

const ticketOptionsMock = {
  fetchProjects: mockFetchProjects,
  fetchIssueTypes: mockFetchIssueTypes,
  fetchPriorities: mockFetchPriorities,
  fetchOccurredAtOptions: mockFetchOccurredAtOptions,
  fetchProjectProductHierarchy: mockFetchProjectProductHierarchy,
};

jest.mock("@/hooks/useTicketOptions", () => ({
  useTicketOptions: () => ticketOptionsMock,
}));

describe("CreateLinkedRequestModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUserSession.mockReturnValue({ user: { email: "agent@mips.com", accountType: "atlassian" } });
    mockFetchProjects.mockResolvedValue([
      { value: "NEWSCRUM", label: "New Scrum" },
    ]);
    mockFetchIssueTypes.mockResolvedValue([
      { value: "10001", label: "Bug" },
    ]);
    mockFetchPriorities.mockResolvedValue([
      { value: "1", label: "High" },
    ]);
    mockFetchOccurredAtOptions.mockResolvedValue([
      { value: "Regression Testing", label: "Regression Testing" },
    ]);
    mockFetchProjectProductHierarchy.mockResolvedValue({
      hasProductHierarchy: false,
      l1: "",
      l2Options: [],
    });
    (http.post as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, key: "NEWSCRUM-1" }),
    });
  });

  it("renders the modal and form fields", async () => {
    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    expect(screen.getByText("Create Linked Request")).toBeInTheDocument();
    expect(screen.getByText("Project")).toBeInTheDocument();
    expect(screen.getAllByText(/Issue type/i)[0]).toBeInTheDocument();
    expect(screen.getByText("Summary")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Priority")).toBeInTheDocument();
      expect(screen.getByText("Occurred At")).toBeInTheDocument();
    });
  });

  it("disables Create button and shows toast 'Read Only mode' when clicked by a readonlyagent", async () => {
    mockUserSession.mockReturnValue({
      user: { email: "readonly@mips.com", accountType: "readonlyagent" },
    });

    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    const createBtn = screen.getByRole("button", { name: "Create" });
    expect(createBtn).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(createBtn);
    expect(mockShowToast).toHaveBeenCalledWith("Read Only mode", "info");
    expect(http.post).not.toHaveBeenCalled();
  });

  it("allows full access agent to submit the form and call the API", async () => {
    const mockOnSuccess = jest.fn();
    const mockOnClose = jest.fn();

    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={mockOnClose}
        ticketKey="UN-100"
        onSuccess={mockOnSuccess}
      />
    );

    await waitFor(() => {
      expect(mockFetchProjects).toHaveBeenCalledWith(true);
      expect(mockFetchOccurredAtOptions).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Occurred At" })).toHaveValue("Regression Testing");
    });

    fireEvent.change(screen.getByPlaceholderText("Brief summary of the request"), {
      target: { value: "New bug summary" },
    });

    const createBtn = screen.getByRole("button", { name: "Create" });
    await waitFor(() => {
      expect(createBtn).not.toBeDisabled();
    });

    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(http.post).toHaveBeenCalledWith(
        "/api/jira/tickets/UN-100/linked-requests",
        expect.objectContaining({ summary: "New bug summary" }),
        { headers: { "Idempotency-Key": expect.any(String) } }
      );
      expect(mockShowToast).toHaveBeenCalledWith("Linked request created successfully", "success");
      expect(mockOnClose).toHaveBeenCalled();
      expect(mockOnSuccess).toHaveBeenCalled();
    });
  });

  it("renders Product L1 and L2 dropdown when project has product hierarchy and submits them", async () => {
    mockFetchProjects.mockResolvedValue([
      { value: "10400", label: "ASIP", name: "ASIP", key: "ASIP2" },
    ]);
    mockFetchProjectProductHierarchy.mockResolvedValue({
      hasProductHierarchy: true,
      l1: "ASIP DESIGNER - ASIP PROGRAMMER",
      l2Options: [
        { value: "None", label: "None" },
        { value: "ASIP Designer", label: "ASIP Designer" },
        { value: "ASIP Programmer", label: "ASIP Programmer" },
      ],
    });

    const mockOnClose = jest.fn();
    const mockOnSuccess = jest.fn();

    const { container } = render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={mockOnClose}
        ticketKey="UN-100"
        onSuccess={mockOnSuccess}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Product L1")).toBeInTheDocument();
      expect(screen.getByText("Product L2")).toBeInTheDocument();
    });

    const l1Input = screen.getByDisplayValue("ASIP DESIGNER - ASIP PROGRAMMER");
    expect(l1Input).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText("Brief summary of the request"), {
      target: { value: "Test hierarchy ticket" },
    });

    const l2Select = screen.getByRole("combobox", { name: "Product L2" });
    await act(async () => {
      fireEvent.change(l2Select, { target: { value: "ASIP Designer" } });
    });

    await waitFor(() => {
      expect(l2Select).toHaveValue("ASIP Designer");
    });

    const form = screen.getByRole("button", { name: "Create" }).closest("form")!;
    await act(async () => {
      fireEvent.submit(form);
    });

    await waitFor(() => {
      expect(http.post).toHaveBeenCalledWith(
        "/api/jira/tickets/UN-100/linked-requests",
        expect.objectContaining({
          summary: "Test hierarchy ticket",
          productL1: "ASIP DESIGNER - ASIP PROGRAMMER",
          productL2: "ASIP Designer",
          projectName: "ASIP",
          projectKey: "ASIP2",
        }),
        expect.anything()
      );
    });
  });

  it("disables Create button while product hierarchy lookup is in flight", async () => {
    let resolveHierarchy: (val: any) => void = () => { };
    mockFetchProjectProductHierarchy.mockReturnValue(
      new Promise((resolve) => {
        resolveHierarchy = resolve;
      })
    );

    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    await waitFor(() => {
      expect(mockFetchProjects).toHaveBeenCalled();
    });

    // Button shows loader and is disabled while in flight
    await waitFor(() => {
      const submitBtn = screen.getByRole("button", { name: "Create" });
      expect(submitBtn).toBeDisabled();
    });

    // Resolve the hierarchy call
    await act(async () => {
      resolveHierarchy({ hasProductHierarchy: false, l1: "", l2Options: [] });
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Create" })).not.toBeDisabled();
    });
  });

  it("resets project and form fields when modal is closed and reopened", async () => {
    mockFetchProjects.mockResolvedValue([
      { value: "PROJECT_1", label: "Project One" },
      { value: "PROJECT_2", label: "Project Two" },
    ]);

    const { rerender } = render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    await waitFor(() => {
      expect(mockFetchProjects).toHaveBeenCalled();
    });

    const projectSelect = screen.getByRole("combobox", { name: "Project" });
    await waitFor(() => {
      expect(projectSelect).toHaveValue("PROJECT_1");
    });

    // User changes project to PROJECT_2
    await act(async () => {
      fireEvent.change(projectSelect, { target: { value: "PROJECT_2" } });
    });
    expect(projectSelect).toHaveValue("PROJECT_2");

    // Close the modal
    rerender(
      <CreateLinkedRequestModal
        isOpen={false}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    // Reopen the modal
    rerender(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    // Should reset back to the default project (PROJECT_1)
    await waitFor(() => {
      const reopenedSelect = screen.getByRole("combobox", { name: "Project" });
      expect(reopenedSelect).toHaveValue("PROJECT_1");
    });
  });

  it("hides Priority and Occurred At dropdowns and submits without them when project has neither", async () => {
    mockFetchPriorities.mockResolvedValue([]);
    mockFetchOccurredAtOptions.mockResolvedValue([]);

    const mockOnClose = jest.fn();
    const mockOnSuccess = jest.fn();

    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={mockOnClose}
        ticketKey="UN-100"
        onSuccess={mockOnSuccess}
      />
    );

    await waitFor(() => {
      expect(mockFetchProjects).toHaveBeenCalled();
      expect(mockFetchIssueTypes).toHaveBeenCalled();
      expect(mockFetchPriorities).toHaveBeenCalled();
      expect(mockFetchOccurredAtOptions).toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Create" })).not.toBeDisabled();
    });

    expect(screen.queryByText("Priority")).not.toBeInTheDocument();
    expect(screen.queryByText("Occurred At")).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Brief summary of the request"), {
      target: { value: "Summary without priority or occurredAt" },
    });

    const form = screen.getByRole("button", { name: "Create" }).closest("form")!;
    await act(async () => {
      fireEvent.submit(form);
    });

    await waitFor(() => {
      expect(http.post).toHaveBeenCalledWith(
        "/api/jira/tickets/UN-100/linked-requests",
        expect.objectContaining({
          projectId: "NEWSCRUM",
          issueTypeId: "10001",
          summary: "Summary without priority or occurredAt",
        }),
        expect.anything()
      );
    });

    const submittedPayload = (http.post as jest.Mock).mock.calls[0][1];
    expect(submittedPayload).not.toHaveProperty("priorityId");
    expect(submittedPayload).not.toHaveProperty("occurredAt");
    expect(mockShowToast).toHaveBeenCalledWith("Linked request created successfully", "success");
    expect(mockOnClose).toHaveBeenCalled();
    expect(mockOnSuccess).toHaveBeenCalled();
  });

  it("shows only Priority when Occurred At is unavailable, and only Occurred At when Priority is unavailable", async () => {
    mockFetchProjects.mockResolvedValue([
      { value: "PRIO_ONLY", label: "Priority Only Project" },
      { value: "OCC_ONLY", label: "Occurred At Only Project" },
    ]);
    mockFetchIssueTypes.mockResolvedValue([{ value: "10001", label: "Bug" }]);
    mockFetchPriorities.mockImplementation(async (projId: string) => {
      if (projId === "PRIO_ONLY") return [{ value: "1", label: "High" }];
      return [];
    });
    mockFetchOccurredAtOptions.mockImplementation(async (projId: string) => {
      if (projId === "OCC_ONLY") return [{ value: "Release", label: "Release" }];
      return [];
    });

    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Priority")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create" })).not.toBeDisabled();
    });
    expect(screen.queryByText("Occurred At")).not.toBeInTheDocument();

    const projectSelect = screen.getByRole("combobox", { name: "Project" });
    await act(async () => {
      fireEvent.change(projectSelect, { target: { value: "OCC_ONLY" } });
    });

    await waitFor(() => {
      expect(screen.getByText("Occurred At")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create" })).not.toBeDisabled();
    });
    expect(screen.queryByText("Priority")).not.toBeInTheDocument();
  });

  it("blocks submission and shows validation toast when visible Priority or Occurred At is cleared", async () => {
    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Priority" })).toHaveValue("1");
      expect(screen.getByRole("combobox", { name: "Occurred At" })).toHaveValue("Regression Testing");
      expect(screen.getByRole("button", { name: "Create" })).not.toBeDisabled();
    });

    await act(async () => {
      fireEvent.change(screen.getByRole("combobox", { name: "Priority" }), { target: { value: "" } });
      fireEvent.change(screen.getByRole("combobox", { name: "Occurred At" }), { target: { value: "" } });
    });

    fireEvent.change(screen.getByPlaceholderText("Brief summary of the request"), {
      target: { value: "Summary with cleared priority and occurredAt" },
    });

    const form = screen.getByRole("button", { name: "Create" }).closest("form")!;
    await act(async () => {
      fireEvent.submit(form);
    });

    expect(mockShowToast).toHaveBeenCalledWith(
      "Please fill in mandatory fields: Priority, Occurred At",
      "error"
    );
    expect(http.post).not.toHaveBeenCalled();
  });

  it("blocks submission when project has product hierarchy and Product L1 or L2 is missing", async () => {
    mockFetchProjects.mockResolvedValue([
      { value: "10400", label: "ASIP", name: "ASIP", key: "ASIP2" },
    ]);
    mockFetchProjectProductHierarchy.mockResolvedValue({
      hasProductHierarchy: true,
      l1: "",
      l2Options: [],
    });

    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Product L1")).toBeInTheDocument();
    });

    // Clear productL2 (defaults to "None" when l2Options is empty)
    const l2Select = screen.getByRole("combobox", { name: "Product L2" });
    await act(async () => {
      fireEvent.change(l2Select, { target: { value: "" } });
    });

    fireEvent.change(screen.getByPlaceholderText("Brief summary of the request"), {
      target: { value: "Summary with missing hierarchy" },
    });

    const form = screen.getByRole("button", { name: "Create" }).closest("form")!;
    await act(async () => {
      fireEvent.submit(form);
    });

    expect(mockShowToast).toHaveBeenCalledWith(
      "Please fill in mandatory fields: Product L1, Product L2",
      "error"
    );
    expect(http.post).not.toHaveBeenCalled();
  });

  it("reloads Occurred At options reliably when switching projects multiple times and returning", async () => {
    mockFetchProjects.mockResolvedValue([
      { value: "10400", label: "ASIP", name: "ASIP", key: "ASIP2" },
      { value: "10500", label: "OTHER", name: "OTHER", key: "OTH" },
    ]);
    mockFetchIssueTypes.mockImplementation(async (projId: string) => {
      if (projId === "10400") return [{ value: "20001", label: "Bug" }];
      return [{ value: "30001", label: "Task" }];
    });
    mockFetchOccurredAtOptions.mockImplementation(async (projId: string, issueTypeId: string) => {
      if (projId === "10400" && issueTypeId === "20001") {
        return [{ value: "Regression Testing", label: "Regression Testing" }];
      }
      if (projId === "10500" && issueTypeId === "30001") {
        return [{ value: "Customer Site", label: "Customer Site" }];
      }
      return [];
    });

    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    const projectSelect = screen.getByRole("combobox", { name: "Project" });

    // Initial load for ASIP
    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Occurred At" })).toHaveValue("Regression Testing");
    });

    // Switch to OTHER
    await act(async () => {
      fireEvent.change(projectSelect, { target: { value: "10500" } });
    });
    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Occurred At" })).toHaveValue("Customer Site");
    });

    // Switch back to ASIP
    await act(async () => {
      fireEvent.change(projectSelect, { target: { value: "10400" } });
    });
    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Occurred At" })).toHaveValue("Regression Testing");
    });

    // Verify fetchOccurredAtOptions was never called with mismatched (project, issueType) pairs
    expect(mockFetchOccurredAtOptions).not.toHaveBeenCalledWith("10500", "20001");
    expect(mockFetchOccurredAtOptions).not.toHaveBeenCalledWith("10400", "30001");
  });

  it("hides Priority and Occurred At when switching from Bug to Story/Epic and shows them again for Bug/Task", async () => {
    mockFetchProjects.mockResolvedValue([
      { value: "10400", label: "ASIP", name: "ASIP", key: "ASIP2" },
    ]);
    mockFetchIssueTypes.mockResolvedValue([
      { value: "20001", label: "Bug" },
      { value: "20002", label: "Story" },
      { value: "20003", label: "Epic" },
      { value: "20004", label: "Task" },
    ]);
    mockFetchPriorities.mockImplementation(async (_projId: string, issueTypeId?: string) => {
      if (issueTypeId === "20001" || issueTypeId === "20004") {
        return [{ value: "1", label: "High" }];
      }
      return [];
    });
    mockFetchOccurredAtOptions.mockImplementation(async (_projId: string, issueTypeId?: string) => {
      if (issueTypeId === "20001" || issueTypeId === "20004") {
        return [{ value: "Regression Testing", label: "Regression Testing" }];
      }
      return [];
    });

    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    // Initially Bug is selected -> both Priority and Occurred At are visible
    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Priority" })).toHaveValue("1");
      expect(screen.getByRole("combobox", { name: "Occurred At" })).toHaveValue("Regression Testing");
    });

    const issueTypeSelect = screen.getByRole("combobox", { name: "Issue type" });

    // Switch to Story -> both Priority and Occurred At are hidden
    await act(async () => {
      fireEvent.change(issueTypeSelect, { target: { value: "20002" } });
    });
    await waitFor(() => {
      expect(mockFetchPriorities).toHaveBeenCalledWith("10400", "20002");
      expect(screen.queryByText("Priority")).not.toBeInTheDocument();
      expect(screen.queryByText("Occurred At")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create" })).not.toBeDisabled();
    });

    // Switch to Epic -> both remain hidden
    await act(async () => {
      fireEvent.change(issueTypeSelect, { target: { value: "20003" } });
    });
    await waitFor(() => {
      expect(mockFetchPriorities).toHaveBeenCalledWith("10400", "20003");
      expect(screen.queryByText("Priority")).not.toBeInTheDocument();
      expect(screen.queryByText("Occurred At")).not.toBeInTheDocument();
    });

    // Switch to Task -> both reappear
    await act(async () => {
      fireEvent.change(issueTypeSelect, { target: { value: "20004" } });
    });
    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Priority" })).toHaveValue("1");
      expect(screen.getByRole("combobox", { name: "Occurred At" })).toHaveValue("Regression Testing");
    });
  });

  it("clears stale Priority/Occurred At immediately on issue type switch, disables Create while pending, and omits them on submit", async () => {
    mockFetchProjects.mockResolvedValue([{ value: "10400", label: "ASIP", name: "ASIP", key: "ASIP2" }]);
    mockFetchIssueTypes.mockResolvedValue([
      { value: "20001", label: "Bug" },
      { value: "20002", label: "Story" },
    ]);

    let resolveStoryPriorities: (val: any) => void = () => {};
    let resolveStoryOccurredAt: (val: any) => void = () => {};

    mockFetchPriorities.mockImplementation((_projId: string, issueTypeId?: string) => {
      if (issueTypeId === "20001") return Promise.resolve([{ value: "1", label: "High" }]);
      return new Promise((resolve) => { resolveStoryPriorities = resolve; });
    });
    mockFetchOccurredAtOptions.mockImplementation((_projId: string, issueTypeId?: string) => {
      if (issueTypeId === "20001") return Promise.resolve([{ value: "Regression Testing", label: "Regression Testing" }]);
      return new Promise((resolve) => { resolveStoryOccurredAt = resolve; });
    });

    render(
      <CreateLinkedRequestModal
        isOpen={true}
        onClose={jest.fn()}
        ticketKey="UN-100"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Priority" })).toHaveValue("1");
      expect(screen.getByRole("combobox", { name: "Occurred At" })).toHaveValue("Regression Testing");
    });

    // Switch to Story -> stale dropdowns clear immediately and Create is disabled while loading
    const issueTypeSelect = screen.getByRole("combobox", { name: "Issue type" });
    await act(async () => {
      fireEvent.change(issueTypeSelect, { target: { value: "20002" } });
    });

    expect(screen.queryByText("Priority")).not.toBeInTheDocument();
    expect(screen.queryByText("Occurred At")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();

    // Resolve Story fetches as empty
    await act(async () => {
      resolveStoryPriorities([]);
      resolveStoryOccurredAt([]);
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Create" })).not.toBeDisabled();
    });

    fireEvent.change(screen.getByPlaceholderText("Brief summary of the request"), {
      target: { value: "Story created after switching from Bug" },
    });

    const form = screen.getByRole("button", { name: "Create" }).closest("form")!;
    await act(async () => {
      fireEvent.submit(form);
    });

    await waitFor(() => {
      expect(http.post).toHaveBeenCalledTimes(1);
    });
    const submittedPayload = (http.post as jest.Mock).mock.calls[0][1];
    expect(submittedPayload.issueTypeId).toBe("20002");
    expect(submittedPayload).not.toHaveProperty("priorityId");
    expect(submittedPayload).not.toHaveProperty("occurredAt");
  });
});
