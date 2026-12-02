import { redirect } from 'next/navigation';
import { checkServerSession } from '@/lib/auth-server';

export default async function Page() {
  const session = await checkServerSession();

  if (session) {
    // User is logged in → go to dashboard
    redirect('/dashboard');
  } else {
    // User is not logged in → go to login
    redirect('/login');
  }
}
