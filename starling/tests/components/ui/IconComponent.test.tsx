import React from "react";
import { render } from "@testing-library/react";
import { IconComponent } from "@/components/ui/IconComponent/IconComponent";

describe("IconComponent", () => {
  it("renders the resolved icon when matching (exact or case-insensitive)", () => {
    const { container: c1 } = render(<IconComponent name="cpu" className="cpu-icon" />);
    expect(c1.querySelector("svg")).toBeInTheDocument();
    expect(c1.querySelector("svg")).toHaveClass("cpu-icon");

    const { container: c2 } = render(<IconComponent name="SmartPhone" />);
    expect(c2.querySelector("svg")).toBeInTheDocument();
  });

  it("renders HelpCircle fallback when name is not found", () => {
    const { container } = render(<IconComponent name="non_existent_icon_name" className="fallback-icon" />);
    expect(container.querySelector("svg")).toBeInTheDocument();
    expect(container.querySelector("svg")).toHaveClass("fallback-icon");
  });
});
