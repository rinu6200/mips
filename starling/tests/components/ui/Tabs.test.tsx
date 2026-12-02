import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Tabs } from "@/components/ui/Tabs/Tabs";

describe("Tabs Component", () => {
  const tabs = [
    { id: "tab1", label: "Tab 1", count: 5, showDot: true },
    { id: "tab2", label: "Tab 2", count: 0 },
    { id: "tab3", label: "Tab 3" },
  ];

  it("renders pills variant and handles tab change", () => {
    const handleTabChange = jest.fn();
    render(<Tabs tabs={tabs} activeTab="tab1" onTabChange={handleTabChange} />);

    expect(screen.getByText("Tab 1")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();

    const tab2 = screen.getByText("Tab 2");
    fireEvent.click(tab2);
    expect(handleTabChange).toHaveBeenCalledWith("tab2");
  });

  it("renders underline variant and handles tab change", () => {
    const handleTabChange = jest.fn();
    render(
      <Tabs
        tabs={tabs}
        activeTab="tab2"
        onTabChange={handleTabChange}
        variant="underline"
        className="custom-tab"
      />
    );

    expect(screen.getByText("(0)")).toBeInTheDocument();
    const tab3 = screen.getByText("Tab 3");
    fireEvent.click(tab3);
    expect(handleTabChange).toHaveBeenCalledWith("tab3");
  });

  it("supports string array for tabs prop", () => {
    const handleTabChange = jest.fn();
    render(
      <Tabs
        tabs={["Overview", "Settings", "Activity"]}
        activeTab="Overview"
        onTabChange={handleTabChange}
      />
    );

    expect(screen.getByText("Overview")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Settings"));
    expect(handleTabChange).toHaveBeenCalledWith("Settings");
  });
});

