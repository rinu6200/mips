import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatUpdatedTime(timestamp: string): string {
  console.log("timestamp", timestamp);
  const now = new Date();
  const past = new Date(timestamp);
  const diff = Math.floor((now.getTime() - past.getTime()) / 1000);

  const units = [
    { label: "day", seconds: 86400 },
    { label: "hour", seconds: 3600 },
    { label: "minute", seconds: 60 },
    { label: "second", seconds: 1 },
  ];

  for (const unit of units) {
    const value = Math.floor(diff / unit.seconds);
    if (value >= 1) {
      return `Updated ${value} ${unit.label}${value > 1 ? "s" : ""} ago`;
    }
  }

  return "Updated just now";
}

/**
 * A lightweight replacement for date-fns formatDistanceToNow.
 * Uses the built-in Intl.RelativeTimeFormat if available, or a simple fallback.
 */
export function formatDistanceToNow(date: Date | number | string, options: { addSuffix?: boolean } = {}): string {
  const now = new Date().getTime();
  const past = new Date(date).getTime();
  const diffInSeconds = Math.floor((now - past) / 1000);

  if (diffInSeconds < 60) return options.addSuffix ? "just now" : "just now";

  const units: { label: Intl.RelativeTimeFormatUnit; seconds: number }[] = [
    { label: "year", seconds: 31536000 },
    { label: "month", seconds: 2592000 },
    { label: "week", seconds: 604800 },
    { label: "day", seconds: 86400 },
    { label: "hour", seconds: 3600 },
    { label: "minute", seconds: 60 },
  ];

  for (const unit of units) {
    const value = Math.floor(diffInSeconds / unit.seconds);
    if (value >= 1) {
      if (options.addSuffix) {
        return `${value} ${unit.label}${value > 1 ? "s" : ""} ago`;
      }
      return `${value} ${unit.label}${value > 1 ? "s" : ""}`;
    }
  }

  /* istanbul ignore next */
  return "just now";
}

export function toProperCase(username:string) {
  return username
    .toLowerCase()
    .split(/[\s._-]+/) // handles spaces, dots, underscores, hyphens
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function calcTicketUpdateDuration(createdAt: string): number {
  const created = new Date(createdAt).getTime();
  if (isNaN(created)) return 0;
  const hrs = (Date.now() - created) / (1000 * 60 * 60);
  return Math.round(hrs * 10) / 10;
}