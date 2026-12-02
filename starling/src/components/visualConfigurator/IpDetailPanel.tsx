"use client";

import * as React from "react";
import type { IpSelection } from "../../types/configurator/visualConfigurator/uiState";
import type { UiSubsystem } from "./adapter";

type Props = {
  open: boolean;
  onClose: () => void;
  subsystems: UiSubsystem[];
  selected: IpSelection;
};

export default function IpDetailsPanel({ open, onClose, subsystems, selected }: Props) {
  const selectedSubsystem = React.useMemo(() => {
    if (!selected) return null;
    return subsystems.find((s) => s.id === selected.subsystemId) ?? null;
  }, [selected, subsystems]);

  const selectedIp = React.useMemo(() => {
    if (!selectedSubsystem || !selected) return null;
    return selectedSubsystem.ips.find((ip) => ip.id === selected.ipId) ?? null;
  }, [selectedSubsystem, selected]);

  if (!open) return null;

  return (
    <>
      {/* Overlay */}
      <div
        className="fixed inset-0 z-40 bg-black/30"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Sheet */}
      <aside className="fixed right-0 top-0 z-50 flex h-full w-[380px] flex-col border-l border-border bg-card shadow-2xl">
        {/* Header like left panel */}
        <div className="flex items-center gap-2 border-b border-border p-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-neutral-900">
              {selectedSubsystem?.name ?? "Details"}
            </div>
            <div className="truncate text-xs text-neutral-500">
              {selectedIp?.name ?? ""}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="ml-auto grid h-9 w-9 place-items-center rounded-lg border border-border bg-slate-50 text-neutral-700 hover:bg-neutral-100"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* Inner scroll */}
        <div className="min-h-0 flex-1 overflow-auto p-3">
          {/* Example content – replace with your form/config UI */}
          <div className="space-y-3">
            <div className="rounded-xl border border-border p-3">
              <div className="text-xs font-semibold text-neutral-700">IP ID</div>
              <div className="mt-1 text-sm text-neutral-900">{selected?.ipId ?? "-"}</div>
            </div>

            <div className="rounded-xl border border-border p-3">
              <div className="text-xs font-semibold text-neutral-700">Subsystem</div>
              <div className="mt-1 text-sm text-neutral-900">{selectedSubsystem?.name ?? "-"}</div>
            </div>

            <div className="rounded-xl border border-border p-3">
              <div className="text-xs font-semibold text-neutral-700">Configuration</div>
              <div className="mt-2 text-sm text-neutral-600">
                Put your IP configuration fields here (toggles, selects, numeric inputs, etc.).
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-border p-3">
          <button
            type="button"
            className="w-full rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            Save
          </button>
        </div>
      </aside>
    </>
  );
}