"use client";

import * as React from "react";
import {
  type HoverState,
  type IpPayload,
  type IpSelection,
  isIpHovered,
  isIpSelected,
  isSubsystemHovered,
} from "../../types/configurator/visualConfigurator/uiState";
import type { UiSubsystem } from "./adapter";
import { getSubsystemColorPair } from "./subsystemColors";

export type SocCanvasHandle = {
  scrollToSubsystem: (subsystemId: string) => void;
};

type Props = {
  subsystems: UiSubsystem[];
  hovered?: HoverState;
  selected?: IpSelection;
  onHoverChange?: (next: HoverState) => void;
  onSelectIp?: (payload: IpPayload) => void;
  onToggleIpDisabled?: (payload: IpPayload) => void;
};

const SocCanvas = React.forwardRef<SocCanvasHandle, Props>(function SubsystemCanvas(
  { subsystems, hovered, selected, onHoverChange, onSelectIp, onToggleIpDisabled },
  ref
) {
  const sectionRefs = React.useRef<Record<string, HTMLElement | null>>({});

  React.useImperativeHandle(ref, () => ({
    scrollToSubsystem(subsystemId: string) {
      const el = sectionRefs.current[subsystemId];
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    },
  }));

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-neutral-200 p-6">
      <div className="mx-auto max-w-6xl">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {subsystems.map((s, subsystemIndex) => {
            const subsystemHovered = isSubsystemHovered(hovered ?? null, s.id);
            const subsystemSelected = selected?.subsystemId === s.id;
            const { border } = getSubsystemColorPair(subsystemIndex);

            return (
              <section
                key={s.id}
                ref={(node) => {
                  sectionRefs.current[s.id] = node;
                }}
                onMouseEnter={() => onHoverChange?.({ subsystemId: s.id })}
                onMouseLeave={() => onHoverChange?.(null)}
                className={[
                  "rounded-xl border-l-4 border border-border bg-slate-50 p-4 shadow-sm transition-all",
                  subsystemHovered ? "ring-2 ring-neutral-300" : "",
                  subsystemSelected ? "ring-2 ring-blue-400" : "",
                ].join(" ")}
                style={{ borderLeftColor: border }}
              >
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-neutral-900">{s.name}</h2>
                </div>

                {/* IP tiles */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {s.ips.map((ip) => {
                    const ipHovered = isIpHovered(hovered ?? null, s.id, ip.id);
                    const ipSelected = isIpSelected(selected ?? null, s.id, ip.id);

                    return (
                      <button
                        key={ip.id}
                        type="button"
                        onMouseEnter={() => onHoverChange?.({ subsystemId: s.id, ipId: ip.id })}
                        onMouseLeave={() => onHoverChange?.({ subsystemId: s.id })}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          onSelectIp?.({ subsystemId: s.id, ipId: ip.id });
                        }}
                        onClick={(e) => {
                          e.preventDefault();
                          onToggleIpDisabled?.({ subsystemId: s.id, ipId: ip.id });
                        }}
                        className={[
                          "relative rounded-lg border px-3 py-4 text-center text-xs transition-colors",
                          ip.disabled
                            ? "text-neutral-500 border-border bg-neutral-200 bg-[repeating-linear-gradient(45deg,_rgba(0,0,0,0.08)_0,_rgba(0,0,0,0.08)_8px,_transparent_8px,_transparent_16px)]"
                            : [
                              "border-border bg-card text-neutral-900 hover:bg-slate-50",
                              "ring-1 ring-sky-300 hover:ring-blue-500",
                              ipHovered ? "ring-2 ring-blue-500 bg-blue-50 shadow-md" : "",
                            ].join(" "),
                        ].join(" ")}
                      >
                        {ip.name}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
});

export default SocCanvas;