import React from "react";
import { render, screen } from "@testing-library/react";
import {
  ConfiguratorConfigsSkeleton,
  ConfiguratorCompareConfigsSkeleton,
  ConfiguratorPanelSkeleton,
  ConfiguratorProjectsSkeleton,
  ConfiguratorSkeletonBar,
} from "@/components/configurator/ConfiguratorSkeleton";

describe("Configurator skeletons", () => {
  it("renders configuration filters with and without the project filter", () => {
    const { container, rerender } = render(<ConfiguratorConfigsSkeleton />);

    expect(container.querySelectorAll(".h-10.w-full")).toHaveLength(6);

    rerender(<ConfiguratorConfigsSkeleton hideProjectFilter />);
    expect(container.querySelectorAll(".h-10.w-full")).toHaveLength(4);
  });

  it("uses the default project count and supports a custom count", () => {
    const { rerender } = render(<ConfiguratorProjectsSkeleton />);
    expect(screen.getByRole("status", { name: "Loading projects" }).children).toHaveLength(8);

    rerender(<ConfiguratorProjectsSkeleton count={2} />);
    expect(screen.getByRole("status", { name: "Loading projects" }).children).toHaveLength(2);
  });

  it("uses the default dialog rows and supports a custom count", () => {
    const { rerender } = render(<ConfiguratorCompareConfigsSkeleton />);
    expect(screen.getByRole("status", { name: "Loading configurations" }).children).toHaveLength(8);

    rerender(<ConfiguratorCompareConfigsSkeleton count={2} />);
    expect(screen.getByRole("status", { name: "Loading configurations" }).children).toHaveLength(2);
  });

  it("renders panel labels, default styles, and custom bar classes", () => {
    const { rerender, container } = render(<ConfiguratorPanelSkeleton />);
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();

    rerender(<ConfiguratorPanelSkeleton label="Loading metrics" className="custom-panel" />);
    expect(screen.getByRole("status", { name: "Loading metrics" })).toHaveClass("custom-panel");
    expect(container.querySelector(".custom-panel")).toBeInTheDocument();
  });

  it("applies optional class names to skeleton bars", () => {
    const { container } = render(<ConfiguratorSkeletonBar className="custom-bar" />);
    expect(container.firstChild).toHaveClass("custom-bar");
  });
});
