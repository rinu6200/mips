import React from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

interface FloatingFooterProps {
  children: React.ReactNode;
  className?: string;
  containerClassName?: string;
}

export const FloatingFooter: React.FC<FloatingFooterProps> = ({
  children,
  className = "",
  containerClassName = "",
}) => {
  return (
    <div className={cx(
      "fixed bottom-0 left-0 right-0 bg-card/90 backdrop-blur-md border-t border-border z-40 transition-all duration-300",
      containerClassName
    )}>
      <div className={cx("max-w-7xl mx-auto px-4 sm:px-8 py-4", className)}>
        {children}
      </div>
    </div>
  );
};
