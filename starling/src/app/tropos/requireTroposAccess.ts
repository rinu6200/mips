import { redirect } from 'next/navigation';
import { getServerSession, requireFeatureFlag } from '@/lib/auth-server';

/**
 * Server-side guard shared by every Tropos route.
 * - Signed in (else /login, returning to `path`).
 * - `TROPOS` feature flag on for this environment (else /dashboard). The name is
 *   case-sensitive: the backend looks the row up by its exact key.
 * - Not in Customer View: the section is internal and hidden from the nav there too.
 * - In the tropos-internal Entra group (else /unauthorized). The backend decides this and
 *   enforces it on the API too.
 */
export async function requireTroposAccess(path: string): Promise<void> {
  const session = await getServerSession(path);
  await requireFeatureFlag('TROPOS');
  if (session.isImpersonating) {
    redirect('/dashboard');
  }
  if (!session.canAccessTropos) {
    redirect('/unauthorized?reason=tropos');
  }
}
