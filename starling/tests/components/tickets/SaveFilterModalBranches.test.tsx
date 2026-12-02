import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

jest.mock("@/components/ui", () => {
  const React = require("react");

  return {
    Modal: ({ children, isOpen }: any) =>
      isOpen ? React.createElement("div", null, children) : null,
    Input: ({ label, ...props }: any) =>
      React.createElement("label", null, label, React.createElement("input", props)),
    Button: ({ children, onClick }: any) =>
      React.createElement("button", { type: "button", onClick }, children),
    Flex: ({ children }: any) => React.createElement("div", null, children),
  };
});

import { SaveFilterModal } from "@/components/tickets/SaveFilterModal";

describe("SaveFilterModal empty-name guard", () => {
  it("ignores an empty name even if the save action is triggered", () => {
    const onSave = jest.fn();

    render(
      <SaveFilterModal
        isOpen
        onClose={jest.fn()}
        onSave={onSave}
        hasActiveFilters
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).not.toHaveBeenCalled();
  });
});
