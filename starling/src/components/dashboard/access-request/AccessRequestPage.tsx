"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FlaskConical,
  Fingerprint,
  MessageSquare,
  HelpCircle,
  Check,
  ChevronRight,
  ArrowLeft,
  Send,
  User,
  MousePointerClick,
} from "lucide-react";
import {
  Text,
  Title,
  Heading,
  Button,
  Input,
  Select,
  Empty,
  Card,
  Alert,
  FormItem,
  Label,
} from "@/components/ui";
import { useUserSession, refreshSession } from "@/hooks/useUserSession";
import { FormState, NoSiteIdOption } from "@/types/accessRequestTypes";
import { buildAccessRequestPayload } from "@/utils/payload";
import { getSubmitDisabledState, getWebsiteValidationError } from "@/utils/validation";
import { API_ENDPOINTS } from "@/config/api";
import { SUBMISSION_TIMEOUT_MESSAGE, newIdempotencyKey, sendIdempotent } from "@/lib/idempotentRequest";
import { productsList, SuccessState, AccessTextarea } from "./components/SharedUI";
import { InternalAccessRequest } from "./InternalAccessRequest";
import { isInternalRequestEmail, hasNoEffectiveGroups } from "@/lib/accountRole";
import { trackDatadogAction, trackDatadogError } from "@/lib/datadog";
import { RUM_ACTION_EVENTS } from "@/config/constants";

export type RequestTypeId = "eval" | "site_id" | "prospective" | null;

interface RequestCardConfig {
  id: "eval" | "site_id" | "prospective";
  stepNumber: string;
  stepIndex: number;
  stepName: string;
  badgeLabel: string;
  title: string;
  description: string;
  helperNote?: string;
  accentColor: "purple" | "blue" | "teal";
  icon: React.ElementType;
}

const REQUEST_TYPES: RequestCardConfig[] = [
  {
    id: "eval",
    stepNumber: "01",
    stepIndex: 1,
    stepName: "Eval",
    badgeLabel: "Eval License",
    title: "Eval License Requester",
    description: "I am here to get an Eval License for a MIPS ASIP or MetaWare product.",
    accentColor: "purple",
    icon: FlaskConical,
  },
  {
    id: "site_id",
    stepNumber: "02",
    stepIndex: 2,
    stepName: "Site ID",
    badgeLabel: "Site ID Request",
    title: "Site ID Request",
    description: "I have a Site ID and I am here to get access to support requests and product downloads.",
    helperNote: "A Site ID is a unique identifier associated with your company's entitlement at GlobalFoundries OR used in SolvNet at Synopsys.",
    accentColor: "blue",
    icon: Fingerprint,
  },
  {
    id: "prospective",
    stepNumber: "03",
    stepIndex: 3,
    stepName: "Prospective",
    badgeLabel: "Prospective Customer",
    title: "Generic Prospective Customer",
    description: "I am a prospective customer looking for more information about MIPS/ARC products.",
    accentColor: "teal",
    icon: MessageSquare,
  },
];

const INITIAL_FORM_STATE: FormState = {
  siteId: "",
  projectId: "",
  accessDescription: "",
  evaluateDescription: "",
  otherDescription: "",
  companyInstitutionName: "",
  companyInstitutionWebsite: "",
  product: "",
};

export function AccessRequestPage() {
  const router = useRouter();
  const { user } = useUserSession();
  const [selectedType, setSelectedType] = useState<RequestTypeId>(null);
  const [formState, setFormState] = useState<FormState>(INITIAL_FORM_STATE);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Kept after a failed create so a retry cannot duplicate a ticket created behind a timeout.
  const idempotencyKeyRef = useRef<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [ticketId, setTicketId] = useState<string | null>(null);

  const isMipsInternalNoGroupUser =
    isInternalRequestEmail(user?.email) &&
    hasNoEffectiveGroups(user?.groups);

  const updateFormState = (key: keyof FormState, value: string) => {
    setFormState((prev) => ({ ...prev, [key]: value }));
  };

  const handleSelectCard = (id: "eval" | "site_id" | "prospective") => {
    if (selectedType !== id) {
      setFormState(INITIAL_FORM_STATE);
      setSelectedType(id);
      setIsSuccess(false);
    }
  };

  const handleBack = () => {
    setSelectedType(null);
    setFormState(INITIAL_FORM_STATE);
    setIsSuccess(false);
  };

  const handleDoneAfterSubmit = async () => {
    await refreshSession();
    router.push(`/tickets?tab=${encodeURIComponent("My Requests")}`);
  };

  // Derive parameters for payload & validation
  const hasSiteId =
    selectedType === "site_id"
      ? true
      : selectedType === "eval" || selectedType === "prospective"
        ? false
        : null;

  const noSiteIdOption: NoSiteIdOption =
    selectedType === "eval"
      ? "evaluate"
      : selectedType === "prospective"
        ? "other"
        : null;

  const disableSubmit =
    selectedType === null ||
    getSubmitDisabledState(hasSiteId, noSiteIdOption, formState);

  const activeCardConfig = REQUEST_TYPES.find((c) => c.id === selectedType);

  const handleSubmit = async () => {
    if (selectedType === null) return;
    setIsSubmitting(true);

    try {
      const payload = buildAccessRequestPayload(
        hasSiteId,
        formState,
        noSiteIdOption,
        user
      );

      idempotencyKeyRef.current ??= newIdempotencyKey();
      const response = await sendIdempotent("post", API_ENDPOINTS.ACCESS_REQUEST, payload, idempotencyKeyRef.current);

      const rawText = await response.text();
      let data: any = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = {};
      }

      const extractedIssueKey =
        data?.issue_key ||
        data?.data?.issue_key ||
        rawText?.match(/[A-Z]+-\d+/)?.[0];

      if (extractedIssueKey) {
        trackDatadogAction(RUM_ACTION_EVENTS?.ACCESS_TICKET_CREATED, {
          page: window.location.pathname,
          feature: "ticket",
          ticket_has_site_id: payload.hasSiteId,
          ticket_request_type: payload.noSiteIdOption || "site_access",
          ticket_key: data.issue_key,
          ...(payload.siteId?.trim() ? { ticket_site_id: payload.siteId } : {}),
        });
        trackDatadogAction(RUM_ACTION_EVENTS?.ACCESS_TICKET_STATE, {
          page: window.location.pathname,
          feature: "ticket",
          ticket_key: data.issue_key,
          ticket_status: "New",
          ticket_priority: "Medium",
          ticket_updated_duration: 0

        });
        idempotencyKeyRef.current = null;
        setTicketId(extractedIssueKey);

        if (selectedType === "eval") {
          try {
            sessionStorage.setItem("pendingEvalProduct", formState.product || "");
            sessionStorage.setItem("pendingEvalSummary", formState.evaluateDescription || "");
          } catch {
          }
          await refreshSession();
          router.refresh();
          router.push("/tickets/new?type=eval");
          return;
        }

        setIsSuccess(true);
        return;
      }

      if (!response.ok) {
        trackDatadogError(
          data?.message ||
          data?.detail ||
          rawText ||
          `Request failed with status ${response.status}`,
          {
            page: window.location.pathname,
            feature: "ticket",
            action: "access_ticket_failed",
            ticket_has_site_id: hasSiteId,
            ...(formState.siteId?.trim() ? { ticket_site_id: formState.siteId } : {}),
            request_type: noSiteIdOption || "site_access",
          }
        );

        throw new Error(
          (response.status >= 500 && !rawText.trim().startsWith("{") ? SUBMISSION_TIMEOUT_MESSAGE : "") ||
          data?.message ||
          data?.detail ||
          rawText ||
          `Request failed with status ${response.status}`
        );
      }

      throw new Error("No ticket ID received from server");
    } catch (error: any) {
      console.error("Submit error:", error);
      alert(error.message || "Failed to submit request");
      trackDatadogError(error, {
        page: window.location.pathname,
        feature: "ticket",
        action: "access_ticket_failed",
        ticket_has_site_id: hasSiteId,
        ...(formState.siteId?.trim() ? { ticket_site_id: formState.siteId } : {}),
        request_type: noSiteIdOption || "site_access",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const websiteError =
    formState.companyInstitutionWebsite.length > 0
      ? getWebsiteValidationError(formState.companyInstitutionWebsite, { isTyping: true })
      : undefined;

  const userEmail = user?.email || user?.username || (user as any)?.user?.email || "User";

  if (isMipsInternalNoGroupUser) {
    return <InternalAccessRequest />;
  }

  return (
    <div className="w-full max-w-5xl mx-auto space-y-8 pb-12">
      {/* HERO BANNER */}
      <Card className="relative border-0 border-b-4 border-brand-primary p-6 rounded-2xl" shadow="md">
        {/* Decorative Background Dots */}
        <div className="flex items-center gap-1.5 mb-2">
          <div className="w-2.5 h-2.5 rounded-full bg-purple-600" />
          <div className="w-2.5 h-2.5 rounded-full bg-blue-500" />
          <div className="w-2.5 h-2.5 rounded-full bg-teal-400" />
          <span className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider bg-white/10 text-neutral-300 rounded-full border border-white/10">
            ATLAS PORTAL
          </span>
        </div>

        {/* Header Text */}
        <div className="max-w-2xl">


          {/* Badges */}
          <div className="flex items-center gap-2 mb-1">
            <Heading level={2}>
              Request Access
            </Heading>
            {activeCardConfig && (
              <>
                <span className="text-neutral-500">•</span>
                <span
                  className={`px-3 py-1 text-[11px] font-semibold rounded-full border ${activeCardConfig.accentColor === "purple"
                    ? "bg-purple-500/20 text-purple-600 dark:text-white border-purple-500/30"
                    : activeCardConfig.accentColor === "blue"
                      ? "bg-blue-500/20 text-sky-600 dark:text-white border-sky-500/30"
                      : "bg-teal-500/20 text-teal-600 dark:text-white border-teal-500/30"
                    }`}
                >
                  {activeCardConfig.badgeLabel}
                </span>
              </>
            )}
          </div>
          <Text size="sm" color="neutral-400">
            Select the type of access you need and complete the form below.
          </Text>
        </div>

        {/* Step Indicator Top-Right */}
        <div className="mt-6 md:mt-0 md:absolute md:top-8 md:right-8 inline-flex items-center gap-2 bg-neutral-10 rounded-full px-3 py-1.5 shadow-inner">
          {REQUEST_TYPES.map((card) => {
            const isSelected = selectedType === card.id;
            return (
              <div
                key={card.id}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full transition-all duration-200 ${isSelected
                  ? card.accentColor === "purple"
                    ? "bg-purple-600 text-white font-bold shadow-sm"
                    : card.accentColor === "blue"
                      ? "bg-blue-500 text-white font-bold shadow-sm"
                      : "bg-teal-500 text-white font-bold shadow-sm"
                  : "text-neutral-400"
                  }`}
              >
                <div
                  className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-extrabold ${isSelected
                    ? "bg-white text-neutral-900 dark:text-neutral-100"
                    : "bg-neutral-100 text-neutral-600"
                    }`}
                >
                  {card.stepIndex}
                </div>
                <span className="text-xs">{card.stepName}</span>
              </div>
            );
          })}
        </div>
      </Card>

      {/* SPLIT LAYOUT */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* LEFT SIDEBAR (~28% or fixed width) */}
        <div className="w-full lg:w-[320px] xl:w-[350px] shrink-0 space-y-4">
          <div className="flex items-center gap-3 py-1">
            <Text size="xs" color="neutral-500">
              REQUEST TYPE
            </Text>
            <div className="flex-1 h-[1px] bg-neutral-200" />
          </div>

          <div className="space-y-3">
            {REQUEST_TYPES.map((card) => {
              const isSelected = selectedType === card.id;
              const IconComp = card.icon;

              let cardStyle =
                " ";
              let iconStyle = "bg-neutral-50 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400";
              let bottomLineColor = "";
              let titleColor = "text-neutral-900 dark:text-white";

              if (isSelected) {
                if (card.accentColor === "purple") {
                  cardStyle =
                    "border-1 border-purple-500 bg-purple-500/[0.04] dark:bg-purple-950/20 shadow-sm";
                  iconStyle = "bg-purple-100 text-purple-600 dark:bg-purple-900/50 dark:text-purple-300";
                  bottomLineColor = "bg-purple-500";
                  titleColor = "text-purple-600 dark:text-purple-400";
                } else if (card.accentColor === "blue") {
                  cardStyle =
                    "border-1 border-sky-500 bg-blue-500/[0.04] dark:bg-blue-950/20 shadow-sm";
                  iconStyle = "bg-blue-100 text-sky-600 dark:bg-blue-900/50 dark:text-sky-300";
                  bottomLineColor = "bg-blue-500";
                  titleColor = "text-sky-600 dark:text-sky-400";
                } else if (card.accentColor === "teal") {
                  cardStyle =
                    "border-1 border-teal-500 bg-teal-500/[0.04] dark:bg-teal-950/20 shadow-sm";
                  iconStyle = "bg-teal-100 text-teal-600 dark:bg-teal-900/50 dark:text-teal-300";
                  bottomLineColor = "bg-teal-500";
                  titleColor = "text-teal-600 dark:text-teal-400";
                }
              }

              return (
                <Card
                  key={card.id}
                  role="button"
                  tabIndex={0}
                  aria-selected={isSelected}
                  onClick={() => handleSelectCard(card.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleSelectCard(card.id);
                    }
                  }}
                  className={`relative rounded-2xl border hover:shadow-md  dark:hover:shadow-lg transition-all duration-200 overflow-hidden cursor-pointer p-4 md:p-5 flex flex-col justify-between ${cardStyle}`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <Title level={4} className={titleColor}>
                        {card.description}
                      </Title>

                      {isSelected ? (
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-white ${card.accentColor === "purple"
                            ? "bg-purple-600 shadow-lg shadow-purple-600/70"
                            : card.accentColor === "blue"
                              ? "bg-blue-500 shadow-lg shadow-blue-600/70"
                              : "bg-teal-500 shadow-lg shadow-teal-600/70"
                            }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>
                      ) : (
                        <ChevronRight className="w-4 h-4 text-neutral-300 dark:text-neutral-600 shrink-0 mt-1" />
                      )}
                    </div>

                    {isSelected && (
                      <div className="flex items-center gap-2 opacity-50">
                        <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${iconStyle}`}>
                          <IconComp className="w-3.5 h-3.5" />
                        </div>
                        <Text size="xs" className="font-medium">
                          {card.title}
                        </Text>
                      </div>
                    )}

                    {card.helperNote && isSelected && (
                      <div className="p-3 rounded-lg bg-blue-500/10 border border-sky-500/20 text-xs text-sky-700 dark:text-sky-300 italic">
                        {card.helperNote}
                      </div>
                    )}
                  </div>

                </Card>
              );
            })}
          </div>
          <hr />
          <div className="h-5"></div>

          {/* SIDEBAR FOOTER CARD */}
          <div className="rounded-2xl p-4 bg-blue-500/5 border border-sky-500/20 dark:bg-blue-950/10 flex items-start gap-3 mt-4">
            <div className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-900/50 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
              <HelpCircle className="w-4 h-4" />
            </div>
            <div className="space-y-1">
              <Text size="xs" weight="medium" variant="info" display="block">
                Not sure?
              </Text>
              <Text size="xs" color="neutral-500" display="block">
                Select the option that best describes your request. The MIPS team will route it appropriately.
              </Text>
            </div>
          </div>
        </div>

        {/* RIGHT CONTENT PANEL */}
        <div className="flex-1 w-full min-w-0">
          {selectedType === null ? (
            /* DEFAULT EMPTY STATE */
            <Empty
              heading="Select a Request Type"
              message="Choose one of the request types from the left to begin your access request."
              icon={MousePointerClick}
            />
          ) : isSuccess ? (
            /* SUCCESS STATE */
            <Card className="px-6 py-8">
              <SuccessState
                onClose={handleDoneAfterSubmit}
                ticketId={ticketId}
                isEvalLicense={selectedType === "eval"}
              />
            </Card>
          ) : (
            /* SELECTED FORM PANEL */
            <Card className="relative pt-6 p-4 md:pt-8 md:p-6 flex flex-col gap-6">
              {/* Submitting as — condensed chip pinned top-right */}
              <div className="absolute -top-3 right-3 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-card border border-brand-primary/50 dark:border-brand-primary/30 shadow-sm">
                <div className="w-4 h-4 rounded-full bg-brand-primary/10 dark:bg-brand-primary/90 text-brand-primary dark:text-white flex items-center justify-center shrink-0">
                  <User className="w-2.5 h-2.5" />
                </div>
                <Text size="xs" color="neutral-500" className="dark:text-neutral-400 leading-none">Submitting as</Text>
                <Text size="xs" weight="semibold" color="neutral-600">{userEmail}</Text>
              </div>

              {/* Company Name & Website (Required for Eval and Prospective, not Site ID) */}
              {selectedType !== "site_id" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="Company/Institution Name"
                    required
                    type="text"
                    value={formState.companyInstitutionName}
                    onChange={(e) => updateFormState("companyInstitutionName", e.target.value)}
                    placeholder="Enter company or institution name"
                  />

                  <Input
                    label="Company/Institution Website"
                    required
                    type="text"
                    value={formState.companyInstitutionWebsite}
                    onChange={(e) => updateFormState("companyInstitutionWebsite", e.target.value)}
                    placeholder="www.example.com"
                    error={websiteError}
                  />
                </div>
              )}

              {/* FORM CONTENT BASED ON SELECTION */}

              {/* FORM 1: Eval License Requester */}
              {selectedType === "eval" && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <Title level={4}>
                      What are you looking to do?
                    </Title>
                    <Text size="xs" color="neutral-500">
                      Select the option that best describes your request.
                    </Text>
                  </div>

                  <div className="rounded-xl border border-orange-200 dark:border-orange-900/40 bg-orange-50/20 dark:bg-orange-950/10 p-5 space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-900/50 text-orange-600 flex items-center justify-center shrink-0 mt-0.5">
                        <FlaskConical className="w-4 h-4" />
                      </div>
                      <div className="space-y-0.5">
                        <Heading level={4}>
                          Evaluate a MIPS product
                        </Heading>
                        <Text size="xs" color="neutral-500">
                          I&apos;d like to request access to evaluate a MIPS ASIP or MetaWare product.
                        </Text>
                      </div>
                    </div>

                    <div className="space-y-4 pl-0 md:pl-11">
                      <FormItem label="Please select the product from the list" required>
                        <Select
                          placeholder="Select a product"
                          value={formState.product}
                          onValueChange={(val) => updateFormState("product", val)}
                          options={productsList.map((prod) => ({
                            value: prod,
                            label: prod,
                          }))}
                        />
                      </FormItem>

                      <AccessTextarea
                        label="Additional comments:"
                        required
                        value={formState.evaluateDescription}
                        onChange={(val: string) => updateFormState("evaluateDescription", val)}
                        placeholder="e.g. I'm interested in evaluating the MIPS 17200 core for an automotive SoC project..."
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* FORM 2: Site ID Request */}
              {selectedType === "site_id" && (
                <div className="space-y-4">
                  <FormItem
                    label="Site ID (optional)"
                  >
                    <Input
                      placeholder="e.g. 0123"
                      value={formState.siteId}
                      onChange={(e) => updateFormState("siteId", e.target.value)}
                    />
                  </FormItem>

                  <AccessTextarea
                    label="Describe your access request"
                    required
                    value={formState.accessDescription}
                    onChange={(val: string) => updateFormState("accessDescription", val)}
                    placeholder="Please describe what you are trying to access and why. Include any relevant context such as your project, team, or who referred you..."
                    minHeight="140px"
                  />
                </div>
              )}

              {/* FORM 3: Generic Prospective Customer */}
              {selectedType === "prospective" && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <Heading level={4}>
                      What are you looking to do?
                    </Heading>
                  </div>

                  <div className="rounded-xl border border-orange-200 dark:border-orange-900/40 bg-orange-50/20 dark:bg-orange-950/10 p-5 space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-900/50 text-orange-600 flex items-center justify-center shrink-0 mt-0.5">
                        <MessageSquare className="w-4 h-4" />
                      </div>
                      <div className="space-y-0.5">
                        <Heading level={4}>
                          Something else
                        </Heading>
                        <Text size="xs" color="neutral-500">
                          I have a different access need, I&apos;ll describe it and the MIPS team will follow up.
                        </Text>
                      </div>
                    </div>

                    <div className="pl-0 md:pl-11">
                      <AccessTextarea
                        label="Describe your access request"
                        required
                        value={formState.otherDescription}
                        onChange={(val: string) => updateFormState("otherDescription", val)}
                        placeholder="Please describe what you are trying to access and why. Include any relevant context such as your project, team, or who referred you..."
                        minHeight="140px"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* BUTTONS & FOOTER DISCLAIMER */}
              <div className="pt-4 border-t border-neutral-100 dark:border-neutral-100 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <Button
                    variant="ghost"
                    size="lg"
                    onClick={handleBack}
                    disabled={isSubmitting}
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back
                  </Button>

                  <Button
                    size="lg"
                    disabled={disableSubmit}
                    onClick={handleSubmit}
                    isLoading={isSubmitting}
                    icon={Send}
                  >
                    Submit Request
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
