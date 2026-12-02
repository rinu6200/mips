import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { InternalAccessRequest, PermissionStatusChip } from "@/components/dashboard/access-request/InternalAccessRequest";
import { useMyAccessPermissions, useCreateAccessPermissionRequest } from "@/hooks/useAccessPermissions";
import { useUserSession } from "@/hooks/useUserSession";

jest.mock("@/hooks/useAccessPermissions");
jest.mock("@/hooks/useUserSession");
jest.mock("@/components/ui/Spin/Spin", () => ({ Spin: () => <span>Loading</span> }));
jest.mock("@/components/ui", () => ({
  Card: ({ children }: any) => <div>{children}</div>,
  Text: ({ children }: any) => <span>{children}</span>,
  Title: ({ children }: any) => <h2>{children}</h2>,
  Heading: ({ children }: any) => <h3>{children}</h3>,
  Button: ({ children, disabled, onClick }: any) => <button disabled={disabled} onClick={onClick}>{children}</button>,
}));

const mutate = jest.fn();
let data: any;
beforeEach(() => {
  jest.clearAllMocks();
  (useUserSession as jest.Mock).mockReturnValue({ user: { email: "alice@mips.com", groups: ["already-granted-group"] } });
  (useCreateAccessPermissionRequest as jest.Mock).mockReturnValue({ mutate, isPending: false });
  data = {
    canRequest: true, requestablePermissions: ["download_products"], conflicts: [],
    requests: [{ requestId: "old", createdAt: "2026-10-01T00:00:00Z", permissions: [
      { permissionKey: "view_entitlements", label: "View Entitlements", status: "executed", approvals: [] },
      { permissionKey: "download_products", label: "Download Products", status: "declined", approvals: [{ decision: "declined", reason: "Please explain the need" }] },
    ] }],
  };
  (useMyAccessPermissions as jest.Mock).mockImplementation(() => ({ data, isLoading: false }));
});

test("shows resubmission form with mixed history even when user already has groups", () => {
  render(<InternalAccessRequest />);
  expect(screen.getByText("MIPS Internal")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /View Entitlements/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Download Products/ })).toBeEnabled();
  expect(screen.getByText("Reason: Please explain the need")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Download Products/ }));
  fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
  expect(mutate).toHaveBeenCalledWith(["download_products"], expect.objectContaining({ onSuccess: expect.any(Function) }));
});

test("clears stale selection and disables resubmission after it becomes pending", () => {
  const { rerender } = render(<InternalAccessRequest />);
  fireEvent.click(screen.getByRole("button", { name: /Download Products/ }));
  data = { ...data, requestablePermissions: ["access_atlas_explorer"] };
  rerender(<InternalAccessRequest />);
  expect(screen.getByRole("button", { name: "Submit Request" })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Download Products/ })).toBeDisabled();
});

test("retains all request history when nothing can be requested", () => {
  data = { ...data, canRequest: false, requestablePermissions: [] };
  render(<InternalAccessRequest />);
  expect(screen.queryByRole("button", { name: "Submit Request" })).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Your access requests" })).toBeInTheDocument();
  expect(screen.getByText("Reason: Please explain the need")).toBeInTheDocument();
});

test("allows another set while an earlier request is pending and keeps history below", () => {
  data = { ...data, requestablePermissions: ["download_products", "access_atlas_explorer"] };
  data.requests[0].permissions[0].status = "pending";
  const { rerender } = render(<InternalAccessRequest />);
  expect(screen.getByRole("heading", { name: "Create another request" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Download Products/ }));
  fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
  act(() => mutate.mock.calls[0][1].onSuccess());
  data = {
    ...data, requestablePermissions: ["access_atlas_explorer"],
    requests: [{ requestId: "new", createdAt: "2026-10-15T00:00:00Z", permissions: [
      { permissionKey: "download_products", label: "Download Products", status: "pending", approvals: [] },
    ] }, ...data.requests],
  };
  rerender(<InternalAccessRequest />);
  expect(screen.getByRole("status")).toHaveTextContent("Request submitted");
  expect(screen.getAllByRole("heading", { name: "Your access request" })).toHaveLength(2);
  expect(screen.getByRole("button", { name: /Download Products/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Access Atlas Explorer/ }));
  fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
  expect(mutate).toHaveBeenLastCalledWith(["access_atlas_explorer"], expect.any(Object));
  const formTitle = screen.getByRole("heading", { name: "Create another request" });
  const historyTitle = screen.getByRole("heading", { name: "Your request history" });
  expect(formTitle.compareDocumentPosition(historyTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("offers analytics with cleaned copy and submits its permission key", () => {
  data = { ...data, requestablePermissions: ["view_activity_download_analytics"] };
  render(<InternalAccessRequest />);
  const option = screen.getByRole("button", { name: /Developer Activity & Download Analytics/ });
  expect(option).toBeEnabled();
  expect(screen.getByText("View GitHub and Perforce activity metrics and Atlas Portal customer download statistics.")).toBeInTheDocument();
  fireEvent.click(option);
  fireEvent.click(screen.getByRole("button", { name: "Submit Request" }));
  expect(mutate).toHaveBeenCalledWith(["view_activity_download_analytics"], expect.any(Object));
});

test("shows empty history under the first request form", () => {
  data = { ...data, requests: [] };
  render(<InternalAccessRequest />);
  expect(screen.getByRole("heading", { name: "Create an access request" })).toBeInTheDocument();
  expect(screen.getByText("No requests yet. Submitted requests will appear here.")).toBeInTheDocument();
});

test("handles dev-artifacts select changes and conflicts", () => {
  data = {
    canRequest: true,
    requestablePermissions: [
      "dev_artifacts_arc",
      "dev_artifacts_compiler",
      "download_products",
      "view_entitlements",
    ],
    conflicts: [["dev_artifacts_arc", "download_products"]],
    requests: [
      {
        requestId: "r-all-statuses",
        createdAt: "2026-10-01T00:00:00Z",
        permissions: [
          { permissionKey: "p1", label: "P1", status: "approved", approvals: [] },
          { permissionKey: "p2", label: "P2", status: "execution_failed", approvals: [] },
        ],
      },
    ],
  };

  render(<InternalAccessRequest />);

  // Status chip labels rendered for approved and execution_failed
  expect(screen.getByText("Approved")).toBeInTheDocument();
  expect(screen.getByText("Setup failed")).toBeInTheDocument();

  // Test selecting dev-artifacts project
  const select = screen.getByRole("combobox");
  fireEvent.change(select, { target: { value: "dev_artifacts_arc" } });

  // Conflict should trigger for download_products
  expect(screen.getByText("Can't be combined with Dev-Artifacts: ARC Project. Deselect it to choose this one.")).toBeInTheDocument();

  // Change dev-artifacts project to empty
  fireEvent.change(select, { target: { value: "" } });

  // Select another project
  fireEvent.change(select, { target: { value: "dev_artifacts_compiler" } });

  // Test PermissionStatusChip directly for unknown/fallback status
  render(<PermissionStatusChip item={{ status: "unknown" as any } as any} />);
});

