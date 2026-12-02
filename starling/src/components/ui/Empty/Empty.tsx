"use client";

import React from "react";
import { Title, Text } from "../Typography/Typography";
import { LucideIcon, Inbox } from "lucide-react";

export interface EmptyProps {
  /** Optional title to show at the top of the empty container (e.g. "Projects (0)") */
  title?: string;
  /** Main heading text to show below the icon */
  heading?: string;
  /** Message to display */
  message: string;
  /** Custom classes for the innermost element */
  className?: string;
  /** Custom classes for the root container */
  containerClassName?: string;
  /** Custom icon to display, defaults to Inbox */
  icon?: LucideIcon;
  /** Optional action to show below the message */
  action?: React.ReactNode;
}

/**
 * Reusable Empty state component with a premium, modern design.
 * Primarily used in tables, lists or sections when there is no data to display.
 */
export function Empty({
  title,
  heading = "Nothing Found Yet",
  message,
  className = "",
  containerClassName = "bg-card rounded-2xl border border-border p-10 min-h-[400px] shadow-sm",
  icon: Icon = Inbox,
  action
}: EmptyProps) {
  return (
    <div className={`${containerClassName} ${className} flex flex-col group transition-all duration-500`}>
      {title && <div className="mb-4"><Title level={3}>{title}</Title></div>}

      <div className="flex-1 flex flex-col items-center justify-center py-12 text-center">
        <div className="relative mb-8">
          <div className="absolute -inset-4 bg-slate-50 dark:bg-slate-900/50 rounded-full blur-xl opacity-0 group-hover:opacity-100 transition-opacity duration-700"></div>
          <div className="relative bg-card p-7 rounded-3xl border border-border shadow-[0_10px_40px_-15px_rgba(0,0,0,0.08)] dark:shadow-[0_10px_40px_-15px_rgba(0,0,0,0.5)] transition-all duration-500 group-hover:shadow-[0_20px_60px_-15px_rgba(0,0,0,0.12)] dark:group-hover:shadow-[0_20px_60px_-15px_rgba(0,0,0,0.7)] group-hover:-translate-y-1">
            <Icon className="w-14 h-14 text-neutral-300 stroke-[1.25] transition-colors duration-500 group-hover:text-brand-primary" />
          </div>
        </div>

        <div className="max-w-[340px] space-y-3 z-10">
          <Title level={4}>
            {heading}
          </Title>
          <Text as="p">
            {message}
          </Text>
        </div>

        {action && (
          <div className="mt-8 transition-all duration-500 translate-y-2 group-hover:translate-y-0">
            {action}
          </div>
        )}
      </div>
    </div>
  );
}
