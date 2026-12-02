/**
 * Unique color per subsystem by index. Each subsystem in the list gets a distinct color.
 */

const SUBSYSTEM_PALETTE = [
  { bg: "#fca5a5", border: "#dc2626" }, // red
  { bg: "#bbf7d0", border: "#16a34a" }, // green
  { bg: "#fef08a", border: "#f2b636" }, // yellow
  { bg: "#fbcfe8", border: "#ff0073" }, // pink
  { bg: "#e9d5ff", border: "#9333ea" }, // violet
  { bg: "#fed7aa", border: "#ff762c" }, // orange
  { bg: "#a5f3fc", border: "#0081a1" }, // cyan
  { bg: "#d1fae5", border: "#a8d82f" }, // emerald
  { bg: "#e0e7ff", border: "#554cff" }, // indigo
  { bg: "#ccfbf1", border: "#ff00ff" }, // teal
  { bg: "#fef3c7", border: "#d97706" }, // amber
  { bg: "#fce7f3", border: "#be185d" }, // fuchsia
  { bg: "#ddd6fe", border: "#5b21b6" }, // purple dark
] as const;

export function getSubsystemColor(subsystemIndex: number): string {
  const index = subsystemIndex % SUBSYSTEM_PALETTE.length;
  return SUBSYSTEM_PALETTE[index].border;
}

export function getSubsystemColorPair(subsystemIndex: number): {
  bg: string;
  border: string;
} {
  const index = subsystemIndex % SUBSYSTEM_PALETTE.length;
  return SUBSYSTEM_PALETTE[index];
}
