"use client";

import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { LucideIcon } from "lucide-react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface DropdownItem {
  label: React.ReactNode;
  href?: string;
  onClick?: () => void;
  icon?: LucideIcon;
  variant?: "default" | "danger" | "brand";
}

interface DropdownProps {
  trigger: React.ReactNode;
  items?: DropdownItem[];
  children?: React.ReactNode;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  align?: "left" | "right";
  width?: string;
  className?: string;
  disabled?: boolean;
}

export const Dropdown: React.FC<DropdownProps> = ({
  trigger,
  items = [],
  children,
  header,
  footer,
  align = "right",
  width = "w-56",
  className = "",
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const [computedAlign, setComputedAlign] = useState<"left" | "right">(align);

  const triggerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Calculate position based on trigger
  useEffect(() => {
    if (!isOpen || !triggerRef.current) return;

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();

      const spaceBelow = window.innerHeight - rect.bottom;
      const shouldDropUp = spaceBelow < 200;

      setDropUp(shouldDropUp);

      let dropdownWidth = 224;
      if (dropdownRef.current) {
        dropdownWidth = dropdownRef.current.getBoundingClientRect().width;
      }

      let finalAlign = align;
      if (align === "right") {
        const spaceLeft = rect.right;
        if (spaceLeft < dropdownWidth && window.innerWidth - rect.left >= dropdownWidth) {
          finalAlign = "left";
        }
      } else {
        const spaceRight = window.innerWidth - rect.left;
        if (spaceRight < dropdownWidth && rect.right >= dropdownWidth) {
          finalAlign = "right";
        }
      }

      setComputedAlign(finalAlign);

      let leftVal = finalAlign === "right" ? rect.right : rect.left;
      if (finalAlign === "right") {
        leftVal = Math.max(dropdownWidth, Math.min(leftVal, window.innerWidth));
      } else {
        leftVal = Math.max(0, Math.min(leftVal, window.innerWidth - dropdownWidth));
      }

      setPosition({
        top: shouldDropUp ? rect.top : rect.bottom,
        left: leftVal,
      });
    };

    updatePosition();
    const animId = requestAnimationFrame(updatePosition);

    window.addEventListener("resize", updatePosition);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", updatePosition);
    };
  }, [isOpen, align]);

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        triggerRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        !triggerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Close on scroll (important for tables)
  useEffect(() => {
    const handleScroll = () => setIsOpen(false);
    window.addEventListener("scroll", handleScroll, true);
    return () => window.removeEventListener("scroll", handleScroll, true);
  }, []);

  const getVariantClasses = (variant?: string) => {
    switch (variant) {
      case "danger":
        return "text-status-danger hover:bg-status-danger/10 dark:hover:bg-status-danger/20";
      case "brand":
        return "text-brand-primary hover:bg-brand-primary/10";
      default:
        return "text-foreground hover:bg-muted font-medium";
    }
  };

  return (
    <>
      {/* Trigger */}
      <div
        ref={triggerRef}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        className={`inline-block ${className} ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}
      >
        {trigger}
      </div>

      {/* Dropdown (Portal) */}
      {isOpen &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: "fixed",
              top: dropUp ? position.top : position.top,
              left: position.left,
              transform:
                computedAlign === "right" ? "translateX(-100%)" : "translateX(0)",
              marginTop: dropUp ? "-8px" : "8px",
              zIndex: 1000,
            }}
            className={cx(
              "bg-card border border-border rounded-lg shadow-xl overflow-hidden",
              width,
            )}
          >
            {header && (
              <div className="border-b border-border">{header}</div>
            )}

            <div className="py-1">
              {children
                ? children
                : items.map((item, index) => {
                  const content = (
                    <div
                      className={cx(
                        "flex items-center gap-3 px-4 py-2.5 text-sm transition-colors",
                        getVariantClasses(item.variant),
                      )}
                    >
                      {item.icon && (
                        <item.icon className="w-4 h-4 opacity-70" />
                      )}
                      <span className="flex-1">{item.label}</span>
                    </div>
                  );

                  return item.href ? (
                    <Link
                      key={index}
                      href={item.href}
                      onClick={() => setIsOpen(false)}
                      className="block"
                    >
                      {content}
                    </Link>
                  ) : (
                    <button
                      key={index}
                      className="w-full text-left block"
                      onClick={() => {
                        item.onClick?.();
                        setIsOpen(false);
                      }}
                    >
                      {content}
                    </button>
                  );
                })}
            </div>

            {footer && (
              <div className="border-t border-border">{footer}</div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
};
