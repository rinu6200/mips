import { getServerSession } from '@/lib/auth-server';
import AdminWithDashboard from '@/components/AdminWithDashboard';
import type { Metadata } from 'next';


export const metadata: Metadata = {
    title: 'Atlas Portal Admin Panel',
};

export default async function Page() {
    await getServerSession('/admin');
    return <AdminWithDashboard />;
}

