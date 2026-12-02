/** Hover state: subsystem only, or subsystem + specific IP */
export type HoverState = { subsystemId?: string; ipId?: string } | null;

/** Selected IP: both subsystem and IP required */
export type IpSelection = { subsystemId: string; ipId: string } | null;

/** Payload for IP-level actions (select, toggle disabled) */
export type IpPayload = { subsystemId: string; ipId: string };

export function isSubsystemHovered(hovered: HoverState, subsystemId: string): boolean {
  return hovered?.subsystemId === subsystemId && !hovered?.ipId;
}

export function isIpHovered(hovered: HoverState, subsystemId: string, ipId: string): boolean {
  return hovered?.subsystemId === subsystemId && hovered?.ipId === ipId;
}

export function isIpSelected(selected: IpSelection, subsystemId: string, ipId: string): boolean {
  return selected?.subsystemId === subsystemId && selected?.ipId === ipId;
}
