import React from "react";
import { Ban, CircleAlert, ArrowUp, ArrowDown, Minus, CircleMinus, ChevronUp, ChevronDown, Equal } from "lucide-react";
import { Text } from "../Typography/Typography";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export type PriorityLevel =
  | "Blocker"
  | "Critical"
  | "High"
  | "Major"
  | "Medium"
  | "Minor"
  | "Low"
  | "Trivial"
  | string;

interface PriorityProps {
  level: PriorityLevel;
  className?: string;
  showLabel?: boolean;
}

export const Priority: React.FC<PriorityProps> = ({ level, className = "", showLabel = false }) => {
  const normalizedLevel = level?.toLowerCase()?.replace(/^\d+-/, "");

  const getPriorityConfig = () => {
    switch (normalizedLevel) {
      case "blocker":
        return { icon: Ban, color: "text-status-danger dark:text-status-danger" };
      case "critical":
        return { icon: CircleAlert, color: "text-orange-500 dark:text-orange-400" };
      case "high":
        return { icon: ChevronUp, color: "text-brand-primary dark:text-brand-primary" };
      case "major":
        return { icon: ArrowUp, color: "text-status-warning dark:text-status-warning" };
      case "medium":
        return { icon: Equal, color: "text-status-warning dark:text-status-warning" };
      case "minor":
        return { icon: ArrowDown, color: "text-status-info dark:text-status-info" };
      case "low":
        return { icon: ChevronDown, color: "text-status-info dark:text-status-info" };
      case "trivial":
      default:
        return { icon: Minus, color: "text-neutral-400 dark:text-neutral-500" };
    }
  };

  const { icon: Icon, color } = getPriorityConfig();

  return (
    <div className={cx("flex items-center gap-2", className)}>
      <Icon className={cx("w-5 h-5", color)} />
      {showLabel && (
        <Text size="sm">
          {level?.replace(/^\d+-/, "")}
        </Text>
      )}
    </div>
  );
};
