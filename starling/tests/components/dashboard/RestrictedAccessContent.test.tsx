import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { RestrictedAccessContent } from "@/components/dashboard/RestrictedAccessContent";
import { useUserSession } from "@/hooks/useUserSession";
import { http } from "@/lib/http";

jest.mock("@/hooks/useUserSession");
jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
  },
}));

jest.mock("@/components/dashboard/access-request/AccessRequestPage", () => ({
  AccessRequestPage: () => <div data-testid="access-request-page">Access Request Page</div>,
}));

describe("RestrictedAccessContent Component", () => {
  const mockUser = {
    name: "John Doe",
    email: "john.doe@mips.com",
  };

  const mockPrivateUser = {
    name: "John Doe",
    email: "john.doe@gmail.com",
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("renders AccessRequestPage for official work email (isPrivateEmail: false)", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: mockUser,
      loading: false,
    });

    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ isPrivateEmail: false }),
    });

    render(<RestrictedAccessContent />);

    await waitFor(() => {
      expect(screen.getByTestId("access-request-page")).toBeInTheDocument();
    });
  });

  test("renders private email informational message for private email (isPrivateEmail: true)", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: mockPrivateUser,
      loading: false,
    });

    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ isPrivateEmail: true }),
    });

    render(<RestrictedAccessContent />);

    await waitFor(() => {
      expect(
        screen.getByText(/Atlas Portal does not support private email addresses/i)
      ).toBeInTheDocument();
    });

    expect(screen.queryByTestId("access-request-page")).not.toBeInTheDocument();
  });

  test("falls back to AccessRequestPage when endpoint fetch fails", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: mockPrivateUser,
      loading: false,
    });

    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 500,
    });

    const { unmount } = render(<RestrictedAccessContent />);
    await waitFor(() => {
      expect(screen.getByTestId("access-request-page")).toBeInTheDocument();
    });
    unmount();

    (http.get as jest.Mock).mockRejectedValueOnce(new Error("Network error"));

    const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    render(<RestrictedAccessContent />);

    await waitFor(() => {
      expect(screen.getByTestId("access-request-page")).toBeInTheDocument();
    });

    consoleSpy.mockRestore();
  });
});
