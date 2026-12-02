"use client";

import React from "react";
import { Text, Title } from "@/components/ui/Typography/Typography";
import { Flex } from "@/components/ui/Flex/Flex";
import { Button } from "@/components/ui/Button/Button";
import { Check, ArrowLeft, ArrowRight, FlaskConical, MessageSquare } from "lucide-react";
import { FormState } from "../../../../types/accessRequestTypes";
import { getWebsiteValidationError } from "@/utils/validation";
import { HIDDEN_EVAL_PRODUCT_LABELS } from "@/config/constants";

import { Select } from "@/components/ui/Select/Select";

export const productsList = [
  "ASIP Programmer for CoolFlux DSP (NXP) (C166-0)",
  "ASIP Programmer for CoolFlux DSP16 (NXP) (A951-0)",
  "ASIP Programmer for CoolFlux BSP32 (NXP) (C164-0)",
  "ASIP Programmer for MRK3 (NXP) (A516-0)",
  "ASIP Programmer for LPDSP32 (Onsemi) (A514-0)",
  "ASIP Programmer for STxP6016 (STMicroelectronics) (C313-0)",
  "ASIP Programmer for VPU_Orin (Nvidia) (G133-0)",
  "ASIP Programmer for VPU_Thor (Nvidia) (J272-0)",
  "MetaWare Development Toolkit (8112-0)",
  "MetaWare EV Development Toolkit (C074-0)",
  "ARC MetaWare MX Toolkit (H274-0)",
  "ARC nSIM",
  "ARC Processor Online Trainings",
  "ASIP Designer Training",
  "MetaWare Aurix Toolkit (G330-0)"
].filter((prod) => !HIDDEN_EVAL_PRODUCT_LABELS.includes(prod));

export interface UserInfoProps {
  user: {
    username?: string;
    company?: string;
    title?: string;
  } | null;
  companyInstitutionName: string;
  companyInstitutionWebsite: string;
  onCompanyInstitutionNameChange: (value: string) => void;
  onCompanyInstitutionWebsiteChange: (value: string) => void;
}

export const UserInfoCard = ({
  user,
  companyInstitutionName,
  companyInstitutionWebsite,
  onCompanyInstitutionNameChange,
  onCompanyInstitutionWebsiteChange,
}: UserInfoProps) => {
  const websiteError =
    companyInstitutionWebsite.length > 0
      ? getWebsiteValidationError(companyInstitutionWebsite, { isTyping: true })
      : undefined;
  return (
    <>
      <div className="space-y-5 p-5 border border-neutral-200 rounded-xl bg-black/5 dark:bg-black/20">
        <div className="flex items-center gap-2 flex-wrap">
          <Text
            size="xs"
            className="!text-neutral-400 tracking-wider text-xs uppercase"
          >
            Submitting as:
          </Text>

          <Text className="text-neutral-700 dark:text-neutral-300 text-sm font-medium truncate">
            {user?.username || "—"}
          </Text>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Text className="font-medium text-sm md:text-[13px]">
            Company/Institution Name <span className="text-brand-primary">*</span>
          </Text>
          <input
            type="text"
            value={companyInstitutionName}
            onChange={(e) =>
              onCompanyInstitutionNameChange(e.target.value)
            }
            placeholder="Enter company or institution name"
            className="w-full h-12 px-4 dark:bg-black/30 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary placeholder:text-neutral-400 text-sm transition-all"
          />
        </div>

        <div className="space-y-2">
          <Text className="font-medium text-sm md:text-[13px]">
            Company/Institution Website <span className="text-brand-primary">*</span>
          </Text>
          <input
            type="text"
            value={companyInstitutionWebsite}
            onChange={(e) =>
              onCompanyInstitutionWebsiteChange(e.target.value)
            }
            placeholder="www.example.com"
            className={`w-full h-12 px-4 dark:bg-black/30 border rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary placeholder:text-neutral-400 text-sm transition-all ${websiteError
              ? "border-red-500"
              : "border-neutral-300"
              }`}
          />
          {websiteError && (
            <Text className="text-xs text-red-500 dark:text-red-500">
              {websiteError}
            </Text>
          )}
        </div>

      </div>
    </>
  );
};

export interface StepIndicatorProps {
  step: number;
  isSuccess: boolean;
  hasSiteId: boolean | null;
  onStepClick?: (step: number) => void;
}

const steps = [
  { id: 1, label: "Site ID" },
  { id: 2, label: "Details" },
  { id: 3, label: "Submit" },
];

export const StepIndicator = ({ step, isSuccess, hasSiteId, onStepClick }: StepIndicatorProps) => (
  <div className="px-8 py-5">
    <div className="w-full mx-auto flex items-center justify-between">
      {steps.map((s, index) => {
        const isCompleted = isSuccess || step > s.id;
        const isActive = step === s.id;
        const canInteract = !isSuccess && onStepClick && (isCompleted || isActive);
        const displayLabel = s.id === 1 && hasSiteId === false ? "No Site ID" : s.label;

        return (
          <React.Fragment key={s.id}>
            <div
              data-testid={`step-item-${s.id}`}
              className={`flex items-center gap-2 ${canInteract ? 'cursor-pointer' : ''}`}
              onClick={() => canInteract && onStepClick?.(s.id)}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all duration-300 ${isCompleted
                  ? "border border-green-500 bg-green-500/10 text-green-500"
                  : isActive
                    ? "bg-brand-primary text-white"
                    : "bg-neutral-100 text-neutral-300"
                  } ${canInteract ? 'group-hover:scale-110' : ''}`}
              >
                {isCompleted ? <Check className="w-5 h-5" strokeWidth={3} /> : s.id}
              </div>
              <span
                className={`text-[11px] md:text-xs font-medium whitespace-nowrap ${isCompleted
                  ? "text-green-600"
                  : isActive
                    ? "text-brand-primary"
                    : "text-neutral-200"
                  }`}
              >
                {displayLabel}
              </span>
            </div>
            {index < steps.length - 1 && (
              <div className="flex-1 mx-3">
                <div className="h-[2px] w-full transition-all duration-300 bg-neutral-200 dark:bg-neutral-100" />
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  </div>
);

export interface StepFooterProps {
  onBack: () => void;
  onSubmit?: () => void;
  isSubmitting?: boolean;
  disableSubmit?: boolean;
  showSubmit?: boolean;
  backLabel?: string;
  submitLabel?: string;
}

export const StepFooter = ({
  onBack,
  onSubmit,
  isSubmitting,
  disableSubmit,
  showSubmit = true,
  backLabel = "Back",
  submitLabel = "Submit Request"
}: StepFooterProps) => (
  <Flex gap="1rem" className="pt-1">
    <Button
      variant="ghost"
      size="lg"
      className="flex-1 h-[56px] gap-0 text-sm border border-neutral-200 hover:bg-orange-50 hover:border-orange-300 hover:text-orange-600 dark:hover:bg-orange-500/10 dark:hover:border-orange-400 transition-colors duration-200"
      onClick={onBack}
      disabled={isSubmitting}
      icon={ArrowLeft}
      iconPosition="left"
    >
      {backLabel}
    </Button>
    {showSubmit && onSubmit && (
      <Button
        className="flex-1 h-[56px] gap-0 text-sm"
        size="lg"
        disabled={disableSubmit}
        onClick={onSubmit}
        isLoading={isSubmitting}
        icon={ArrowRight}
        iconPosition="right"
        data-testid="submit-button"
      >
        {submitLabel}
      </Button>
    )}
  </Flex>
);

import { Textarea } from "@/components/ui/Textarea/Textarea";
import { Alert } from "@/components/ui";

export interface AccessTextareaProps {
  label: React.ReactNode;
  value: string;
  onChange: (val: string) => void;
  placeholder: string;
  required?: boolean;
  minHeight?: string;
  description?: string;
  autoFocus?: boolean;
}

export const AccessTextarea = ({
  label,
  value,
  onChange,
  placeholder,
  required = false,
  minHeight = "120px",
  description,
  autoFocus
}: AccessTextareaProps) => {
  const labelText = typeof label === "string"
    ? `${label}${description ? ` (${description})` : ""}`
    : label;

  return (
    <Textarea
      label={labelText as any}
      required={required}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      autoFocus={autoFocus}
      style={{ minHeight }}
      className="resize-y"
    />
  );
};

export interface EvaluateOptionCardProps {
  isSelected: boolean;
  onToggle: () => void;
  value: string;
  onChange: (val: string) => void;
  selectedProduct: string;
  onProductChange: (val: string) => void;
}

export const EvaluateOptionCard = ({ isSelected, onToggle, value, onChange, selectedProduct, onProductChange }: EvaluateOptionCardProps) => {
  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="option-evaluate"
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggle();
        }
      }}
      className={`w-full bg-black/5 dark:bg-black/20 rounded-xl border transition-all duration-200 flex flex-col items-start text-left group overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${isSelected
        ? "border-2 border-brand-primary !bg-brand-primary/5 shadow-sm"
        : "p-4 border-neutral-200 bg-transparent hover:border-brand-primary cursor-pointer"
        }`}
    >
      <div className={`flex items-start gap-4 ${isSelected ? "p-4 pb-2" : ""}`}>
        <div className={isSelected ? "" : "mt-1"}>
          <FlaskConical size={20} className={isSelected ? "text-brand-primary" : "text-neutral-400"} />
        </div>
        <div className="space-y-1">
          <Text className={`text-sm font-semibold block ${isSelected ? "text-brand-primary" : "text-foreground"}`}>
            Evaluate a MIPS product
          </Text>
          <Text className="!text-neutral-600 dark:!text-neutral-400 text-xs md:text-sm">
            I&apos;d like to request access to evaluate a MIPS ASIP or MetaWare product.
          </Text>
        </div>
      </div>
      {isSelected && (
        <div
          className="ml-8 px-5 pb-4 w-full pr-12 space-y-4 animate-in slide-in-from-top-2 duration-200"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="space-y-2">
            <Text className="font-medium text-sm md:text-[13px]">
              Please select the product from the list <span className="text-brand-primary">*</span>
            </Text>
            <Select
              placeholder="Select a product"
              value={selectedProduct}
              onValueChange={onProductChange}
              options={productsList.map((prod) => ({
                value: prod,
                label: prod,
              }))}
              additionalClassName="w-full"
            />
          </div>
          <AccessTextarea
            label="Additional comments:"
            required
            value={value}
            onChange={onChange}
            placeholder="e.g. I'm interested in evaluating the MIPS 17200 core for an automotive SoC project..."
            autoFocus
          />
        </div>
      )}
    </div>
  );
};

export interface OtherOptionCardProps {
  isSelected: boolean;
  onToggle: () => void;
  value: string;
  onChange: (val: string) => void;
}

export const OtherOptionCard = ({ isSelected, onToggle, value, onChange }: OtherOptionCardProps) => (
  <div
    role="button"
    tabIndex={0}
    data-testid="option-other"
    onClick={onToggle}
    onKeyDown={(e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onToggle();
      }
    }}
    className={`w-full bg-black/5 dark:bg-black/20 rounded-xl border transition-all duration-200 flex flex-col items-start text-left group overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${isSelected
      ? "border-2 border-brand-primary !bg-brand-primary/5 shadow-sm"
      : "p-4 border-neutral-200 bg-transparent hover:border-brand-primary cursor-pointer"
      }`}
  >
    <div className={`flex items-start gap-4 ${isSelected ? "p-4 pb-2" : ""}`}>
      <div className={isSelected ? "" : "mt-1"}>
        <MessageSquare size={20} className={isSelected ? "text-brand-primary" : "text-neutral-400"} />
      </div>
      <div className="space-y-1">
        <Text className={`text-sm font-semibold block ${isSelected ? "text-brand-primary" : "text-foreground"}`}>Something else</Text>
        <Text className="!text-neutral-600 dark:!text-neutral-400 text-xs md:text-sm">I have a different access need, I&apos;ll describe it and the MIPS team will follow up.</Text>
      </div>
    </div>
    {isSelected && (
      <div
        className="ml-8 px-5 pb-4 w-full pr-12 space-y-4 animate-in slide-in-from-top-2 duration-200"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <AccessTextarea
          label="Describe your access request"
          required
          value={value}
          onChange={onChange}
          placeholder="Please describe what you are trying to access and why. Include any relevant context such as your project, team, or who referred you..."
          autoFocus
        />
      </div>
    )}
  </div>
);

export const DetailsSection = ({
  user,
  formState,
  updateFormState,
}: {
  user: any;
  formState: FormState;
  updateFormState: (key: keyof FormState, value: string) => void;
}) => (
  <div className="space-y-4">
    <Text className="text-sm font-bold text-brand-primary">
      Details
    </Text>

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
  </div>
);

export const SuccessState = ({ onClose, ticketId, isEvalLicense }: { onClose: () => void; ticketId: string | null; isEvalLicense?: boolean }) => (
  <Flex direction="column" align="center" gap="2rem">
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="w-20 h-20 rounded-full border-2 border-green-500 flex items-center justify-center bg-green-500 animate-in zoom-in duration-500 bg-green-500/10 text-green-500">
        <Check className="w-10 h-10 text-green-600 dark:text-white" strokeWidth={4} />
      </div>
      <div className="space-y-3">
        <Title level={3}>Request Submitted</Title>
        <Text size="sm" variant="muted">
          {isEvalLicense ? (
            "Your Access Request for Eval License has been approved. Please log off and log in again, then you can submit a new Eval License Request."
          ) : (
            <>Your access request has been received. The MIPS team <br className="hidden md:block" />will review it and you&apos;ll be notified by email once your <br className="hidden md:block" />access has been provisioned.</>
          )}
        </Text>
      </div>
    </div>
    <Alert variant="info" title="Your Ticket Reference" description={ticketId ?? "Generating..."} className="max-w-md" />
    <Button onClick={onClose} size="lg" className="h-14 text-sm font-semibold">Done</Button>
  </Flex>
);