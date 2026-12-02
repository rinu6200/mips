"use client";

import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { LucideIcon } from "lucide-react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface ConfiguratorDropdownItem {
  label: React.ReactNode;
  href?: string;
  onClick?: () => void;
  icon?: LucideIcon;
  variant?: "default" | "danger" | "brand";
}

interface ConfiguratorDropdownProps {
  trigger: React.ReactNode;
  items?: ConfiguratorDropdownItem[];
  children?: React.ReactNode;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  align?: "left" | "right";
  width?: string;
  className?: string;
}

const MENU_MIN_SPACE_BELOW = 200;
const MENU_EDGE_GAP = 8;
const PORTAL_Z_INDEX = 500;

/**
 * Same behavior as the UI `Dropdown` component, but the menu is portaled with `position: fixed`
 * so it is not clipped by configurator tables (`overflow-hidden` / scroll).
 */
export const ConfiguratorDropdown: React.FC<ConfiguratorDropdownProps> = ({
  trigger,
  items = [],
  children,
  header,
  footer,
  align = "right",
  width = "w-56",
  className = "",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);

  const getVariantClasses = (variant?: string) => {
    switch (variant) {
      case "danger":
        return "text-destructive hover:bg-red-50 dark:hover:bg-neutral-200";
      case "brand":
        return "text-brand-primary hover:bg-brand-primary/10 dark:hover:bg-brand-primary/20";
      default:
        return "text-foreground hover:bg-neutral-100 dark:hover:bg-neutral-200";
    }
  };

  const updatePosition = useCallback(() => {
    const triggerEl = triggerWrapRef.current;
    const menuEl = menuPanelRef.current;
    if (!isOpen || !triggerEl || !menuEl) return;

    const t = triggerEl.getBoundingClientRect();
    const mw = menuEl.offsetWidth || 1;
    const spaceBelow = window.innerHeight - t.bottom;
    const placeAbove = spaceBelow < MENU_MIN_SPACE_BELOW;

    let left = align === "right" ? t.right - mw : t.left;
    left = Math.max(MENU_EDGE_GAP, Math.min(left, window.innerWidth - mw - MENU_EDGE_GAP));

    if (placeAbove) {
      setMenuStyle({
        position: "fixed",
        left,
        bottom: window.innerHeight - t.top + MENU_EDGE_GAP,
        top: undefined,
        zIndex: PORTAL_Z_INDEX,
      });
    } else {
      setMenuStyle({
        position: "fixed",
        left,
        top: t.bottom + MENU_EDGE_GAP,
        bottom: undefined,
        zIndex: PORTAL_Z_INDEX,
      });
    }
  }, [isOpen, align]);

  useLayoutEffect(() => {
    updatePosition();
  }, [updatePosition, isOpen, items.length, children, header, footer, width]);

  useEffect(() => {
    if (!isOpen) return;
    const onScrollOrResize = () => updatePosition();
    const opts = { capture: true } as const;
    window.addEventListener("scroll", onScrollOrResize, opts);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, opts);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerWrapRef.current?.contains(target)) return;
      if (menuPanelRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const menuBody = (
    <>
      {header && <div className="border-b border-border">{header}</div>}

      <div className="py-1">
        {children
          ? children
          : items.map((item, index) => {
              const content = (
                <div
                  className={`flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition-colors ${getVariantClasses(item.variant)}`}
                >
                  {item.icon && <item.icon className="h-4 w-4 opacity-70" />}
                  <span className="flex-1">{item.label}</span>
                </div>
              );

              return item.href ? (
                <Link key={index} href={item.href} onClick={() => setIsOpen(false)} className="block">
                  {content}
                </Link>
              ) : (
                <button
                  key={index}
                  className="block w-full text-left"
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

      {footer && <div className="border-t border-border">{footer}</div>}
    </>
  );

  return (
    <div className={`relative inline-block text-left ${className}`} ref={triggerWrapRef}>
      <div onClick={() => setIsOpen(!isOpen)} className="h-full cursor-pointer">
        {trigger}
      </div>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuPanelRef}
            className={cx(
              "overflow-hidden rounded-lg border border-border bg-card shadow-xl",
              width
            )}
            style={menuStyle}
          >
            {menuBody}
          </div>,
          document.body
        )}
    </div>
  );
};
