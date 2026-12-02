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
import Collapsible from "./Collapsible";
import { getSubsystemColorPair } from "./subsystemColors";
import { ArrowLeft } from "lucide-react";

type Props = {
  formName: string;
  subsystems: UiSubsystem[];
  onExport?: () => void;
  hovered?: HoverState;
  selected?: IpSelection;
  onHoverChange?: (next: HoverState) => void;
  onSelectIp?: (payload: IpPayload) => void;
  onSelectSubsystem?: (subsystemId: string) => void;
  onToggleIpDisabled?: (payload: IpPayload) => void;
};

export default function SocLeftPanel({
  formName,
  subsystems,
  onExport,
  hovered = null,
  selected = null,
  onHoverChange,
  onSelectIp,
  onSelectSubsystem,
  onToggleIpDisabled,
}: Props) {
  const [openSubsystems, setOpenSubsystems] = React.useState<Record<string, boolean>>(() => {
    const first = subsystems[0]?.id;
    return first ? { [first]: true } : {};
  });

  function toggleSubsystem(id: string) {
    setOpenSubsystems((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function handleSubsystemClick(id: string) {
    setOpenSubsystems((prev) => ({ ...prev, [id]: true }));
    onSelectSubsystem?.(id);
  }

  return (
    <aside className="z-10 flex h-full w-72 shrink-0 flex-col border-r border-border bg-card shadow-lg">
      <div>
        <a
          href="/dashboard"
          className="
          inline-flex items-center gap-2
          text-neutral-700 
          hover:text-blue-700
          py-2 px-3
          rounded-lg
          transition
        "
        >
          <ArrowLeft className="w-5 h-5" />
          Back to Customer Portal
        </a>
      </div>


      <div className="px-3 py-2">
        <div className="truncate text-lg font-bold text-neutral-900">{formName}</div>
      </div>

      <div className="flex items-center gap-2 px-3 pb-5">
        <button
          type="button"
          onClick={onExport}
          className="rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
        >
          Open in Atlas Explorer Dev Kit
        </button>
      </div>

      <p className="text-neutral-600 text-sm px-3 pb-3">Click to enable/disable IPs within your configuration</p>


      <div className="flex items-center justify-between border-y border-border px-3 py-2.5">
        <div className="text-sm font-semibold text-neutral-900">Subsystems</div>
        <span className="text-neutral-400">⌕</span>
      </div>

      <nav className="min-h-0 flex-1 overflow-auto px-2 py-2">
        <ul className="space-y-1">
          {subsystems.map((s, subsystemIndex) => {
            const isOpen = !!openSubsystems[s.id];
            const subsystemHovered = isSubsystemHovered(hovered ?? null, s.id);
            const { bg, border } = getSubsystemColorPair(subsystemIndex);

            return (
              <li key={s.id}>
                <div
                  onMouseEnter={() => onHoverChange?.({ subsystemId: s.id })}
                  onMouseLeave={() => onHoverChange?.(null)}
                  className={[
                    "rounded border-l-4 px-2.5 py-2 transition-colors",
                    subsystemHovered ? "bg-neutral-100" : "hover:bg-neutral-100",
                  ].join(" ")}
                  style={{ borderLeftColor: border }}
                >
                  {/* Subsystem row */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleSubsystem(s.id)}
                      className="grid h-7 w-7 place-items-center rounded-lg border border-border bg-slate-50 text-neutral-700 hover:bg-neutral-100"
                      aria-label={isOpen ? "Collapse subsystem" : "Expand subsystem"}
                    >
                      {isOpen ? "▾" : "▸"}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSubsystemClick(s.id)}
                      className="min-w-0 flex-1 truncate text-left text-[13px] font-bold text-neutral-900 hover:underline"
                      title="Scroll to subsystem"
                    >
                      {s.name}
                    </button>
                  </div>

                  {/* Animated IP list */}
                  <Collapsible open={isOpen}>
                    <ul className="mt-2 space-y-0.5 pl-9">
                      {s.ips.map((ip) => {
                        const ipHovered = isIpHovered(hovered ?? null, s.id, ip.id);
                        const ipSelected = isIpSelected(selected ?? null, s.id, ip.id);

                        return (
                          <li key={ip.id}>
                            <button
                              type="button"
                              onMouseEnter={() => onHoverChange?.({ subsystemId: s.id, ipId: ip.id })}
                              onMouseLeave={() => onHoverChange?.({ subsystemId: s.id })}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                if (onSelectIp) onSelectIp({ subsystemId: s.id, ipId: ip.id });
                              }}
                              onClick={(e) => {
                                e.preventDefault();
                                if (onToggleIpDisabled) onToggleIpDisabled({ subsystemId: s.id, ipId: ip.id });
                              }}
                              className={[
                                "w-full rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors",
                                ip.disabled
                                  ? "text-neutral-400 line-through"
                                  : "text-neutral-800",
                                !ipSelected && ipHovered ? "" : "hover:bg-neutral-100",
                              ].join(" ")}
                              style={
                                !ipSelected && ipHovered
                                  ? { backgroundColor: bg }
                                  : undefined
                              }
                            >
                              {ip.name}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </Collapsible>
                </div>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}