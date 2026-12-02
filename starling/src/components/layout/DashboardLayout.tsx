"use client";
import React, { Suspense, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Header } from './Header';
import { useUserSession } from '@/hooks/useUserSession';
import { isInternalRequestEmail } from '@/lib/accountRole';

interface DashboardLayoutProps {
    children: React.ReactNode;
    mainClassName?: string;
    isRestrictedView?: boolean;
}

export function DashboardLayout({ children, mainClassName, isRestrictedView }: DashboardLayoutProps) {
    const pathname = usePathname();
    const router = useRouter();
    const { user, loading } = useUserSession();

    // If isRestrictedView is not explicitly set, derive it from the user's Entra groups.
    // Internal (MIPS/GlobalFoundries) employees with no groups still need the internal access flow.
    const hasGroups = Array.isArray(user?.groups) && user.groups.length > 0;
    const isMipsNoGroupUser = isInternalRequestEmail(user?.email) && !hasGroups;
    const effectiveRestrictedView = isRestrictedView ?? (!hasGroups && !isMipsNoGroupUser);

    useEffect(() => {
        if (!loading && !user) {
            router.push(`/login?returnUrl=${encodeURIComponent(pathname)}`);
        }
    }, [user, loading, router, pathname]);

    const defaultMainClass = "bg-neutral-10 dark:bg-background min-h-[calc(100vh-80px)]";
    const hideHeader = pathname === '/tickets/new';

    if (loading || !user) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-neutral-10 dark:bg-background">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-primary" />
            </div>
        );
    }

    return (
        <div className="min-h-screen">
            {!hideHeader && (
                <Suspense fallback={<div className="h-20 bg-neutral-10 dark:bg-background w-full" />}>
                    <Header isRestrictedView={effectiveRestrictedView} />
                </Suspense>
            )}
            <main className={mainClassName || defaultMainClass}>
                {children}
            </main>
        </div>
    );
}
