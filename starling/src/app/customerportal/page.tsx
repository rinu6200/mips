// This is a Server Component (no 'use client' directive)

import { getServerSession } from '@/lib/auth-server';
import CustomerPortalClient from './CustomerPortalClient';

export default async function CustomerPortalPage() {
  // Check authentication on server - redirects to /login if not authenticated
  const session = await getServerSession();

  // If we reach here, user is authenticated
  // The CustomerPortal component code is ONLY sent to authenticated users
  return <CustomerPortalClient session={session} />;
}
