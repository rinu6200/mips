import React from 'react';
import Link from 'next/link';

interface BreadcrumbProps {
    children: React.ReactNode;
    className?: string;
}

export function Breadcrumb({ children, className = "mb-4" }: BreadcrumbProps) {
    return (
        <nav className={`flex items-center gap-2 text-sm font-medium ${className}`}>
            {children}
        </nav>
    );
}

interface BreadcrumbItemProps {
    children: React.ReactNode;
    href?: string;
    onClick?: () => void;
    className?: string;
    active?: boolean;
}

export function BreadcrumbItem({
    children,
    href,
    onClick,
    className = "",
    active = false
}: BreadcrumbItemProps) {
    const baseClasses = "transition-all duration-200";
    const activeClasses = "text-neutral-900 font-normal cursor-default";
    const linkClasses = "text-brand-primary hover:underline cursor-pointer";

    const combinedClasses = `${baseClasses} ${active || (!href && !onClick) ? activeClasses : linkClasses} ${className}`;

    if (active || (!href && !onClick)) {
        return <span className={combinedClasses}>{children}</span>;
    }

    if (href) {
        return (
            <Link href={href} className={combinedClasses} onClick={onClick}>
                {children}
            </Link>
        );
    }

    return (
        <span className={combinedClasses} onClick={onClick}>
            {children}
        </span>
    );
}

export function BreadcrumbSeparator({ children }: { children?: React.ReactNode }) {
    return (
        <span className="text-neutral-300 font-light mx-1">
            {children || "/"}
        </span>
    );
}
