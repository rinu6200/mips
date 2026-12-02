import React from "react";
import { cn } from "@/lib/utils";

interface PageContentProps {
  children: React.ReactNode;
  className?: string;
  outerClassName?: string;
  as?: React.ElementType;
}

export function PageContent({
  children,
  className = "",
  outerClassName = "",
  as: Component = "div",
}: PageContentProps) {
  return (
    <Component className={`bg-neutral-10 ${outerClassName}`.trim()}>
      <div
        className={cn("mx-auto px-4 sm:px-8 py-4 md:py-6", className)}
      >
        {children}
      </div>
    </Component>
  );
}
