import { notFound } from 'next/navigation';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Atlas Portal Knowledge Base',
};

// STARLINGEX-752: Documents are temporarily hidden; disable direct route access.
export default async function Page() {
    notFound();
}
