import { getServerSession } from '@/lib/auth-server';
import DashboardPage from '@/components/dashboard/DashboardPage';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Dashboard',
};

export default async function Page() {
    await getServerSession("/dashboard");
    return <DashboardPage />;
}