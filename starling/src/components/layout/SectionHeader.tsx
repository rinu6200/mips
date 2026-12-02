"use client";

import React, { ReactNode, useState } from 'react';
import { Menu } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { MobileDrawer, allNavItems } from './MobileDrawer';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';

interface SectionHeaderProps {
    title: ReactNode;
    subtitle?: ReactNode;
    icon?: ReactNode;
    actions?: ReactNode;
    className?: string;
    showHamburgerNav?: boolean;
}

export function SectionHeader({
    title,
    subtitle,
    icon,
    actions,
    className = "",
    showHamburgerNav = false,
}: SectionHeaderProps) {
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const pathname = usePathname();
    const { enabled: kbEnabled } = useFeatureFlag('KNOWLEDGE_BASE');

    const activeMobileName = (() => {
        for (const item of allNavItems) {
            const isActive =
                item.path === "/dashboard"
                    ? pathname === "/" ||
                    pathname === "/dashboard" ||
                    pathname.startsWith("/dashboard/")
                    : pathname === item.path ||
                    pathname.startsWith(item.path + "/");
            if (isActive) return item.name;
        }
        return "Dashboard";
    })();

    return (
        <div className={`sticky top-0 z-30 flex flex-col sm:flex-row items-start sm:items-center justify-between bg-card border border-border rounded-xl px-4 md:px-5 py-4 mb-8 gap-4 sm:gap-0 shadow-sm ${className}`}>
            <div className="flex items-center gap-4">
                {showHamburgerNav && (
                    <button
                        onClick={() => setIsMobileMenuOpen(true)}
                        className="p-2 -ml-1 text-neutral-500 hover:text-neutral-700 bg-neutral-10 hover:bg-neutral-20 rounded-lg transition-colors"
                        aria-label="Open menu"
                    >
                        <Menu className="w-6 h-6" />
                    </button>
                )}
                {icon && (
                    <div className="relative hidden sm:flex items-center justify-center shrink-0">
                        {icon}
                    </div>
                )}
                <div className="hidden min-[1400px]:block h-6 w-[1px] bg-neutral-300 ml-4"></div>

                <div>
                    {typeof title === 'string' ? (
                        <h1 className="text-lg font-bold text-neutral-900">{title}</h1>
                    ) : (
                        title
                    )}
                    {subtitle && (
                        typeof subtitle === 'string' ? (
                            <p className="text-sm text-neutral-500">{subtitle}</p>
                        ) : (
                            subtitle
                        )
                    )}
                </div>
            </div>
            {actions}
            {showHamburgerNav && isMobileMenuOpen && (
                <MobileDrawer
                    isOpen={isMobileMenuOpen}
                    onClose={() => setIsMobileMenuOpen(false)}
                    activeTab={activeMobileName}
                    kbEnabled={kbEnabled}
                />
            )}
        </div>
    );
}

