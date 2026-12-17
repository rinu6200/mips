import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AdminPanel from "@/components/AdminPanel";
import { API_ENDPOINTS } from "@/config/api";

jest.setTimeout(45000);

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: () => ({ user: null, loading: false }),
  clearSessionCache: jest.fn(),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/components/ui/DatePicker/DatePicker", () => ({
  DatePicker: ({ value, onChange, label }: any) => (
    <div>
      <label>{label}</label>
      <input
        aria-label={label || "Agreement Version Date"}
        value={value ? (value instanceof Date ? value.toISOString() : String(value)) : ""}
        onChange={(e) => onChange(new Date(e.target.value))}
      />
    </div>
  ),
}));
jest.mock("@/components/ui/Modal/Modal", () => ({
  Modal: ({ isOpen, children, title, onClose }: any) =>
    isOpen ? (
      <div role="dialog" aria-label={title}>
        <button aria-label="Close modal" onClick={onClose}>Close modal</button>
        {children}
      </div>
    ) : null,
}));
jest.mock("@/components/dialog/ConfirmDialog", () => ({
  __esModule: true,
  default: ({ open, title, confirmText, onConfirm, onCancel }: any) =>
    open ? (
      <div role="dialog" aria-label={title}>
        <button onClick={onConfirm}>{confirmText || "Confirm"}</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    ) : null,
}));
jest.mock("@/components/PathModel", () => ({
  __esModule: true,
  default: ({ open, onClose }: any) =>
    open ? (
      <div role="dialog" aria-label="Path Modal">
        <button onClick={onClose}>Close Path Modal</button>
      </div>
    ) : null,
}));
jest.mock("@/components/ImpersonationAuditTab", () => {
  return function MockImpersonationAuditTab() {
    return <div data-testid="impersonation-audit-tab">Impersonation Audit Tab Content</div>;
  };
});
jest.mock("@/components/ui", () => ({
  Alert: ({ description, children, onClose }: any) => (
    <div role="alert">
      {description || children}
      {onClose && <button aria-label="Close" onClick={onClose}>Close</button>}
    </div>
  ),
  Card: ({ children, className }: any) => <div className={className}>{children}</div>,
  CardHeader: ({ children, className }: any) => <div className={className}>{children}</div>,
  CardTitle: ({ children, className }: any) => <h3 className={className}>{children}</h3>,
  CardContent: ({ children, className }: any) => <div className={className}>{children}</div>,
  CardFooter: ({ children, className }: any) => <div className={className}>{children}</div>,
  Button: ({ children, onClick, disabled, className, ...props }: any) => (
    <button onClick={onClick} disabled={disabled} className={className} {...props}>{children}</button>
  ),
  Badge: ({ children, className }: any) => <span className={className}>{children}</span>,
  Text: ({ children, className }: any) => <span className={className}>{children}</span>,
  Input: (props: any) => <input {...props} />,
  SimpleTable: ({ columns, data }: any) => (
    <table>
      <thead>
        <tr>{columns?.map((c: any, i: number) => <th key={i}>{c.header || c.title}</th>)}</tr>
      </thead>
      <tbody>
        {data?.map((row: any, i: number) => (
          <tr key={i}>{columns?.map((c: any, j: number) => <td key={j}>{row[c.accessor || c.key] || (c.cell ? c.cell(row) : null)}</td>)}</tr>
        ))}
      </tbody>
    </table>
  ),
}));

const group = {
  id: "group-1", displayName: "partner-example-pyrenees-site1",
  logoName: "Example Company", siteName: "Example Site", allowedDomains: ["example.com"],
};
const newUser = { id: "new-user", displayName: "New User", mail: "new@example.com", userType: "Member" };
const member = { id: "member-1", displayName: "Existing User", mail: "existing@example.com", userType: "Member" };
const pendingMember = {
  id: "member-pending", displayName: "Invited User", mail: "invited@example.com", userType: "Member", registrationStatus: "pending",
};
const fetchMock = jest.fn();
let mockMembers: object[] = [member];
let mockResendResponse: { ok: boolean; data: unknown } = {
  ok: true, data: { message: "Invitation email resent to invited@example.com" },
};
const originalFetch = global.fetch;
let pendingRequests: object[] = [];
let assignments: object[] = [];
let mockActivityLogsData: any = { logs: [] };
let mockEvalAcceptancesData: any = null;

function mockApi(role = "group_admin", managedGroupIds = [group.id]) {
  fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
    let data: unknown = {};
    switch (url) {
      case API_ENDPOINTS.ADMIN_CONTEXT:
        data = { role, managedGroupIds, isSuperAdmin: role === "super_admin", isReadOnlyAdmin: role === "read_only_admin" };
        break;
      case API_ENDPOINTS.ADMIN_GROUPS:
        data = { groups: [group] };
        break;
      case API_ENDPOINTS.ADMIN_GROUP_ADMIN_ASSIGNMENTS:
        data = {
          assignments: { [group.id]: assignments },
          groupAllowedDomains: { [group.id]: ["example.com"] },
        };
        break;
      case API_ENDPOINTS.ADMIN_SET_GROUP_ADMIN_ASSIGNMENTS:
        assignments = JSON.parse(options?.body as string).admins;
        data = { message: "Assignments updated" };
        break;
      case API_ENDPOINTS.ADMIN_GROUP_ALLOWED_DOMAINS:
        data = { allowedDomains: ["example.com"] };
        break;
      case API_ENDPOINTS.ADMIN_GROUP_MEMBERS:
        data = { members: mockMembers };
        break;
      case API_ENDPOINTS.ADMIN_RESEND_CUSTOMER_INVITATION:
        return { ok: mockResendResponse.ok, json: async () => mockResendResponse.data };
      case API_ENDPOINTS.ADMIN_USERS_SEARCH:
        data = { users: [newUser] };
        break;
      case API_ENDPOINTS.ADMIN_GROUP_MEMBERSHIP_REQUESTS:
        data = { requests: pendingRequests };
        break;
      case API_ENDPOINTS.ADMIN_APPROVE_GROUP_MEMBERSHIP_REQUEST:
        pendingRequests = [];
        data = { message: "Membership change executed" };
        break;
      case API_ENDPOINTS.ADMIN_GET_ARTIFACTORY_PERMISSION_OF_GROUP:
        data = { existingPermission: { errors: ["No permission assigned"] } };
        break;
      case API_ENDPOINTS.ADMIN_ADD_USER:
        data = { message: "User added successfully", postAddSync: { applied: true } };
        break;
      case API_ENDPOINTS.ADMIN_REMOVE_USER:
        data = { message: "User removed successfully" };
        break;
      case API_ENDPOINTS.ADMIN_ACTIVITY_LOGS:
        data = mockActivityLogsData;
        break;
      case "/api/admin/evaluation-agreement/upload":
        data = { message: "Uploaded", version: "Nov 11, 2026" };
        break;
      case "/api/jira/evaluation-agreement":
        data = { content: "Sample Agreement Content", version: "1.0" };
        break;
      case API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_SEARCH:
        data = { users: [{ id: "entra-1", displayName: "Entra User", email: "entra@example.com" }] };
        break;
      case API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_GROUPS:
      case API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_PARTNER_GROUPS:
        data = { partnerGroups: [group.displayName], groups: [group.displayName] };
        break;
      case API_ENDPOINTS.ADMIN_REMOVE_ARTIFACTORY_PERMISSION_TO_GROUP:
        data = { message: "Removed Artifactory Permissions successfully" };
        break;
      case API_ENDPOINTS.ADMIN_CREATE_GROUP:
        data = {
          message: "Group created successfully!",
          group: { id: "created-group-1", displayName: "partner-testlogo-pyrenees-testsite" },
          metadata: { logoId: "testlogo", siteId: "testsite", logoName: "Test Logo", siteName: "Test Site", allowedDomains: ["test.com"] },
        };
        break;
      case API_ENDPOINTS.ADMIN_INVITE_USER:
        data = {
          message: "Invitation sent successfully",
          created: true,
          groupResult: { success: true },
        };
        break;
      case API_ENDPOINTS.ADMIN_CREATE_CUSTOMER_LOCAL:
        data = {
          message: "Customer created.",
          created: true,
          userEmail: JSON.parse(options?.body as string).email,
          groupResult: { groupId: group.id },
          invitation: { sent: true, invitationId: "inv-1", expiresAt: "2026-11-26T00:00:00+00:00" },
        };
        break;
      case API_ENDPOINTS.ADMIN_DELETE_GROUP:
        data = { message: "Group deleted successfully" };
        break;
      case API_ENDPOINTS.ADMIN_ASSIGN_ARTIFACTORY_PERMISSION_TO_GROUP:
        data = {
          message: "Artifactory permission assigned successfully",
          existingPermission: { errors: [] },
          product_table: [],
        };
        break;
      case API_ENDPOINTS.ADMIN_REMOVE_ARTIFACTORY_PERMISSION_TO_GROUP:
        data = { message: "Artifactory permission removed successfully" };
        break;
      case API_ENDPOINTS.ADMIN_ASSIGN_GROUP_TO_APPLICATIONS:
        data = { message: "Assigned to applications successfully" };
        break;
      case API_ENDPOINTS.ADMIN_FNO_SITE_ACCOUNT_STATUS:
        data = { logoId: "logo-1", siteId: "site-1", logoAccountExists: true, siteAccountExists: false, canCreateSiteAccount: true };
        break;
      case API_ENDPOINTS.ADMIN_FNO_SITE_ACCOUNT_CREATE:
        data = { message: "FNO site account created", logoId: "logo-1", siteId: "site-1", logoAccountExists: true, siteAccountExists: true };
        break;
      default:
        if (url.startsWith(API_ENDPOINTS.ADMIN_AGREEMENT_ACCEPTANCES)) {
          data = mockEvalAcceptancesData || {
            acceptances: [
              {
                acceptanceId: "acc-1",
                ticketId: "TICK-101",
                userEmail: "user@example.com",
                acceptedAt: "2026-11-01T00:00:00Z",
                version: "1.0",
              },
            ],
            total: 1,
            nextCursor: null,
          };
        }
        break;
    }
    return { ok: true, json: async () => data };
  });
}

async function selectGroup() {
  const button = await screen.findByRole("button", { name: /Example Company/ }, { timeout: 8000 });
  await act(async () => { fireEvent.click(button); });
}

async function openMembershipManagement() {
  await selectGroup();
  fireEvent.click(await screen.findByRole("button", { name: "Manage" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add/Remove Members" }));
}

beforeEach(() => {
  global.fetch = fetchMock;
  fetchMock.mockReset();
  pendingRequests = [];
  assignments = [{ email: "admin@example.com", role: "group_admin" }];
  mockActivityLogsData = { logs: [] };
  mockEvalAcceptancesData = null;
  mockMembers = [member];
  mockResendResponse = { ok: true, data: { message: "Invitation email resent to invited@example.com" } };
  jest.spyOn(window, "confirm").mockReturnValue(true);
  mockApi();
});

afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

it("lets an assigned site admin add users directly without creating requests", async () => {
  render(<AdminPanel />);
  await openMembershipManagement();
  expect(screen.queryByRole("button", { name: "Manage Admins" })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole("checkbox", { name: /New User/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add Selected Users" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(API_ENDPOINTS.ADMIN_ADD_USER, expect.objectContaining({
    credentials: "include",
    body: JSON.stringify({ groupId: group.id, userEmail: newUser.mail }),
  })));
  expect(await screen.findByText("Direct Add")).toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => url === API_ENDPOINTS.ADMIN_CREATE_GROUP_MEMBERSHIP_REQUEST)).toBe(false);
});

it("lets an assigned site admin remove a member directly", async () => {
  render(<AdminPanel />);
  await openMembershipManagement();
  fireEvent.click(await screen.findByTitle("Remove user"));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(API_ENDPOINTS.ADMIN_REMOVE_USER, expect.objectContaining({
    body: JSON.stringify({ groupId: group.id, userId: member.id }),
  })));
  expect(await screen.findByText("User removed successfully")).toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => url === API_ENDPOINTS.ADMIN_CREATE_GROUP_MEMBERSHIP_REQUEST)).toBe(false);
});

it("lets an assigned site admin remove selected members directly", async () => {
  render(<AdminPanel />);
  await openMembershipManagement();
  fireEvent.click(await screen.findByRole("checkbox", { name: /Existing User/ }));
  fireEvent.click(screen.getByRole("button", { name: "Remove Selected Users" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(API_ENDPOINTS.ADMIN_REMOVE_USER, expect.objectContaining({
    body: JSON.stringify({ groupId: group.id, userId: member.id }),
  })));
  expect(await screen.findByText("1 user(s) processed successfully.")).toBeInTheDocument();
});

it("shows activity logs scoped to the selected site-admin group", async () => {
  render(<AdminPanel />);
  await openMembershipManagement();
  fireEvent.click(screen.getByRole("button", { name: "Activity Logs" }));
  await waitFor(() => {
    const calls = fetchMock.mock.calls.filter(([url]) => url === API_ENDPOINTS.ADMIN_ACTIVITY_LOGS);
    expect(calls.length).toBeGreaterThan(0);
    for (const [, options] of calls) {
      expect(JSON.parse(options.body).groupId).toBe(group.id);
    }
  });
});

describe("resend customer invitation", () => {
  const resendCalls = () =>
    fetchMock.mock.calls.filter(([url]) => url === API_ENDPOINTS.ADMIN_RESEND_CUSTOMER_INVITATION);

  beforeEach(() => {
    mockMembers = [member, pendingMember];
  });

  it("shows the pending badge and lets a super admin resend after confirming", async () => {
    mockApi("super_admin");
    render(<AdminPanel />);
    await openMembershipManagement();

    expect(await screen.findByText("Pending registration")).toBeInTheDocument();
    // Only the pending member gets a resend button
    expect(screen.getAllByTitle("Resend invitation")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: `Resend invitation to ${pendingMember.mail}` }));

    expect(await screen.findByText("Resend Invitation")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`new invitation email to ${pendingMember.mail}`))).toBeInTheDocument();
    expect(resendCalls()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Resend" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_RESEND_CUSTOMER_INVITATION,
      expect.objectContaining({ body: JSON.stringify({ groupId: group.id, userId: pendingMember.id }) }),
    ));
    expect(await screen.findByText("Invitation email resent to invited@example.com")).toBeInTheDocument();
  });

  it("does not resend when the admin cancels", async () => {
    mockApi("super_admin");
    render(<AdminPanel />);
    await openMembershipManagement();

    fireEvent.click(await screen.findByTitle("Resend invitation"));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    expect(screen.queryByText("Resend Invitation")).not.toBeInTheDocument();
    expect(resendCalls()).toHaveLength(0);
  });

  it("shows the backend error when resend fails", async () => {
    mockApi("super_admin");
    mockResendResponse = { ok: false, data: { detail: "This user has no pending registration" } };
    render(<AdminPanel />);
    await openMembershipManagement();

    fireEvent.click(await screen.findByTitle("Resend invitation"));
    fireEvent.click(await screen.findByRole("button", { name: "Resend" }));

    expect(await screen.findByText("This user has no pending registration")).toBeInTheDocument();
    expect(screen.queryByText("Resend Invitation")).not.toBeInTheDocument();
  });

  it("shows the badge but no resend button to site admins", async () => {
    render(<AdminPanel />);
    await openMembershipManagement();

    expect(await screen.findByText("Pending registration")).toBeInTheDocument();
    expect(screen.queryByTitle("Resend invitation")).not.toBeInTheDocument();
  });

  it("labels resend entries in the activity log", async () => {
    mockActivityLogsData = {
      logs: [
        { logId: "l1", timestamp: "2026-11-25T00:00:00Z", action: "resend_invitation", actorEmail: "a@x.com", metadata: { invitationSent: true } },
        { logId: "l2", timestamp: "2026-11-25T00:00:00Z", action: "resend_invitation", actorEmail: "a@x.com", metadata: { invitationSent: false } },
      ],
    };
    render(<AdminPanel />);
    await openMembershipManagement();
    fireEvent.click(screen.getByRole("button", { name: "Activity Logs" }));

    expect(await screen.findByText("Resend Invitation")).toBeInTheDocument();
    expect(screen.getByText("Resend Invitation failed")).toBeInTheDocument();
  });
});

it.each([
  ["read_only_admin", [group.id]],
  ["group_admin", []],
])("does not expose membership management for %s without write authority", async (role, groups) => {
  mockApi(role, groups);
  render(<AdminPanel />);
  await selectGroup();
  expect(screen.queryByRole("button", { name: "Manage" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add/Remove Members" })).not.toBeInTheDocument();
});

async function openAdminAssignments() {
  await selectGroup();
  const manageButton = await screen.findByRole("button", { name: "Manage" });
  await act(async () => { fireEvent.click(manageButton); });
  fireEvent.click(await screen.findByRole("button", { name: "Manage Admins" }));
}

it.each(["internal", "external"])("displays legacy %s assignments as Group Admin with no type selector", async (adminType) => {
  assignments = [{ email: member.mail, adminType }];
  mockApi("super_admin");
  render(<AdminPanel />);
  await openAdminAssignments();
  expect(screen.getByRole("checkbox", { name: "Assign Existing User as Group Admin" })).toBeChecked();
  expect(screen.getAllByText("Group Admin").length).toBeGreaterThan(0);
  expect(screen.queryByText(/Internal|External/)).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.queryByText("Select Group")).not.toBeInTheDocument();
  expect(screen.queryByText(/Group Admins can add or remove users in their assigned groups/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save Assignments" }));
  expect(await screen.findByText("Assignments updated")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(API_ENDPOINTS.ADMIN_SET_GROUP_ADMIN_ASSIGNMENTS, expect.objectContaining({
    body: JSON.stringify({ groupId: group.id, admins: [{ email: member.mail }], groupAllowedDomains: ["example.com"] }),
  }));
});

it("assigns a member as Group Admin without selecting a type", async () => {
  assignments = [];
  mockApi("super_admin");
  render(<AdminPanel />);
  await openAdminAssignments();
  fireEvent.click(screen.getByRole("checkbox", { name: "Assign Existing User as Group Admin" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Assignments" }));
  expect(await screen.findByText("Assignments updated")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(API_ENDPOINTS.ADMIN_SET_GROUP_ADMIN_ASSIGNMENTS, expect.objectContaining({
    body: JSON.stringify({ groupId: group.id, admins: [{ email: member.mail }], groupAllowedDomains: ["example.com"] }),
  }));
});

it("allows clearing all Group Admins while retaining allowed domains", async () => {
  assignments = [{ email: member.mail, role: "group_admin" }];
  mockApi("super_admin");
  render(<AdminPanel />);
  await openAdminAssignments();
  fireEvent.click(screen.getByRole("checkbox", { name: "Assign Existing User as Group Admin" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Assignments" }));
  expect(await screen.findByText("No Group Admins assigned. Super Admins can manage this group.")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(API_ENDPOINTS.ADMIN_SET_GROUP_ADMIN_ASSIGNMENTS, expect.objectContaining({
    body: JSON.stringify({ groupId: group.id, admins: [], groupAllowedDomains: ["example.com"] }),
  }));
});

it("navigates to Evaluation Agreement tab as super admin and displays agreement data", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);
  const agreementTabBtn = await screen.findByRole("button", { name: "Evaluation Agreement" });
  await act(async () => {
    fireEvent.click(agreementTabBtn);
  });
  expect(await screen.findByText(/Upload a Microsoft Word document/i)).toBeInTheDocument();
  expect(screen.getByText(/Sample Agreement Content/i)).toBeInTheDocument();
});

it("navigates to Audit Logs tab as super admin and displays acceptance logs", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);
  const auditLogsTabBtn = await screen.findByRole("button", { name: "Audit Logs" });
  await act(async () => {
    fireEvent.click(auditLogsTabBtn);
  });
  expect(await screen.findByText("Showing 1 of 1")).toBeInTheDocument();
  expect(await screen.findByText("TICK-101")).toBeInTheDocument();
  expect(screen.getByText("user@example.com")).toBeInTheDocument();
});

it("allows searching and selecting Entra customers in landing user search mode", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);
  const userSearchTabBtn = await screen.findByRole("button", { name: "User Search" });
  await act(async () => {
    fireEvent.click(userSearchTabBtn);
  });

  const searchInput = screen.getByPlaceholderText("Search customer email or prefix");
  fireEvent.change(searchInput, { target: { value: "entra" } });

  const searchForm = searchInput.closest("form");
  if (searchForm) {
    await act(async () => {
      fireEvent.submit(searchForm);
    });
  }

  const entraUserBtn = await screen.findByText("Entra User");
  await act(async () => {
    fireEvent.click(entraUserBtn);
  });
  expect((await screen.findAllByText("entra@example.com")).length).toBeGreaterThan(0);
});

it("creates a new group as super admin in workflow mode", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  const createBtn = await screen.findByRole("button", { name: /Create/i });
  await act(async () => {
    fireEvent.click(createBtn);
  });

  expect(await screen.findByRole("heading", { name: "Create New Group" })).toBeInTheDocument();

  // Fill in form fields
  const typeSelect = screen.getByLabelText(/Group Type/i);
  fireEvent.change(typeSelect, { target: { value: "pyrenees" } });

  fireEvent.change(screen.getByPlaceholderText("e.g., mips"), { target: { value: "testlogo" } });
  fireEvent.change(screen.getByPlaceholderText("e.g., example-site"), { target: { value: "testsite" } });
  fireEvent.change(screen.getByPlaceholderText("e.g., MIPS"), { target: { value: "Test Logo" } });
  fireEvent.change(screen.getByPlaceholderText("e.g., Example Plant"), { target: { value: "Test Site" } });

  // Add allowed domain
  const domainInput = screen.getByPlaceholderText("e.g., partner.com");
  fireEvent.change(domainInput, { target: { value: "test.com" } });
  fireEvent.click(screen.getByRole("button", { name: "Add Domain" }));
  expect(screen.getByText("@test.com")).toBeInTheDocument();

  // Submit
  const submitBtn = screen.getByRole("button", { name: "Create Group" });
  await act(async () => {
    fireEvent.click(submitBtn);
  });

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_CREATE_GROUP,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          displayName: "partner-testlogo-pyrenees-testsite",
          groupType: "pyrenees",
          logoId: "testlogo",
          siteId: "testsite",
          logoName: "Test Logo",
          siteName: "Test Site",
          description: "",
          allowedDomains: ["test.com"],
        }),
      })
    );
  });
  expect(await screen.findByText("Group created successfully!")).toBeInTheDocument();
});

it("creates a customer local account via modal", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await openMembershipManagement();

  const createCustomerBtn = await screen.findByRole("button", { name: /Create Customer/i });
  await act(async () => {
    fireEvent.click(createCustomerBtn);
  });

  const dialog = await screen.findByRole("dialog", { name: "Create Customer" });
  expect(dialog).toBeInTheDocument();

  const inputs = dialog.querySelectorAll("input");
  // firstName, lastName, email
  fireEvent.change(inputs[0], { target: { value: "John" } });
  fireEvent.change(inputs[1], { target: { value: "Doe" } });
  fireEvent.change(inputs[2], { target: { value: "john.doe@customer.com" } });

  const submitBtn = dialog.querySelector('button[type="submit"]');
  if (submitBtn) {
    await act(async () => {
      fireEvent.click(submitBtn);
    });
  }

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_CREATE_CUSTOMER_LOCAL,
      expect.objectContaining({
        method: "POST",
      })
    );
  });
  expect(await screen.findByText("Customer created. Invitation email sent to john.doe@customer.com.")).toBeInTheDocument();
});

it("deletes a group as super admin", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await selectGroup();

  const deleteBtn = await screen.findByRole("button", { name: "Delete" });
  await act(async () => {
    fireEvent.click(deleteBtn);
  });

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_DELETE_GROUP,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ groupId: group.id }),
      })
    );
  });
});

it("assigns group to Artifactory cloud as super admin", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await selectGroup();
  fireEvent.click(await screen.findByRole("button", { name: "Manage" }));
  fireEvent.click(await screen.findByRole("button", { name: "Details" }));

  const assignArtifactoryBtn = await screen.findByRole("button", { name: /Add Group To Artifactory/i });
  await act(async () => {
    fireEvent.click(assignArtifactoryBtn);
  });

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_ASSIGN_GROUP_TO_APPLICATIONS,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ groupId: group.id, target: "artifactory_cloud" }),
      })
    );
  });
});

it("creates FNO site account as super admin", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await selectGroup();
  fireEvent.click(await screen.findByRole("button", { name: "Manage" }));
  fireEvent.click(await screen.findByRole("button", { name: "Details" }));

  const createFnoBtn = await screen.findByRole("button", { name: /Create Account in FNO/i });
  await act(async () => {
    fireEvent.click(createFnoBtn);
  });

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_FNO_SITE_ACCOUNT_CREATE,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ groupId: group.id }),
      })
    );
  });
});

it("provisions Artifactory permission via confirm dialog as super admin", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await selectGroup();
  fireEvent.click(await screen.findByRole("button", { name: "Manage" }));
  fireEvent.click(await screen.findByRole("button", { name: "Details" }));

  const addPermBtn = await screen.findByRole("button", { name: /Add Artifactory Permissions To Group/i });
  await act(async () => {
    fireEvent.click(addPermBtn);
  });

  const dialog = await screen.findByRole("dialog", { name: /Provision Artifactory Permission/i });
  expect(dialog).toBeInTheDocument();

  const applyBtn = screen.getByRole("button", { name: "Apply" });
  await act(async () => {
    fireEvent.click(applyBtn);
  });

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_ASSIGN_ARTIFACTORY_PERMISSION_TO_GROUP,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ groupId: group.id }),
      })
    );
  });
});

it("handles adding and removing allowed domains in group admin assignment", async () => {
  assignments = [];
  mockApi("super_admin");
  render(<AdminPanel />);
  await openAdminAssignments();

  // Add domain
  const domainInput = screen.getByPlaceholderText("Add domain (e.g., partner.com)");
  fireEvent.change(domainInput, { target: { value: "partner2.com" } });
  const addBtn = domainInput.parentElement!.querySelector("button")!;
  fireEvent.click(addBtn);

  expect(screen.getByText("@partner2.com")).toBeInTheDocument();

  // Remove existing domain
  const removeExampleBtn = screen.getByRole("button", { name: "Remove example.com" });
  fireEvent.click(removeExampleBtn);
  expect(screen.queryByRole("button", { name: "Remove example.com" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Save Assignments" }));
  expect(await screen.findByText("Assignments updated")).toBeInTheDocument();
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_SET_GROUP_ADMIN_ASSIGNMENTS,
      expect.objectContaining({
        body: JSON.stringify({
          groupId: group.id,
          admins: [],
          groupAllowedDomains: ["partner2.com"],
        }),
      })
    );
  });
});

it("uploads agreement document with version date and handles invalid file type", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  fireEvent.click(await screen.findByRole("button", { name: "Evaluation Agreement" }));

  // File input
  const fileInput = document.getElementById("docx-upload-input") as HTMLInputElement;
  expect(fileInput).toBeInTheDocument();

  // Invalid file
  const invalidFile = new File(["dummy content"], "agreement.pdf", { type: "application/pdf" });
  fireEvent.change(fileInput, { target: { files: [invalidFile] } });
  expect(screen.getByText("Only Microsoft Word (.docx) files are supported.")).toBeInTheDocument();

  // Valid file
  const validFile = new File(["dummy docx content"], "agreement.docx", {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  fireEvent.change(fileInput, { target: { files: [validFile] } });
  expect(screen.getByText("agreement.docx")).toBeInTheDocument();

  // Set date
  const dateInput = screen.getByLabelText("Agreement Version Date");
  fireEvent.change(dateInput, { target: { value: "2026-11-11" } });

  // Submit
  const uploadBtn = screen.getByRole("button", { name: /Upload & Publish/i });
  await act(async () => {
    fireEvent.click(uploadBtn);
  });

  await waitFor(() => {
    expect(screen.getByText(/uploaded and published successfully/i)).toBeInTheDocument();
  });
});

it("renders rich activity logs with permission and sync details, filters, and loads more", async () => {
  mockActivityLogsData = {
    logs: [
      {
        logId: "log-perm-success",
        action: "create_permission",
        outcome: "success",
        createdDateTime: "2026-11-10T12:00:00Z",
        actorDisplayName: "Admin User",
        targetUserDisplayName: "Target User",
        groupDisplayName: "Example Company",
        metadata: {
          includesPattern: "starling/**",
          excludesPattern: "secret/**",
          permissionName: "Starling Perm",
          permissionId: "perm-123",
          source: "Auto",
          repositories: ["repo-prod-1"],
          principals: {
            groups: {
              "grp-1": ["read", "write"],
            },
          },
          previousPermissionData: { old: true },
        },
      },
      {
        logId: "log-perm-fail",
        action: "create_permission",
        outcome: "failure",
        createdDateTime: "2026-11-10T12:01:00Z",
        actorDisplayName: "Admin User",
        metadata: {
          error_details: "Timeout occurred creating permission",
        },
      },
      {
        logId: "log-add-user",
        action: "add_user",
        outcome: "success",
        createdDateTime: "2026-11-10T12:02:00Z",
        actorDisplayName: "Admin User",
        targetUserDisplayName: "Added User",
        metadata: {
          postAddSync: {
            status: "applied",
            siteId: "SITE-123",
            fnoPortalGroupAssigned: true,
            companyNameUpdated: true,
            jsmSync: {
              status: "applied",
              orgName: "Starling Org",
              orgId: "org-1",
              accountId: "acc-101",
            },
          },
        },
      },
    ],
    nextCursor: "cursor-next-page",
  };

  render(<AdminPanel />);
  await openMembershipManagement();
  fireEvent.click(screen.getByRole("button", { name: "Activity Logs" }));

  // Check logs rendered
  expect(await screen.findByText("Starling Perm")).toBeInTheDocument();
  expect(screen.getByText("Timeout occurred creating permission")).toBeInTheDocument();
  expect(screen.getByText("SITE-123")).toBeInTheDocument();
  expect(screen.getByText("Starling Org")).toBeInTheDocument();

  // Test action filter
  const actionSelect = screen.getByRole("combobox");
  fireEvent.change(actionSelect, { target: { value: "create_permission" } });

  const searchBtn = screen.getByRole("button", { name: /Search/i });
  await act(async () => {
    fireEvent.click(searchBtn);
  });

  // Test reset
  const resetBtn = screen.getByRole("button", { name: /Reset/i });
  await act(async () => {
    fireEvent.click(resetBtn);
  });

  // Test Load More
  const loadMoreBtn = await screen.findByRole("button", { name: /Load More/i });
  await act(async () => {
    fireEvent.click(loadMoreBtn);
  });
});

it("exports evaluation agreement audit logs to CSV and handles search filters", async () => {
  mockApi("super_admin");
  mockEvalAcceptancesData = {
    acceptances: [
      {
        acceptanceId: "acc-1",
        ticketId: "UN-100",
        userEmail: "audit@example.com",
        agreementVersion: "1.0",
        createdAt: "2026-11-01T00:00:00Z",
      },
    ],
    total: 1,
    nextCursor: "cursor-eval-2",
  };

  // Mock URL methods
  window.URL.createObjectURL = jest.fn(() => "blob:mock-url");
  window.URL.revokeObjectURL = jest.fn();

  render(<AdminPanel />);

  fireEvent.click(await screen.findByRole("button", { name: "Audit Logs" }));

  expect(await screen.findByText("UN-100")).toBeInTheDocument();
  expect(screen.getByText("audit@example.com")).toBeInTheDocument();

  // Export CSV
  const exportBtn = screen.getByRole("button", { name: /Export CSV/i });
  fireEvent.click(exportBtn);
  expect(window.URL.createObjectURL).toHaveBeenCalled();
  expect(window.URL.revokeObjectURL).toHaveBeenCalled();

  // Search filter
  const ticketInput = screen.getByPlaceholderText("e.g. UN-1234");
  fireEvent.change(ticketInput, { target: { value: "UN-100" } });
  const searchBtn = screen.getByRole("button", { name: "Search" });
  await act(async () => {
    fireEvent.click(searchBtn);
  });

  // Reset filter
  const resetBtn = screen.getByRole("button", { name: "Reset" });
  await act(async () => {
    fireEvent.click(resetBtn);
  });

  // Load More
  const loadMoreBtn = await screen.findByRole("button", { name: "Load More" });
  await act(async () => {
    fireEvent.click(loadMoreBtn);
  });
});

it("fills optional fields when creating customer local account", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await openMembershipManagement();

  const createCustomerBtn = await screen.findByRole("button", { name: /Create Customer/i });
  await act(async () => {
    fireEvent.click(createCustomerBtn);
  });

  const dialog = await screen.findByRole("dialog", { name: "Create Customer" });
  expect(dialog).toBeInTheDocument();

  const inputs = dialog.querySelectorAll("input");
  // firstName, lastName, email, jobTitle, streetAddress, city, state, postalCode
  fireEvent.change(inputs[0], { target: { value: "Alice" } });
  fireEvent.change(inputs[1], { target: { value: "Smith" } });
  fireEvent.change(inputs[2], { target: { value: "alice.smith@customer.com" } });
  if (inputs[3]) fireEvent.change(inputs[3], { target: { value: "Engineer" } });
  if (inputs[4]) fireEvent.change(inputs[4], { target: { value: "123 Main St" } });
  if (inputs[5]) fireEvent.change(inputs[5], { target: { value: "Cityville" } });
  if (inputs[6]) fireEvent.change(inputs[6], { target: { value: "CA" } });
  if (inputs[7]) fireEvent.change(inputs[7], { target: { value: "90210" } });

  const submitBtn = dialog.querySelector('button[type="submit"]');
  if (submitBtn) {
    await act(async () => {
      fireEvent.click(submitBtn);
    });
  }

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_CREATE_CUSTOMER_LOCAL,
      expect.objectContaining({
        method: "POST",
      })
    );
  });
  expect(await screen.findByText("Customer created. Invitation email sent to alice.smith@customer.com.")).toBeInTheDocument();
});

it("handles Entra customer search, customer selection, and partner group selection", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  // Switch to User Search landing mode
  const userSearchTab = await screen.findByRole("button", { name: /User Search/i });
  await act(async () => {
    fireEvent.click(userSearchTab);
  });

  expect(screen.getByText("Find Customer")).toBeInTheDocument();

  // Search for customer
  const searchInput = screen.getByPlaceholderText(/Search customer email or prefix/i);
  fireEvent.change(searchInput, { target: { value: "entra" } });

  const searchBtn = screen.getByRole("button", { name: /^Search$/i });
  await act(async () => {
    fireEvent.click(searchBtn);
  });

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_SEARCH,
      expect.objectContaining({ method: "POST" })
    );
  });

  // Select customer from results
  const customerResult = await screen.findByText("entra@example.com");
  await act(async () => {
    fireEvent.click(customerResult.closest("button")!);
  });

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_PARTNER_GROUPS,
      expect.objectContaining({ method: "POST" })
    );
  });

  // Partner group is listed
  const groupBtn = await screen.findByText("partner-example-pyrenees-site1");
  expect(groupBtn).toBeInTheDocument();

  // Click group to select it
  await act(async () => {
    fireEvent.click(groupBtn.closest("button")!);
  });

  // Verify group details pane renders
  expect(await screen.findByText("Users in this group (admins pinned on top)")).toBeInTheDocument();
});

it("handles Entra customer partner group manage workflow", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  const userSearchTab = await screen.findByRole("button", { name: /User Search/i });
  await act(async () => {
    fireEvent.click(userSearchTab);
  });

  const searchInput = screen.getByPlaceholderText(/Search customer email or prefix/i);
  fireEvent.change(searchInput, { target: { value: "entra" } });

  const searchBtn = screen.getByRole("button", { name: /^Search$/i });
  await act(async () => {
    fireEvent.click(searchBtn);
  });

  const customerResult = await screen.findByText("entra@example.com");
  await act(async () => {
    fireEvent.click(customerResult.closest("button")!);
  });

  const manageBtn = await screen.findByRole("button", { name: /^Manage$/i });
  await act(async () => {
    fireEvent.click(manageBtn);
  });

  // Manage workflow should open for the group with tabs
  expect(await screen.findByRole("button", { name: "Manage Admins" })).toBeInTheDocument();
});

it("removes Artifactory permission from group via ConfirmDialog", async () => {
  mockApi("super_admin");
  fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
    if (url === API_ENDPOINTS.ADMIN_GET_ARTIFACTORY_PERMISSION_OF_GROUP) {
      return {
        ok: true,
        json: async () => ({
          existingPermission: { name: "partner-example-pyrenees-site1", errors: [] },
          product_table: {},
        }),
      } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_REMOVE_ARTIFACTORY_PERMISSION_TO_GROUP) {
      return {
        ok: true,
        json: async () => ({
          message: "Removed Artifactory Permissions successfully",
        }),
      } as any;
    }
    // Fall back to standard mockApi behavior
    let data: any = {};
    if (url === API_ENDPOINTS.ADMIN_CONTEXT) {
      data = { role: "super_admin", managedGroupIds: [group.id], isSuperAdmin: true };
    } else if (url === API_ENDPOINTS.ADMIN_GROUPS) {
      data = { groups: [group] };
    } else if (url === API_ENDPOINTS.ADMIN_GROUP_ADMIN_ASSIGNMENTS) {
      data = { assignments: { [group.id]: assignments }, groupAllowedDomains: { [group.id]: ["example.com"] } };
    } else if (url === API_ENDPOINTS.ADMIN_GROUP_ALLOWED_DOMAINS) {
      data = { allowedDomains: ["example.com"] };
    } else if (url === API_ENDPOINTS.ADMIN_GROUP_MEMBERS) {
      data = { members: [member] };
    }
    return {
      ok: true,
      json: async () => data,
    } as any;
  });

  render(<AdminPanel />);

  await selectGroup();

  const manageBtn = await screen.findByRole("button", { name: "Manage" });
  await act(async () => {
    fireEvent.click(manageBtn);
  });

  // Details tab should show update button and trash button
  await waitFor(() => {
    expect(screen.getByText("Update Artifactory Permissions To Group")).toBeInTheDocument();
  });

  // Find trash button container
  const trashIcon = document.querySelector(".lucide-trash-2");
  expect(trashIcon).toBeInTheDocument();
  const removeTriggerBtn = trashIcon?.closest("button");
  expect(removeTriggerBtn).toBeInTheDocument();

  await act(async () => {
    fireEvent.click(removeTriggerBtn!);
  });

  // Confirm dialog opens
  const dialog = await screen.findByRole("dialog", { name: /Remove Artifactory Permission/i });
  expect(dialog).toBeInTheDocument();

  const confirmBtn = screen.getByRole("button", { name: "Remove" });
  await act(async () => {
    fireEvent.click(confirmBtn);
  });

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      API_ENDPOINTS.ADMIN_REMOVE_ARTIFACTORY_PERMISSION_TO_GROUP,
      expect.objectContaining({ method: "POST" })
    );
  });

  expect(await screen.findByText("Removed Artifactory Permissions successfully")).toBeInTheDocument();
});

it("renders Access Denied view when context initialization returns 403", async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === API_ENDPOINTS.ADMIN_CONTEXT) {
      return { ok: false, status: 403, json: async () => ({ detail: "Forbidden" }) } as any;
    }
    return { ok: true, json: async () => ({}) } as any;
  });

  render(<AdminPanel />);
  expect(await screen.findByText(/Access Denied/i)).toBeInTheDocument();
});

it("handles context initialization failure when status is 500", async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === API_ENDPOINTS.ADMIN_CONTEXT) {
      return { ok: false, status: 500, json: async () => ({ detail: "Internal Server Error" }) } as any;
    }
    return { ok: true, json: async () => ({}) } as any;
  });

  render(<AdminPanel />);
  expect(await screen.findByText(/Internal Server Error/i)).toBeInTheDocument();
});

it("handles customer creation modal group autocomplete interactions", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await openMembershipManagement();

  const newCustBtn = await screen.findByRole("button", { name: /Create Customer/i });
  await act(async () => {
    fireEvent.click(newCustBtn);
  });

  const modal = await screen.findByRole("dialog", { name: "Create Customer" });
  expect(modal).toBeInTheDocument();

  const groupSearchInput = screen.getByPlaceholderText(/Search by group name/i);
  fireEvent.focus(groupSearchInput);
  fireEvent.change(groupSearchInput, { target: { value: "partner" } });

  // Dropdown should show the group option
  const groupOptions = await screen.findAllByRole("button", { name: group.displayName });
  const groupOption = groupOptions[groupOptions.length - 1];
  expect(groupOption).toBeInTheDocument();

  // Test Enter key on group search input
  fireEvent.change(groupSearchInput, { target: { value: group.displayName } });
  fireEvent.keyDown(groupSearchInput, { key: "Enter" });

  // Test "Do not add to group"
  fireEvent.focus(groupSearchInput);
  const doNotAddBtn = await screen.findByRole("button", { name: /Do not add to group/i });
  fireEvent.click(doNotAddBtn);

  // Close modal via Cancel button
  const cancelBtn = screen.getByRole("button", { name: /Cancel/i });
  fireEvent.click(cancelBtn);
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: "Create Customer" })).not.toBeInTheDocument();
  });
});

it("filters groups by siteId, logoId, and description", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await screen.findByText("Example Company");

  const searchInput = screen.getByPlaceholderText(/Search by logo\/site name/i);
  // Search by logoName
  fireEvent.change(searchInput, { target: { value: "NonExistentCompany" } });
  expect(screen.queryByText("Example Company")).not.toBeInTheDocument();

  // Clear query
  fireEvent.change(searchInput, { target: { value: "" } });
  expect(await screen.findByText("Example Company")).toBeInTheDocument();
});

it("navigates back to group list from workflow view", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await selectGroup();
  const manageBtn = await screen.findByRole("button", { name: "Manage" });
  await act(async () => {
    fireEvent.click(manageBtn);
  });

  expect(screen.getByRole("button", { name: "Details" })).toBeInTheDocument();

  // Find and click the Groups breadcrumb button to go back
  const backBtn = screen.getByRole("button", { name: "Groups" });
  await act(async () => {
    fireEvent.click(backBtn);
  });

  // Verify we are back at the group list
  expect(await screen.findByText("Search")).toBeInTheDocument();
});

it("opens and closes PathModal from existing Artifactory permission link", async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === API_ENDPOINTS.ADMIN_EXISTING_ARTIFACTORY_PERMISSION_GROUP || url === API_ENDPOINTS.ADMIN_GET_ARTIFACTORY_PERMISSION_OF_GROUP) {
      return {
        ok: true,
        json: async () => ({
          existingPermission: { name: "unique-perm-pyrenees", errors: [] },
          product_table: [{ product: "Pyrenees", permission: "Read" }],
        }),
      } as any;
    }
    let data: any = {};
    if (url === API_ENDPOINTS.ADMIN_CONTEXT) {
      data = { role: "super_admin", managedGroupIds: [group.id], isSuperAdmin: true };
    } else if (url === API_ENDPOINTS.ADMIN_GROUPS) {
      data = { groups: [group] };
    } else if (url === API_ENDPOINTS.ADMIN_GROUP_ADMIN_ASSIGNMENTS) {
      data = { assignments: { [group.id]: assignments }, groupAllowedDomains: { [group.id]: ["example.com"] } };
    } else if (url === API_ENDPOINTS.ADMIN_GROUP_ALLOWED_DOMAINS) {
      data = { allowedDomains: ["example.com"] };
    } else if (url === API_ENDPOINTS.ADMIN_GROUP_MEMBERS) {
      data = { members: [member] };
    }
    return { ok: true, json: async () => data } as any;
  });

  render(<AdminPanel />);
  await selectGroup();
  fireEvent.click(await screen.findByRole("button", { name: "Manage" }));
  fireEvent.click(await screen.findByRole("button", { name: "Details" }));

  const permLink = await screen.findByText("unique-perm-pyrenees");
  await act(async () => {
    fireEvent.click(permLink);
  });

  const modal = await screen.findByRole("dialog", { name: /Path Modal/i });
  expect(modal).toBeInTheDocument();

  const closeBtn = screen.getByRole("button", { name: /Close Path Modal/i });
  await act(async () => {
    fireEvent.click(closeBtn);
  });
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: /Path Modal/i })).not.toBeInTheDocument();
  });
});

it("allows searching members in New Members List and filtering", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  await openMembershipManagement();

  const searchInputs = await screen.findAllByPlaceholderText("Type name or email");
  const searchInput = searchInputs[searchInputs.length - 1];
  fireEvent.change(searchInput, { target: { value: "NonExistent" } });

  // Member should be filtered out
  expect(screen.queryByText("Existing User")).not.toBeInTheDocument();

  fireEvent.change(searchInput, { target: { value: "Existing" } });
  expect(await screen.findByText("Existing User")).toBeInTheDocument();
});

it("removes allowed domain and accepts notes in Create Group form", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  const createGroupBtn = await screen.findByRole("button", { name: /Create$/i });
  await act(async () => {
    fireEvent.click(createGroupBtn);
  });

  // Add domain
  const domainInput = screen.getByPlaceholderText(/partner\.com/i);
  fireEvent.change(domainInput, { target: { value: "custom-domain.com" } });
  const addBtn = screen.getByRole("button", { name: /Add Domain/i });
  fireEvent.click(addBtn);

  expect(screen.getByText("@custom-domain.com")).toBeInTheDocument();

  // Remove domain
  const removeBtn = screen.getByRole("button", { name: /Remove custom-domain\.com/i });
  fireEvent.click(removeBtn);
  expect(screen.queryByText("@custom-domain.com")).not.toBeInTheDocument();

  // Notes textarea
  const notesTextarea = screen.getByPlaceholderText(/Operational notes for this group/i);
  fireEvent.change(notesTextarea, { target: { value: "Test operational notes" } });
  expect(notesTextarea).toHaveValue("Test operational notes");
});

it("handles Evaluation Agreement file browsing and clearing", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);

  const agreementTab = await screen.findByRole("button", { name: /Evaluation Agreement/i });
  await act(async () => {
    fireEvent.click(agreementTab);
  });

  // Click Browse Files button
  const browseBtn = screen.getByRole("button", { name: /Browse Files/i });
  fireEvent.click(browseBtn);

  // Upload file
  const file = new File(["dummy docx content"], "agreement.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  const fileInput = document.getElementById("docx-upload-input") as HTMLInputElement;
  expect(fileInput).toBeInTheDocument();

  await act(async () => {
    fireEvent.change(fileInput, { target: { files: [file] } });
  });

  expect(await screen.findByText("agreement.docx")).toBeInTheDocument();

  // Clear file
  const removeFileBtn = document.querySelector(".lucide-x")?.closest("button");
  if (removeFileBtn) {
    fireEvent.click(removeFileBtn);
  }
  await waitFor(() => {
    expect(screen.queryByText("agreement.docx")).not.toBeInTheDocument();
  });
});

it("shows error toast when FNO site account creation fails", async () => {
  mockApi("super_admin");
  fetchMock.mockImplementation(async (url: string) => {
    if (url === API_ENDPOINTS.ADMIN_FNO_SITE_ACCOUNT_CREATE) {
      return {
        ok: false,
        json: async () => ({ error: "Failed to create FNO site account" }),
      } as any;
    }
    // standard mock
    if (url === API_ENDPOINTS.ADMIN_CONTEXT) {
      return { ok: true, json: async () => ({ role: "super_admin", managedGroupIds: [group.id], isSuperAdmin: true }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_GROUPS) {
      return { ok: true, json: async () => ({ groups: [group] }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_FNO_SITE_ACCOUNT_STATUS) {
      return { ok: true, json: async () => ({ logoId: "logo-1", siteId: "site-1", logoAccountExists: true, siteAccountExists: false, canCreateSiteAccount: true }) } as any;
    }
    return { ok: true, json: async () => ({}) } as any;
  });

  render(<AdminPanel />);
  await selectGroup();
  fireEvent.click(await screen.findByRole("button", { name: "Manage" }));
  fireEvent.click(await screen.findByRole("button", { name: "Details" }));

  const createFnoBtn = await screen.findByRole("button", { name: /Create Account in FNO/i });
  await act(async () => {
    fireEvent.click(createFnoBtn);
  });

  expect(await screen.findByText(/Failed to create FNO site account/i)).toBeInTheDocument();
});

it("renders read_only_admin role description", async () => {
  mockApi("read_only_admin");
  render(<AdminPanel />);
  expect(await screen.findByText(/Read-only Admin: browse groups and view members only/i)).toBeInTheDocument();
});

it("handles Refresh group data, remove user errors/cancel, member checkbox toggle, and Create Customer group dropdown", async () => {
  mockApi("super_admin");
  render(<AdminPanel />);
  await openMembershipManagement();

  // Refresh group data
  const refreshBtns = await screen.findAllByRole("button", { name: /Refresh/i });
  fireEvent.click(refreshBtns[refreshBtns.length - 1]);
  expect(await screen.findByText(/Data refreshed/i)).toBeInTheDocument();

  // Toggle member checkbox on then off (if members present)
  const checkboxes = screen.queryAllByRole("checkbox");
  if (checkboxes[0]) {
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[0]);
  }

  // Close success alert
  const closeAlertBtns = document.querySelectorAll('[role="alert"] button');
  closeAlertBtns.forEach((b) => fireEvent.click(b));

  // Cancel remove user via confirm = false
  (window.confirm as jest.Mock).mockReturnValueOnce(false);
  const removeBtn = await screen.findByTitle("Remove user");
  fireEvent.click(removeBtn);

  // Remove user API error
  (window.confirm as jest.Mock).mockReturnValueOnce(true);
  fetchMock.mockImplementationOnce(async () => ({
    ok: false,
    json: async () => ({ detail: "Cannot remove owner" }),
  }) as any);
  fireEvent.click(removeBtn);
  expect(await screen.findByText(/Cannot remove owner/i)).toBeInTheDocument();

  // Create Customer modal group option click & close
  const createCustBtn = screen.getAllByRole("button", { name: /Create Customer/i })[0];
  fireEvent.click(createCustBtn);
  const groupSearch = await screen.findByPlaceholderText("Search by group name");
  fireEvent.focus(groupSearch);
  const optBtns = screen.queryAllByRole("button", { name: group.displayName });
  if (optBtns.length > 0) fireEvent.click(optBtns[optBtns.length - 1]);
  fireEvent.focus(groupSearch);
  fireEvent.change(groupSearch, { target: { value: "" } });
  fireEvent.blur(groupSearch);
  fireEvent.click(screen.getByRole("button", { name: "Close modal" }));
});

it("handles non-ok responses in fetchGroups, fetchGroupMembers, fetchUsers, and fetchActivityLogs", async () => {
  mockApi("super_admin");
  fetchMock.mockImplementation(async (url: string) => {
    if (url === API_ENDPOINTS.ADMIN_CONTEXT) {
      return { ok: true, json: async () => ({ role: "super_admin", managedGroupIds: [group.id], isSuperAdmin: true }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_GROUPS) {
      return { ok: false, status: 500, json: async () => ({ detail: "Groups fail" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_ACTIVITY_LOGS) {
      return { ok: false, status: 500, json: async () => ({ detail: "Logs fail" }) } as any;
    }
    return { ok: false, status: 500, json: async () => ({ detail: "Generic fail" }) } as any;
  });

  render(<AdminPanel />);
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(API_ENDPOINTS.ADMIN_GROUPS, expect.anything());
  }, { timeout: 3000 });
});

it("handles read_only_admin view workflow, group members error, and create customer local error", async () => {
  mockApi("read_only_admin");
  const { unmount: unmountRo } = render(<AdminPanel />);

  await selectGroup();
  const viewBtns = screen.queryAllByRole("button", { name: /View|Details|Manage/i });
  if (viewBtns.length > 0) fireEvent.click(viewBtns[0]);
  unmountRo();

  // Switch to super_admin for Create Customer failure & Group Members failure
  mockApi("super_admin");
  const origImpl = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_CREATE_CUSTOMER_LOCAL) {
      return { ok: false, status: 400, json: async () => ({ detail: "Customer creation failed" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_GROUP_MEMBERS) {
      return { ok: false, status: 500, json: async () => ({ detail: "Members failed" }) } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  const { unmount } = render(<AdminPanel />);
  await openMembershipManagement();

  const createCustBtn = screen.getAllByRole("button", { name: /Create Customer/i })[0];
  fireEvent.click(createCustBtn);
  const custModal = await screen.findByRole("dialog", { name: "Create Customer" });
  const inputs = custModal.querySelectorAll("input[type='text'], input[type='email'], input:not([type])");
  if (inputs.length >= 3) {
    fireEvent.change(inputs[0], { target: { value: "Jane" } });
    fireEvent.change(inputs[1], { target: { value: "Doe" } });
    fireEvent.change(inputs[2], { target: { value: "jane@example.com" } });
  }
  const submitCustBtn = custModal.querySelector("button[type='submit']") || screen.getAllByRole("button", { name: /Create Customer/i }).pop()!;
  fireEvent.click(submitCustBtn);
  expect(await screen.findByText(/Customer creation failed/i)).toBeInTheDocument();
  unmount();
});

it("handles Evaluation Agreement fetch and upload error responses", async () => {
  mockApi("super_admin");
  const origImpl = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === "/api/jira/evaluation-agreement") {
      return { ok: false, status: 500, json: async () => ({ detail: "Agreement fetch error" }) } as any;
    }
    if (url === "/api/admin/evaluation-agreement/upload") {
      return { ok: false, status: 400, json: async () => ({ detail: "Upload rejected" }) } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  render(<AdminPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Evaluation Agreement" }));
  expect(await screen.findByText(/Failed to fetch evaluation agreement/i)).toBeInTheDocument();

  const fileInput = document.getElementById("docx-upload-input") as HTMLInputElement;
  const file = new File(["dummy"], "agreement.docx", {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  fireEvent.change(fileInput, { target: { files: [file] } });

  const uploadBtn = screen.getByRole("button", { name: /Upload & Publish/i });
  await act(async () => {
    fireEvent.click(uploadBtn);
  });
  expect(await screen.findByText(/Upload rejected/i)).toBeInTheDocument();
});

it("sorts admin members first, filters members on group list, and enters read-only View workflow", async () => {
  assignments = [{ email: "admin@example.com", displayName: "Zed Admin" }];
  mockApi("read_only_admin");
  const origImpl = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_GROUP_MEMBERS) {
      return {
        ok: true,
        json: async () => ({
          members: [
            { id: "m-1", displayName: "Alice Regular", mail: "alice@example.com", userType: "Member" },
            { id: "m-2", displayName: "Zed Admin", mail: "admin@example.com", userType: "Member" },
            { id: "m-3", displayName: "Bob Regular", mail: "bob@example.com", userType: "Member" },
          ],
        }),
      } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  render(<AdminPanel />);
  await selectGroup();

  const memberSearchInput = await screen.findByPlaceholderText("Type name or email");
  fireEvent.change(memberSearchInput, { target: { value: "Zed" } });
  expect(screen.getByText("Zed Admin")).toBeInTheDocument();
  expect(screen.queryByText("Alice Regular")).not.toBeInTheDocument();
  fireEvent.change(memberSearchInput, { target: { value: "" } });

  const viewBtn = await screen.findByText("View");
  fireEvent.click(viewBtn);
  await waitFor(() => {
    expect(screen.getAllByText(/Details/i).length).toBeGreaterThan(0);
  });

  const breadcrumbBtn = screen.getByRole("button", { name: group.displayName });
  fireEvent.click(breadcrumbBtn);
});

it("handles Entra customer search validation, API errors, and unresolved partner groups", async () => {
  mockApi("super_admin");
  const origImpl = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_SEARCH) {
      return { ok: false, status: 500, json: async () => ({ detail: "Entra search failed" }) } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  render(<AdminPanel />);
  await screen.findByRole("button", { name: /Example Company/ }, { timeout: 8000 });
  fireEvent.click(await screen.findByRole("button", { name: "User Search" }));

  const searchInput = await screen.findByPlaceholderText("Search customer email or prefix");
  const searchForm = searchInput.closest("form")!;

  // Short query (<2 chars) returns early
  fireEvent.change(searchInput, { target: { value: "a" } });
  fireEvent.submit(searchForm);

  // Valid query with error response
  fireEvent.change(searchInput, { target: { value: "entra" } });
  fireEvent.submit(searchForm);
  expect(await screen.findByText(/Entra search failed/i)).toBeInTheDocument();

  // Now return search results, but partner groups endpoint fails
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_PARTNER_GROUPS) {
      return { ok: false, status: 500, json: async () => ({ detail: "Partner groups failed" }) } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  fireEvent.submit(searchForm);
  const customerButton = await screen.findByRole("button", { name: /entra@example.com/ });
  await screen.findByRole("button", { name: "Search" });
  await act(async () => {
    fireEvent.click(customerButton);
  });
  await waitFor(() => {
    expect(screen.queryByText(/Partner groups failed|Failed to fetch customer groups/i)).toBeInTheDocument();
  }, { timeout: 10000 });

  // Now return an unknown partner group and test Open / Manage not-found errors
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_PARTNER_GROUPS) {
      return { ok: true, json: async () => ({ partnerGroups: ["missing-partner-group"] }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_GROUPS) {
      return { ok: true, json: async () => ({ groups: [] }) } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  fireEvent.click(screen.getByRole("button", { name: /entra@example.com/ }));
  const openGroupBtn = await screen.findByText("missing-partner-group");
  fireEvent.click(openGroupBtn);
  expect(await screen.findByText(/could not be found in the admin group list/i)).toBeInTheDocument();

  const manageGroupBtn = await screen.findByText("Manage");
  fireEvent.click(manageGroupBtn);
  expect(await screen.findByText(/could not be found in the admin group list/i)).toBeInTheDocument();

  // Switch back to Group Search and click Refresh & Group Management
  fireEvent.click(screen.getByRole("button", { name: "Group Search" }));
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  fireEvent.click(screen.getByRole("button", { name: "Group Management" }));
});

it("handles Load More groups, Create Group validation/error, and Enter key domain add", async () => {
  mockApi("super_admin");
  const origImpl = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_GROUPS) {
      const body = opts?.body ? JSON.parse(opts.body as string) : {};
      if (body.nextCursor) {
        return {
          ok: true,
          json: async () => ({
            groups: [{ id: "group-2", displayName: "partner-second-pyrenees-site2", logoName: "Second", siteName: "Site2" }],
            nextCursor: null,
          }),
        } as any;
      }
      return { ok: true, json: async () => ({ groups: [group], nextCursor: "cursor-1" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_CREATE_GROUP) {
      return { ok: false, status: 400, json: async () => ({ detail: "Group already exists" }) } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  render(<AdminPanel />);
  const loadMoreBtn = await screen.findByRole("button", { name: /Load More/i });
  fireEvent.click(loadMoreBtn);
  await waitFor(() => {
    expect(screen.getAllByText(/Site2/i).length).toBeGreaterThan(0);
  });

  // Open Create Group workflow
  fireEvent.click(screen.getByRole("button", { name: /^Create$/i }));
  const form = document.querySelector("form")!;

  // Submit without selecting groupType
  fireEvent.submit(form);
  expect(await screen.findByText(/Select MIPS or Pyrenees before creating a group/i)).toBeInTheDocument();

  // Add domain via Enter key
  const domainInput = screen.getByPlaceholderText("e.g., partner.com");
  fireEvent.change(domainInput, { target: { value: "partner.com" } });
  fireEvent.keyDown(domainInput, { key: "Enter", code: "Enter" });
  expect(screen.getByText("@partner.com")).toBeInTheDocument();

  // Select Pyrenees and submit to trigger API error
  fireEvent.change(screen.getByLabelText(/Group Type/i), { target: { value: "pyrenees" } });
  fireEvent.submit(form);
  expect(await screen.findByText(/Group already exists/i)).toBeInTheDocument();
});

it("handles Artifactory permission/application errors, ConfirmDialog cancels, and Continue to Add/Remove", async () => {
  mockApi("super_admin");
  const origImpl = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_GET_ARTIFACTORY_PERMISSION_OF_GROUP) {
      return {
        ok: true,
        json: async () => ({
          existingPermission: { name: "perm-1", includesPattern: "repo-a/**, repo-b/**" },
          product_table: [],
        }),
      } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_GROUP_APPLICATION_STATUS) {
      return { ok: false, status: 500, json: async () => ({ detail: "App status error" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_FNO_SITE_ACCOUNT_STATUS) {
      return { ok: false, status: 500, json: async () => ({ detail: "FNO status error" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_ASSIGN_ARTIFACTORY_PERMISSION_TO_GROUP) {
      return { ok: false, status: 500, json: async () => ({ detail: "Assign perm failed" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_REMOVE_ARTIFACTORY_PERMISSION_TO_GROUP) {
      return { ok: false, status: 500, json: async () => ({ detail: "Remove perm failed" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_ASSIGN_GROUP_TO_APPLICATIONS) {
      return { ok: false, status: 500, json: async () => ({ detail: "Assign app failed" }) } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  render(<AdminPanel />);
  await selectGroup();
  fireEvent.click(await screen.findByRole("button", { name: "Manage" }));

  // Cancel Provision Artifactory Permission dialog
  const assignPermBtn = await screen.findByRole("button", { name: /Add Artifactory Permissions To Group|Update Artifactory Permissions To Group/i });
  fireEvent.click(assignPermBtn);
  const cancelBtn1 = await screen.findByRole("button", { name: "Cancel" });
  fireEvent.click(cancelBtn1);

  // Confirm Provision Artifactory Permission -> error
  fireEvent.click(assignPermBtn);
  const applyBtn = await screen.findByRole("button", { name: "Apply" });
  fireEvent.click(applyBtn);
  expect(await screen.findByText(/Assign perm failed/i)).toBeInTheDocument();

  // Cancel & Confirm Remove Artifactory Permission dialog (hidden trash button)
  const removePermBtn = document.querySelector("button.hidden") as HTMLButtonElement | null;
  if (removePermBtn) {
    fireEvent.click(removePermBtn);
    const cancelBtn2 = await screen.findByRole("button", { name: "Cancel" });
    fireEvent.click(cancelBtn2);

    fireEvent.click(removePermBtn);
    const confirmRemoveBtn = await screen.findByRole("button", { name: "Remove" });
    fireEvent.click(confirmRemoveBtn);
    expect(await screen.findByText(/Remove perm failed/i)).toBeInTheDocument();
  }

  // Assign group to Artifactory Cloud -> error
  const assignAppBtn = screen.queryByRole("button", { name: /Assign to Artifactory Cloud/i });
  if (assignAppBtn) {
    fireEvent.click(assignAppBtn);
    expect(await screen.findByText(/Assign app failed/i)).toBeInTheDocument();
  }

  // Continue to Add/Remove Members
  fireEvent.click(screen.getByRole("button", { name: /Continue to Add\/Remove Members/i }));
  expect(await screen.findByText("Select Members to Add")).toBeInTheDocument();
});

it("handles bulk add/remove errors, delete group error, and Create Customer Enter key", async () => {
  mockApi("super_admin");
  const origImpl = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_ADD_USER) {
      return { ok: false, status: 400, json: async () => ({ detail: "Bulk add failed" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_REMOVE_USER) {
      return { ok: false, status: 400, json: async () => ({ detail: "Bulk remove failed" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_DELETE_GROUP) {
      return { ok: false, status: 400, json: async () => ({ detail: "Delete group failed" }) } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  render(<AdminPanel />);
  await openMembershipManagement();

  // Filter users in Select Members to Add
  const searchInputs = screen.getAllByPlaceholderText("Type name or email");
  fireEvent.change(searchInputs[0], { target: { value: "New" } });
  const newUserCheckbox = (await screen.findByText("New User")).closest("label")!.querySelector("input[type='checkbox']")!;
  fireEvent.click(newUserCheckbox);

  // Trigger bulk add failure
  fireEvent.click(screen.getByRole("button", { name: /Add Selected/i }));
  expect(await screen.findByText(/Bulk add failed/i)).toBeInTheDocument();

  // Toggle member checkbox on then off, then on and trigger bulk remove failure
  const existingUserCheckbox = (await screen.findByText("Existing User")).closest("label")!.querySelector("input[type='checkbox']")!;
  fireEvent.click(existingUserCheckbox);
  fireEvent.click(existingUserCheckbox);
  fireEvent.click(existingUserCheckbox);
  (window.confirm as jest.Mock).mockReturnValueOnce(true);
  fireEvent.click(screen.getByRole("button", { name: /Remove Selected/i }));
  expect(await screen.findByText(/Bulk remove failed/i)).toBeInTheDocument();

  // Create Customer Enter key with empty query
  const createCustBtn = screen.getAllByRole("button", { name: /Create Customer/i })[0];
  fireEvent.click(createCustBtn);
  const custGroupInput = await screen.findByPlaceholderText("Search by group name");
  fireEvent.change(custGroupInput, { target: { value: "" } });
  fireEvent.keyDown(custGroupInput, { key: "Enter", code: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "Close modal" }));

  // Delete Group failure (go back to group-list, re-select group where Delete button lives)
  fireEvent.click(screen.getByRole("button", { name: "Groups" }));
  await selectGroup();
  (window.confirm as jest.Mock).mockReturnValueOnce(true);
  const deleteGroupBtn = await screen.findByRole("button", { name: "Delete" });
  fireEvent.click(deleteGroupBtn);
  expect(await screen.findByText(/Delete group failed/i)).toBeInTheDocument();
});

it("handles assignments save error, domain Enter key, activity logs error/search, and audit logs error/email filter", async () => {
  mockApi("super_admin");
  const origImpl = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_SET_GROUP_ADMIN_ASSIGNMENTS) {
      return { ok: false, status: 500, json: async () => ({ detail: "Save assignments failed" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_ACTIVITY_LOGS) {
      return { ok: false, status: 500, json: async () => ({ detail: "Activity logs error" }) } as any;
    }
    if (typeof url === "string" && url.startsWith(API_ENDPOINTS.ADMIN_AGREEMENT_ACCEPTANCES)) {
      return { ok: false, status: 500, json: async () => ({ detail: "Audit logs error" }) } as any;
    }
    return origImpl ? origImpl(url, opts) : ({ ok: true, json: async () => ({}) } as any);
  });

  render(<AdminPanel />);
  await openMembershipManagement();

  // Group Admin Assignments tab
  fireEvent.click(screen.getByRole("button", { name: "Manage Admins" }));
  const domainInput = await screen.findByPlaceholderText("Add domain (e.g., partner.com)");
  fireEvent.change(domainInput, { target: { value: "newdomain.com" } });
  fireEvent.keyDown(domainInput, { key: "Enter", code: "Enter" });
  expect(screen.getByText("@newdomain.com")).toBeInTheDocument();

  const adminSearch = screen.getByPlaceholderText("Type name or email...");
  fireEvent.change(adminSearch, { target: { value: "Existing" } });

  fireEvent.click(screen.getByRole("button", { name: /Save Assignments/i }));
  expect(await screen.findByText(/Save assignments failed/i)).toBeInTheDocument();

  // Activity Logs tab
  fireEvent.click(screen.getByRole("button", { name: /Activity Logs/i }));
  expect(await screen.findByText(/Activity logs error/i)).toBeInTheDocument();
  const logSearchInput = screen.getByPlaceholderText("Actor/target name, email, group");
  fireEvent.change(logSearchInput, { target: { value: "test" } });

  // Top-level Audit Logs tab
  fireEvent.click(screen.getByRole("button", { name: "Audit Logs" }));
  expect(await screen.findByText(/Audit logs error/i)).toBeInTheDocument();
  const emailFilter = screen.getByPlaceholderText("customer@example.com");
  fireEvent.change(emailFilter, { target: { value: "user@example.com" } });
});

it("covers remaining lines: Alert close, domain retry & error, fetchUsers notice & non-ok, artifactory permission non-ok, mips assign button, activity logs without group, and refresh error", async () => {
  mockApi("group_admin");
  const baseImpl = fetchMock.getMockImplementation()!;

  let domainAttempt = 0;
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_GROUP_ALLOWED_DOMAINS) {
      domainAttempt++;
      if (domainAttempt === 1) {
        return { ok: false, status: 500, json: async () => ({ detail: "Domains 500" }) } as any;
      }
      return { ok: true, json: async () => ({ allowedDomains: [] }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_GET_ARTIFACTORY_PERMISSION) {
      return { ok: false, status: 404, json: async () => ({}) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_USERS_SEARCH) {
      return { ok: true, json: async () => ({ users: [member, newUser], message: "Domain policy active" }) } as any;
    }
    return baseImpl(url, opts);
  });

  const { unmount } = render(<AdminPanel />);

  // 1. Group selection with mips check and open membership management
  await openMembershipManagement();
  expect(await screen.findByText(/Domain policy active/i)).toBeInTheDocument();

  // Test alreadyInSelectedGroup (line 339) by searching user in landing view
  const userSearchInputs = screen.getAllByPlaceholderText(/Type name or email/i);
  if (userSearchInputs.length > 0) {
    fireEvent.change(userSearchInputs[0], { target: { value: "Existing" } });
  }

  // Dismiss Domain Policy alert or test Alert onClose (line 2058 / 2050)
  const closeAlertButtons = screen.queryAllByRole("button", { name: "Close" });
  if (closeAlertButtons.length > 0) {
    fireEvent.click(closeAlertButtons[0]);
  }

  // Test Refresh success and Alert onClose (lines 1944, 2058)
  const refreshBtns = screen.queryAllByRole("button", { name: /Refresh/i });
  if (refreshBtns.length > 0) {
    fireEvent.click(refreshBtns[refreshBtns.length - 1]);
    expect(await screen.findByText(/Data refreshed/i)).toBeInTheDocument();
    // Dismiss success alert
    const successCloseBtn = screen.getByRole("button", { name: "Close" });
    fireEvent.click(successCloseBtn);
  }

  unmount();

  // Test non-super admin activity logs without group (lines 1027-1030)
  mockApi("group_admin", []);
  const { unmount: unmount2 } = render(<AdminPanel />);
  const actLogsBtn = screen.queryByRole("button", { name: /Activity Logs/i });
  if (actLogsBtn) {
    fireEvent.click(actLogsBtn);
    expect(await screen.findByText(/Select a group to view activity logs/i)).toBeInTheDocument();
  }
  unmount2();

  // Test fetchUsers failure (lines 767-768) and Assign Artifactory Cloud failure (lines 1550-1551, 1561)
  mockApi("super_admin");
  const superBaseImpl = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_USERS_SEARCH) {
      return { ok: false, status: 500, json: async () => ({ detail: "Users search 500" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_ASSIGN_GROUP_TO_APPLICATIONS) {
      return { ok: false, status: 500, json: async () => ({ detail: "Artifactory assign failed" }) } as any;
    }
    return superBaseImpl(url, opts);
  });
  const { unmount: unmount3 } = render(<AdminPanel />);
  await selectGroup();
  expect(await screen.findByText(/Users search 500/i)).toBeInTheDocument();

  const assignCloudBtn = screen.queryByRole("button", { name: /Add Group To Artifactory/i });
  if (assignCloudBtn) {
    fireEvent.click(assignCloudBtn);
    expect(await screen.findByText(/Artifactory assign failed/i)).toBeInTheDocument();
    const closeAlertBtn = screen.queryByRole("button", { name: "Close" });
    if (closeAlertBtn) fireEvent.click(closeAlertBtn);
  }
  unmount3();
});

it("handles -mips- group selection and hides assign button", async () => {
  mockApi("super_admin");
  const mipsGroup = { id: "group-mips", displayName: "partner-mips-site2", allowedDomains: ["mips.com"] };
  fetchMock.mockImplementation(async (url: string) => {
    if (url === API_ENDPOINTS.ADMIN_GROUPS) return { ok: true, json: async () => ({ groups: [mipsGroup] }) } as any;
    if (url === API_ENDPOINTS.ADMIN_CONTEXT) return { ok: true, json: async () => ({ role: "super_admin", managedGroupIds: [mipsGroup.id], isSuperAdmin: true }) } as any;
    if (url === API_ENDPOINTS.ADMIN_GROUP_MEMBERS) return { ok: true, json: async () => ({ members: [] }) } as any;
    if (url === API_ENDPOINTS.ADMIN_USERS_SEARCH) return { ok: true, json: async () => ({ users: [] }) } as any;
    return { ok: true, json: async () => ({}) } as any;
  });

  render(<AdminPanel />);
  const mipsBtn = await screen.findByText(/partner-mips-site2/);
  fireEvent.click(mipsBtn);
  expect(screen.queryByRole("button", { name: "Assign Artifactory Permission" })).not.toBeInTheDocument();
});

it("covers assignments domain retry & error, fetchGroupAllowedDomains 500, and resolveGroupByDisplayName branches", async () => {
  mockApi("super_admin");
  const baseImpl = fetchMock.getMockImplementation()!;

  // 1. fetchAssignments domain retry & throw (lines 950, 954)
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_GROUP_ADMIN_ASSIGNMENTS) {
      return {
        ok: true,
        json: async () => ({
          assignments: { [group.id]: [{ email: "admin@example.com" }] },
          groupAllowedDomains: {}, // empty groupAllowedDomains triggers lines 950 & 954
        }),
      } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_GROUP_ALLOWED_DOMAINS) {
      return { ok: false, status: 500, json: async () => ({ detail: "Domains 500 error" }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_GET_ARTIFACTORY_PERMISSION) {
      return { ok: false, status: 404, json: async () => ({}) } as any;
    }
    return baseImpl(url, opts);
  });

  const { unmount } = render(<AdminPanel />);
  expect(await screen.findByText(/Group domains are not loaded yet|Failed to load group-admin assignments/i, {}, { timeout: 6000 })).toBeInTheDocument();
  unmount();

  // 2. resolveGroupByDisplayName !ok, substring match, and network throw (lines 1269, 1275, 1284)
  mockApi("super_admin");
  const baseImpl2 = fetchMock.getMockImplementation()!;
  let entraStep = 0;
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (url === API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_SEARCH) {
      return { ok: true, json: async () => ({ users: [{ id: "c1", displayName: "Customer One", email: "c1@test.com" }] }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_PARTNER_GROUPS) {
      return { ok: true, json: async () => ({ partnerGroups: ["test-partner-sub"] }) } as any;
    }
    if (url === API_ENDPOINTS.ADMIN_GROUPS && opts?.body && typeof opts.body === "string" && opts.body.includes("test-partner-sub")) {
      entraStep++;
      if (entraStep === 1) {
        return { ok: false, status: 500, json: async () => ({}) } as any;
      }
      if (entraStep === 2) {
        throw new Error("Network fail");
      }
      return {
        ok: true,
        json: async () => ({
          groups: [{ id: "group-sub", displayName: "partner-test-partner-sub-site9" }],
        }),
      } as any;
    }
    return baseImpl2(url, opts);
  });

  const { unmount: unmountEntra } = render(<AdminPanel />);
  fireEvent.click(await screen.findByRole("button", { name: /User Search/i }));
  const searchInput = await screen.findByPlaceholderText(/Search customer email or prefix/i);
  fireEvent.change(searchInput, { target: { value: "Customer" } });
  fireEvent.submit(searchInput.closest("form")!);

  const custBtn = await screen.findByText("Customer One");
  fireEvent.click(custBtn);

  const openBtn = await screen.findByText("test-partner-sub");
  const buttonEl = openBtn.closest("button") || openBtn;

  // Wait for initial debounce to finish so clearGroupErrorBanner doesn't wipe the error
  await act(async () => {
    await new Promise((r) => setTimeout(r, 350));
  });

  // Attempt 1: Line 1269 (!response.ok)
  fireEvent.click(buttonEl);
  expect(await screen.findByText(/could not be found in the admin group list/i)).toBeInTheDocument();

  // Attempt 2: Line 1284 (throw)
  await waitFor(() => expect(buttonEl).not.toBeDisabled());
  fireEvent.click(buttonEl);
  expect(await screen.findByText(/could not be found in the admin group list/i)).toBeInTheDocument();

  // Attempt 3: Line 1275 (substring match)
  await waitFor(() => expect(buttonEl).not.toBeDisabled());
  fireEvent.click(buttonEl);
  expect(await screen.findByText(/partner-test-partner-sub-site9/i)).toBeInTheDocument();

  unmountEntra();
});

test("switches to Impersonation Audit tab when clicked", async () => {
  render(<AdminPanel />);
  await selectGroup();
  fireEvent.click(await screen.findByRole("button", { name: "Manage" }));

  const auditTabBtn = await screen.findByRole("button", { name: "Impersonation Audit" });
  await act(async () => {
    fireEvent.click(auditTabBtn);
  });

  expect(screen.getByTestId("impersonation-audit-tab")).toBeInTheDocument();
});

it("switches between Eval Agreement and Training NDA audit logs in Audit Logs tab", async () => {
  mockApi("super_admin");
  const origImpl = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (url: string, opts?: any) => {
    if (typeof url === "string" && url.startsWith(API_ENDPOINTS.ADMIN_AGREEMENT_ACCEPTANCES)) {
      if (url.includes("agreementType=training")) {
        return {
          ok: true,
          json: async () => ({
            acceptances: [
              {
                acceptanceId: "tr-acc-1",
                ticketId: "UN-7097",
                userEmail: "trainee@example.com",
                agreementVersion: "November 3, 2026",
                createdAt: "2026-12-11T08:15:01Z",
              },
            ],
            total: 1,
            nextCursor: null,
          }),
        } as any;
      }
      return {
        ok: true,
        json: async () => ({
          acceptances: [
            {
              acceptanceId: "ev-acc-1",
              ticketId: "UN-1001",
              userEmail: "eval@example.com",
              agreementVersion: "1.0",
              createdAt: "2026-11-01T00:00:00Z",
            },
          ],
          total: 1,
          nextCursor: null,
        }),
      } as any;
    }
    return origImpl(url, opts);
  });

  render(<AdminPanel />);
  const auditLogsBtn = await screen.findByRole("button", { name: "Audit Logs" });
  await act(async () => {
    fireEvent.click(auditLogsBtn);
  });

  expect(await screen.findByText("UN-1001")).toBeInTheDocument();
  expect(screen.getByText("eval@example.com")).toBeInTheDocument();

  const ticketFilterInput = screen.getByPlaceholderText("e.g. UN-1234") as HTMLInputElement;
  fireEvent.change(ticketFilterInput, { target: { value: "UN-1001" } });
  expect(ticketFilterInput.value).toBe("UN-1001");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Training NDA" }));
  });

  expect(ticketFilterInput.value).toBe("");
  expect(await screen.findByText("UN-7097")).toBeInTheDocument();
  expect(screen.getByText("trainee@example.com")).toBeInTheDocument();
  const trainingCall = fetchMock.mock.calls.find(
    (call) => typeof call[0] === "string" && call[0].includes("agreementType=training")
  );
  expect(trainingCall).toBeDefined();
  expect(String(trainingCall?.[0])).not.toContain("ticketId=UN-1001");
});
