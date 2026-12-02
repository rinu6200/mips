import { getServerSession } from '@/lib/auth-server';
import ConfiguratorClient from './ConfiguratorClient';

export default async function ConfiguratorPage() {
  // Pass the current path so it can be stored if redirect is needed
  const session = await getServerSession('/configurator');

  // Check if user is in MIPS group (server-side)
  const MIPS_GROUP_ID = process.env.NEXT_PUBLIC_MIPS_USER_GROUP_ID || '76422c61-ee06-4fbe-a58d-6ac31f1d58a8';
  const EXTERNAL_MIPS_GROUP_ID = process.env.NEXT_PUBLIC_EXTERNAL_MIPS_GROUP_ID || '6193cb45-a090-4874-9249-c6704b364a55';
  const ALLOWED_MIPS_GROUPS = [MIPS_GROUP_ID, EXTERNAL_MIPS_GROUP_ID];

  console.log('🔍 Configurator Access Check:');
  console.log('User email:', session.email);
  console.log('User groups:', session.groups);
  console.log('Allowed MIPS groups:', ALLOWED_MIPS_GROUPS);
  
  const isMipsUser = session.groups.some(group => ALLOWED_MIPS_GROUPS.includes(group));
  console.log('Has access:', isMipsUser);

  // TOOD: UNCOMMENT THIS WHEN READY. FLAG IF COMMENTED DURING PR
  // if (!isMipsUser) {
  //   redirect('/unauthorized');
  // }

  return (
    <div className='config'>
      <ConfiguratorClient />
    </div>
  );
}
