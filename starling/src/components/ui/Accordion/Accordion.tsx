"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

interface AccordionItemProps {
  id: string;
  title: React.ReactNode;
  children: React.ReactNode;
  isExpanded?: boolean;
  onToggle?: () => void;
  variant?: "default" | "gray";
}

export const AccordionItem: React.FC<AccordionItemProps> = ({
  title,
  children,
  isExpanded = false,
  onToggle,
  variant = "default",
}) => {
  return (
    <div className={cx(
      "border-b border-border last:border-0",
      variant === "gray" && isExpanded ? "bg-neutral-50/50" : ""
    )}>
      <div
        className="px-8 py-5 flex justify-between items-center cursor-pointer hover:bg-neutral-100/50 transition-colors"
        onClick={onToggle}
      >
        <div className="flex items-center gap-2">
          {title}
        </div>
        {isExpanded ? (
          <ChevronUp className="w-5 h-5 text-neutral-400" />
        ) : (
          <ChevronDown className="w-5 h-5 text-neutral-400" />
        )}
      </div>

      {isExpanded && (
        <div className="px-8 pb-8 pt-2 animate-in slide-in-from-top-2 fade-in duration-200">
          {children}
        </div>
      )}
    </div>
  );
};

interface AccordionProps {
  children: React.ReactNode;
  className?: string; // Keep for internal use only
}

export const Accordion: React.FC<AccordionProps> = ({ children, className = "" }) => {
  return (
    <div className={cx("divide-y divide-neutral-100 border-t border-border", className)}>
      {children}
    </div>
  );
};
