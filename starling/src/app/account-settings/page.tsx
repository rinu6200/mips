import { AccountSettingsPage } from '@/components/settings/AccountSettingsPage';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Account Settings',
};

export default function Page() {
    return <AccountSettingsPage />;
}
