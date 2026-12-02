import React from "react";
import { Text } from "@/components/ui/Typography/Typography";
import { Input } from "@/components/ui/Input/Input";
import { FormState } from "../../../../types/accessRequestTypes";
import { UserInfoCard, AccessTextarea, StepFooter } from "../components/SharedUI";

export interface Step2WithDetailsProps {
  user: any;
  formState: FormState;
  updateFormState: (key: keyof FormState, value: string) => void;
  onBack: () => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  disableSubmit: boolean;
}

export const Step2WithDetails = ({
  user,
  formState,
  updateFormState,
  onBack,
  onSubmit,
  isSubmitting,
  disableSubmit
}: Step2WithDetailsProps) => (
  <div className="space-y-8">
    <UserInfoCard
      user={user}
      companyInstitutionName={formState.companyInstitutionName}
      companyInstitutionWebsite={formState.companyInstitutionWebsite}
      onCompanyInstitutionNameChange={(value) =>
        updateFormState("companyInstitutionName", value)
      }
      onCompanyInstitutionWebsiteChange={(value) =>
        updateFormState("companyInstitutionWebsite", value)
      }
    />
    <div className="space-y-6">
      <div className="space-y-2">
        <Text className="font-medium text-sm md:text-[13px] ml-1">Site ID <span className="text-brand-primary">*</span></Text>
        <Input
          placeholder="e.g. SITE-00123"
          value={formState.siteId}
          onChange={(e) => updateFormState("siteId", e.target.value)}
          className="h-14 text-sm bg-black/5 dark:bg-black/30 border-neutral-300 focus:outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary"
        />
      </div>
      <div className="space-y-2">
        <Text className="font-medium text-sm md:text-[13px] ml-1">Project ID</Text>
        <Input
          placeholder="e.g. PROJ-00123"
          value={formState.projectId}
          onChange={(e) => updateFormState("projectId", e.target.value)}
          className="h-14 text-sm bg-black/5 dark:bg-black/30 border-neutral-300 focus:outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary"
        />
      </div>
      <AccessTextarea
        label="Describe your access request"
        required
        value={formState.accessDescription}
        onChange={(val: string) => updateFormState("accessDescription", val)}
        placeholder="Please describe what you are trying to access and why. Include any relevant context such as your project, team, or who referred you..."
        minHeight="140px"
      />
    </div>
    <StepFooter
      onBack={onBack}
      onSubmit={onSubmit}
      isSubmitting={isSubmitting}
      disableSubmit={disableSubmit}
    />
  </div>
);
