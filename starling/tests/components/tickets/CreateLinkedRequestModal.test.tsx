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
    mockFetchOccurredAtOptions.mockResolvedValue([]);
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
    expect(screen.getByText("Priority")).toBeInTheDocument();
    expect(screen.getByText("Summary")).toBeInTheDocument();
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
      expect(mockFetchProjects).toHaveBeenCalled();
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
        expect.objectContaining({ summary: "New bug summary" })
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
        })
      );
    });
  });

  it("disables Create button while product hierarchy lookup is in flight", async () => {
    let resolveHierarchy: (val: any) => void = () => {};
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
});
