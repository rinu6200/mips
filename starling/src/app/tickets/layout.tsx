import { redirect } from 'next/navigation';
import { checkServerSession } from '@/lib/auth-server';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { TicketPreloader } from '@/components/tickets/TicketPreloader';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Requests',
};

/**
 * Users with no Entra group must not access any /tickets/* page.
 */

export default async function Layout({ children }: { children: React.ReactNode }) {
    const session = await checkServerSession();

    if (session) {
        // Block users who have no Entra group — Jira account alone is not sufficient
        const hasGroups = Array.isArray(session.groups) && session.groups.length > 0;
        if (!hasGroups) {
            redirect('/unauthorized?reason=submit_request');
        }
    }

    return (
        <DashboardLayout>
            <TicketPreloader />
            {children}
        </DashboardLayout>
    );
}
