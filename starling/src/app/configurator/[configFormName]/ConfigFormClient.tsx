'use client'

import FormRenderer from "@/components/formConfigurator/FormRenderer";
import { getFormModule } from "@/utils/configurator/ipSocLookup";

interface ConfigFormClientProps {
  formId: string;
  session: {
    authenticated: boolean;
    email: string;
    groups: string[];
  };
}

export default function ConfigFormClient({ formId, session }: ConfigFormClientProps) {
  // Session already verified on server
  // This component only renders for authenticated MIPS users
  
  return <FormRenderer formId={formId} draftIpId={getFormModule(formId)?.ipId} />;
}
