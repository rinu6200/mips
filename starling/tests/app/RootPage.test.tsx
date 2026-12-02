import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import Page from "@/app/page";
import UnauthorizedPage from "@/app/unauthorized/page";
import { redirect } from "next/navigation";
import { checkServerSession } from "@/lib/auth-server";

jest.mock("next/navigation", () => ({
  redirect: jest.fn(),
  useSearchParams: () => ({
    get: (param: string) => (param === "reason" ? "submit_request" : null),
  }),
}));

jest.mock("@/lib/auth-server", () => ({
  checkServerSession: jest.fn(),
}));

describe("App Root Page and Unauthorized Page", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Root Page", () => {
    it("redirects to /dashboard when user session exists", async () => {
      (checkServerSession as jest.Mock).mockResolvedValueOnce({ user: "alice" });

      await Page();
      expect(redirect).toHaveBeenCalledWith("/dashboard");
    });

    it("redirects to /login when user session does not exist", async () => {
      (checkServerSession as jest.Mock).mockResolvedValueOnce(null);

      await Page();
      expect(redirect).toHaveBeenCalledWith("/login");
    });
  });

  describe("Unauthorized Page", () => {
    it("renders access denied view with submit request reason and back button click", () => {
      const backSpy = jest.spyOn(window.history, "back").mockImplementation(() => {});
      render(<UnauthorizedPage />);

      expect(screen.getByText("Access Denied")).toBeInTheDocument();
      const backBtn = screen.getByRole("button", { name: "Go Back" });
      expect(backBtn).toBeInTheDocument();

      fireEvent.click(backBtn);
      expect(backSpy).toHaveBeenCalled();
      backSpy.mockRestore();
    });
  });
});

