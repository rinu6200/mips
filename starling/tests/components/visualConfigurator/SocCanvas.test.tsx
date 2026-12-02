import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import SocCanvas, { SocCanvasHandle } from "@/components/visualConfigurator/SocCanvas";

describe("SocCanvas", () => {
  const subsystems: any[] = [
    {
      id: "sub-1",
      name: "Compute",
      ips: [
        { id: "ip-1", name: "CPU Core", disabled: false },
        { id: "ip-2", name: "NPU", disabled: true },
      ],
    },
  ];

  it("renders subsystems and IPs, handles hover, click, contextMenu, and scrollToSubsystem", () => {
    const ref = React.createRef<SocCanvasHandle>();
    const onHoverChange = jest.fn();
    const onSelectIp = jest.fn();
    const onToggleIpDisabled = jest.fn();
    Element.prototype.scrollIntoView = jest.fn();

    render(
      <SocCanvas
        ref={ref}
        subsystems={subsystems}
        hovered={{ subsystemId: "sub-1", ipId: "ip-1" }}
        selected={{ subsystemId: "sub-1", ipId: "ip-1" }}
        onHoverChange={onHoverChange}
        onSelectIp={onSelectIp}
        onToggleIpDisabled={onToggleIpDisabled}
      />
    );

    const section = screen.getByText("Compute").closest("section")!;
    fireEvent.mouseEnter(section);
    expect(onHoverChange).toHaveBeenCalledWith({ subsystemId: "sub-1" });
    fireEvent.mouseLeave(section);
    expect(onHoverChange).toHaveBeenCalledWith(null);

    const ipBtn = screen.getByText("CPU Core").closest("button")!;
    fireEvent.mouseEnter(ipBtn);
    expect(onHoverChange).toHaveBeenCalledWith({ subsystemId: "sub-1", ipId: "ip-1" });
    fireEvent.mouseLeave(ipBtn);
    fireEvent.contextMenu(ipBtn);
    expect(onSelectIp).toHaveBeenCalledWith({ subsystemId: "sub-1", ipId: "ip-1" });
    fireEvent.click(ipBtn);
    expect(onToggleIpDisabled).toHaveBeenCalledWith({ subsystemId: "sub-1", ipId: "ip-1" });

    ref.current?.scrollToSubsystem("sub-1");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    ref.current?.scrollToSubsystem("missing-sub");
  });
});

