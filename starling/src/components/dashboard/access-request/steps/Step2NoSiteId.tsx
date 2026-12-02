import React from "react";
import { Text, Title } from "@/components/ui/Typography/Typography";
import { FormState, NoSiteIdOption } from "../../../../types/accessRequestTypes";
import { DetailsSection, EvaluateOptionCard, OtherOptionCard, StepFooter } from "../components/SharedUI";

export interface Step2NoSiteIdProps {
  user: any;
  noSiteIdOption: NoSiteIdOption;
  onSelectOption: (opt: NoSiteIdOption) => void;
  formState: FormState;
  updateFormState: (key: keyof FormState, value: string) => void;
  onBack: () => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  disableSubmit: boolean;
}

export const Step2NoSiteId = ({
  user,
  noSiteIdOption,
  onSelectOption,
  formState,
  updateFormState,
  onBack,
  onSubmit,
  isSubmitting,
  disableSubmit
}: Step2NoSiteIdProps) => {
  const isEvaluating = noSiteIdOption === "evaluate";
  const isOther = noSiteIdOption === "other";

  return (
    <div className="space-y-8">
      <DetailsSection user={user}
        formState={formState}
        updateFormState={updateFormState}
      />

      <div className="space-y-6">
        <div className="space-y-1">
          <Title level={4} className="text-base md:text-[14px] font-semibold text-foreground">What are you looking to do?</Title>
          <Text className="text-xs md:text-sm !text-neutral-600 dark:!text-neutral-300">Select the option that best describes your request.</Text>
        </div>

        <div className="space-y-4">
          <EvaluateOptionCard
            isSelected={isEvaluating}
            onToggle={() => onSelectOption(isEvaluating ? null : "evaluate")}
            value={formState.evaluateDescription}
            onChange={(val: string) => updateFormState("evaluateDescription", val)}
            selectedProduct={formState.product}
            onProductChange={(val: string) => updateFormState("product", val)}
          />
          <OtherOptionCard
            isSelected={isOther}
            onToggle={() => onSelectOption(isOther ? null : "other")}
            value={formState.otherDescription}
            onChange={(val: string) => updateFormState("otherDescription", val)}
          />
        </div>
      </div>

      <StepFooter
        onBack={onBack}
        onSubmit={onSubmit}
        isSubmitting={isSubmitting}
        disableSubmit={disableSubmit}
        showSubmit={isEvaluating || isOther}
        submitLabel="Submit Request"
      />
    </div>
  );
};
