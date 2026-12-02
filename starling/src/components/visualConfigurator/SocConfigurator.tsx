"use client";

import * as React from "react";
import type { HoverState, IpPayload, IpSelection } from "../../types/configurator/visualConfigurator/uiState";
import { adaptSocToUi, UiSubsystem } from "./adapter";
import { ravenDriveV1Template } from "@/data/visualConfigurator/template";
import SocCanvas, { SocCanvasHandle } from "./SocCanvas";
import SocLeftPanel from "./SocLeftPanel";
import IpDetailsPanel from "./IpDetailPanel";

export default function VisualConfiguratorPage() {
  const [uiSubsystems, setUiSubsystems] = React.useState<UiSubsystem[]>(
    () => adaptSocToUi(ravenDriveV1Template)
  );
  const canvasRef = React.useRef<SocCanvasHandle | null>(null);
  const [hovered, setHovered] = React.useState<HoverState>(null);
  const [selected, setSelected] = React.useState<IpSelection>(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);

  function handleSelectIp(payload: IpPayload) {
    setSelected(payload);
    setSheetOpen(true);
  }

  function handleSelectSubsystem(subsystemId: string) {
    canvasRef.current?.scrollToSubsystem(subsystemId);
  }

  function handleToggleIpDisabled(payload: IpPayload) {
    setUiSubsystems((prev) =>
      prev.map((s) =>
        s.id !== payload.subsystemId
          ? s
          : {
              ...s,
              ips: s.ips.map((ip) =>
                ip.id === payload.ipId ? { ...ip, disabled: !ip.disabled } : ip
              ),
            }
      )
    );
  }

  return (
    <div className="flex h-screen min-h-0">
      <SocLeftPanel
        formName="RavenDrive Configurator"
        subsystems={uiSubsystems}
        hovered={hovered}
        selected={selected}
        onHoverChange={setHovered}
        onSelectIp={handleSelectIp}
        onSelectSubsystem={handleSelectSubsystem}
        onToggleIpDisabled={handleToggleIpDisabled}
        onExport={() => {}}
      />

      <SocCanvas
        ref={canvasRef}
        subsystems={uiSubsystems}
        hovered={hovered}
        selected={selected}
        onHoverChange={setHovered}
        onSelectIp={handleSelectIp}
        onToggleIpDisabled={handleToggleIpDisabled}
      />

      <IpDetailsPanel
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        subsystems={uiSubsystems}
        selected={selected}
      />
    </div>
  );
}