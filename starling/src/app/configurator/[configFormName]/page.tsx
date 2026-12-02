// src/app/configurator/[configFormName]/page.tsx
import { getServerSession } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import { formRegistry } from "@/utils/configurator/ipSocLookup";
import ConfigFormClient from "./ConfigFormClient";

export function generateStaticParams() {
  return Object.keys(formRegistry).map((key) => ({
    configFormName: key,
  }));
}

export default async function Page({ params }: { params: Promise<{ configFormName: string }> }) {
  // Check authentication on server
  const session = await getServerSession();

  // Optional: Check MIPS group membership
  const MIPS_GROUP_ID = process.env.NEXT_PUBLIC_MIPS_USER_GROUP_ID || '76422c61-ee06-4fbe-a58d-6ac31f1d58a8';
  const EXTERNAL_MIPS_GROUP_ID = process.env.NEXT_PUBLIC_EXTERNAL_MIPS_GROUP_ID || '6193cb45-a090-4874-9249-c6704b364a55';
  const ALLOWED_MIPS_GROUPS = [MIPS_GROUP_ID, EXTERNAL_MIPS_GROUP_ID];
  const isMipsUser = session.groups.some(group => ALLOWED_MIPS_GROUPS.includes(group));

  // TOOD: UNCOMMENT THIS WHEN READY. FLAG IF COMMENTED DURING PR
  // if (!isMipsUser) {
  //   redirect('/unauthorized');
  // }

  const { configFormName } = await params;
  
  // Validate form exists in registry
  if (!formRegistry[configFormName]) {
    redirect('/configurator'); // or show 404
  }

  return (
    <div>
      <ConfigFormClient
        formId={configFormName}
        session={session}
      />
    </div>
  );
}