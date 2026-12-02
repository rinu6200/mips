import React from "react";
import { render, screen } from "@testing-library/react";

jest.mock("@headlessui/react", () => {
  const React = require("react");
  const Menu = Object.assign(
    ({ children }: any) => React.createElement("div", null, children),
    {
      Button: ({ children, ...props }: any) => React.createElement("button", props, children),
      Items: ({ children, ...props }: any) =>
        React.createElement("div", { role: "menu", ...props }, children),
      Item: ({ children }: any) =>
        React.createElement("div", null, children({ active: true })),
    }
  );

  return { Menu };
});

import DownloadDropdown from "@/components/formConfigurator/DownloadDropdown";

describe("DownloadDropdown active menu item styles", () => {
  it("renders active styling for every format", () => {
    render(
      <DownloadDropdown
        formData={{}}
        exportContext={{ userDeliveryInfo: {} } as any}
        exporter={{ export: jest.fn() } as any}
      />
    );

    for (const label of ["YAML", "JSON", "CSV", "XML"]) {
      expect(screen.getByRole("button", { name: label })).toHaveClass("bg-neutral-100");
    }
  });
});
