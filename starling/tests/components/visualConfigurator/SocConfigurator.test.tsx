import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import VisualConfiguratorPage from "@/components/visualConfigurator/SocConfigurator";

jest.mock("@/components/visualConfigurator/SocLeftPanel", () => ({
  __esModule: true,
  default: ({ onHoverChange, onSelectIp, onSelectSubsystem, onToggleIpDisabled, onExport }: any) => (
    <div data-testid="left-panel">
      <button onClick={() => onHoverChange({ subsystemId: "s1", ipId: "ip1" })}>Hover</button>
      <button onClick={() => onSelectIp({ subsystemId: "s1", ipId: "ip1" })}>Select IP</button>
      <button onClick={() => onSelectSubsystem("s1")}>Select Sub</button>
      <button onClick={() => onToggleIpDisabled({ subsystemId: "rootOfTrust", ipId: "security_cpu_dcls" })}>Toggle IP</button>
      <button onClick={() => onExport()}>Export</button>
    </div>
  ),
}));

jest.mock("@/components/visualConfigurator/SocCanvas", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: React.forwardRef((_: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({
        scrollToSubsystem: jest.fn(),
      }));
      return <div data-testid="soc-canvas" />;
    }),
  };
});

jest.mock("@/components/visualConfigurator/IpDetailPanel", () => ({
  __esModule: true,
  default: ({ open, onClose }: any) =>
    open ? (
      <div data-testid="ip-detail-panel">
        <button onClick={onClose}>Close Detail</button>
      </div>
    ) : null,
}));

describe("SocConfigurator", () => {
  it("handles hover, IP selection, subsystem scroll, IP toggle, export, and detail close", () => {
    render(<VisualConfiguratorPage />);

    fireEvent.click(screen.getByText("Hover"));
    fireEvent.click(screen.getByText("Select Sub"));
    fireEvent.click(screen.getByText("Toggle IP"));
    fireEvent.click(screen.getByText("Export"));
    fireEvent.click(screen.getByText("Select IP"));

    expect(screen.getByTestId("ip-detail-panel")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Close Detail"));
    expect(screen.queryByTestId("ip-detail-panel")).not.toBeInTheDocument();
  });
});

