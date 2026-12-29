/* eslint-disable react/no-unescaped-entities */
"use client";


import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useForm, FormProvider, useWatch, useFormState } from "react-hook-form";
import { usePathname } from "next/navigation";
import { Disclosure } from "@headlessui/react";
import { AlertTriangle, ChevronDown, MessageCircle } from "lucide-react";

import FormSection from "./FormSection";
import DownloadDropdown from "./DownloadDropdown";
import ChatBot, { useChatBotState } from "../ChatBot";

import { API_ENDPOINTS } from "@/config/api";
import { formRegistry, getFormModule } from "@/utils/configurator/ipSocLookup";
import { getCalculatedValue } from "@/data/formConfigurator/formCalculationsRegistry";
import { linkedVectorFieldUpdates } from "@/data/formConfigurator/S8200/s8200_linkedFields";
import { getDynamicOptions, getDynamicDependsOn } from "@/data/formConfigurator/formDynamicOptionsRegistry";
import { evaluateShowIf } from "@/utils/formConfigurator/formLogic";
import {
  CROSS_FIELD_VALIDATOR_KEYS,
  fieldHasBlockingValidationError,
  questionFailsCustomValidators,
  visibleQuestionsForValues,
} from "@/utils/formConfigurator/formValidationState";
import { SectionSchema } from "@/types/configurator/formConfigurator/sectionSchema";
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import {
  ATLAS_GET_FORM_CONTEXT_MESSAGE,
  isAllowedEmbedParentOrigin,
  postStarling,
} from '@/utils/configurator/embedAuth';
import { FormConfiguratorPersistedSkeleton } from "@/components/formConfigurator/FormConfiguratorPersistedSkeleton";
import {
  buildExportContextForDraft,
  buildExportContextFromConfiguration,
} from "@/utils/formConfigurator/exportContext";
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';

/** Stable fallback so `visibleTopSections` / effects do not depend on a fresh `{}` each render when watch is empty. */
const EMPTY_WATCHED_VALUES: Record<string, unknown> = {};

/** Wait for a burst of keystrokes to settle before posting the live config to the embed host. */
const EMBED_LIVE_CONFIG_DEBOUNCE_MS = 300;

function configRecordFromBuilt(built: unknown): Record<string, unknown> {
  if (built !== null && typeof built === "object" && !Array.isArray(built)) {
    return built as Record<string, unknown>;
  }
  return { value: built };
}

/** Place section top at ~25% viewport height (upper-center focus area). */
const SECTION_SCROLL_VIEWPORT_OFFSET = 0.25;
const SECTION_SCROLL_MAX_ATTEMPTS = 12;

function scrollSectionToTopCenter(el: HTMLElement) {
  const rect = el.getBoundingClientRect();
  const targetTop = window.innerHeight * SECTION_SCROLL_VIEWPORT_OFFSET;
  const nextScrollTop = window.scrollY + rect.top - targetTop;
  window.scrollTo({ top: Math.max(0, nextScrollTop), behavior: 'smooth' });
}

function buildFormDefaults(secs: any[]) {
  const d: Record<string, any> = {};
  secs.forEach((sec) =>
    sec.questions.forEach((q: any) => {
      if (q.defaultValue !== undefined) d[q.id] = q.defaultValue;
    })
  );
  return d;
}

function flattenFormQuestions(sec: any): any[] {
  const here = sec.questions ?? [];
  const kids = (sec.subsections ?? []).flatMap(flattenFormQuestions);
  return [...here, ...kids];
}

function flattenFormSections(secs: any[]): any[] {
  return secs.flatMap((s) => [s, ...(s.subsections ? flattenFormSections(s.subsections) : [])]);
}

function visibleFieldIdsForValues(
  flatSections: SectionSchema[],
  live: Record<string, unknown>
): string[] {
  return flatSections
    .filter((s) => evaluateShowIf(s.showIf, live))
    .flatMap((s) =>
      flattenFormQuestions(s)
        .filter((q) => evaluateShowIf(q.showIf, live))
        .map((q) => q.id)
    );
}

/** When set on studio “new config” routes, Save uses POST /api/configurator/configurations with exporter `buildConfig` JSON. */
export type FormRendererConfiguratorSession = {
  isNewUnsaved: boolean;
};

export default function FormRenderer({
  formId,
  draftIpId,
  configuratorSession,
  isPersistedDataLoading,
  persistedFormValues,
  studioConfiguration,
  draftProjectName,
  readOnly = false,
}: {
  formId: string;
  draftIpId?: string;
  configuratorSession?: FormRendererConfiguratorSession | null;
  /** When true, show skeleton instead of the IP config form (saved config GET in flight). */
  isPersistedDataLoading?: boolean;
  /** Merged defaults + `configData` from GET configuration; applied via `reset` when load completes. */
  persistedFormValues?: Record<string, unknown> | null;
  studioConfiguration?: ConfigurationRead | null;
  draftProjectName?: string;
  /** Frozen editor: fields cannot be changed. */
  readOnly?: boolean;
}) {
  const isEmbed = usePathname().startsWith('/embed/');
  const formDefinition = formRegistry[formId].form;
  const formExporter = formRegistry[formId].exporter;
  const sections = formDefinition.sections;

  const {
    registerPersistPrepare,
    invokeSave,
    registerAfterConfigurationPersist,
    setFormHasUnsavedChanges,
    setFormHasValidationErrors,
    registerScrollToSection,
    config: headerConfig,
  } = useConfiguratorHeader();

  const exporterContext = useMemo(
    () =>
      studioConfiguration
        ? buildExportContextFromConfiguration(
            studioConfiguration,
            formId,
            formDefinition,
            headerConfig.title
          )
        : buildExportContextForDraft(
            draftIpId?.trim() ?? '',
            formId,
            formDefinition,
            draftProjectName ?? '',
            headerConfig.title
          ),
    [formId, draftIpId, formDefinition, studioConfiguration, draftProjectName, headerConfig.title]
  );

  const defaultValues = useMemo(() => buildFormDefaults(sections), [sections]);

  const methods = useForm({
    mode: "onBlur",
    defaultValues: defaultValues,
  });

  const { trigger, control, setValue, watch, reset, clearErrors } = methods;
  const { isDirty, errors } = useFormState({ control });
  const canPersist = Boolean(configuratorSession?.isNewUnsaved || isDirty);
  const rawWatchValues = useWatch({ control });
  const values: Record<string, unknown> =
    rawWatchValues && typeof rawWatchValues === "object" && !Array.isArray(rawWatchValues)
      ? (rawWatchValues as Record<string, unknown>)
      : EMPTY_WATCHED_VALUES;

  // Active highlighted subsection (sidebar + disclosure chrome)
  const [activeSection, setActiveSection] = useState(0);
  const [pendingScrollIndex, setPendingScrollIndex] = useState<number | null>(null);
  const [showChat, setShowChat] = useState(false);

  const sectionRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (isPersistedDataLoading || !persistedFormValues) return;
    reset(formExporter.decodePersistedFormValues(persistedFormValues), {
      keepDirty: false,
      keepDefaultValues: false,
    });
  }, [isPersistedDataLoading, persistedFormValues, reset, formExporter]);

  // Open chat by default on desktop
  useEffect(() => {
    if (isEmbed) return;
    const isDesktop = window.innerWidth >= 1024;
    if (isDesktop) {
      setShowChat(true);
    }
  }, [isEmbed]);

  // Create getter functions that return fresh values when called
  const getFormContext = () => {
    const currentValues = watch();

    // Build a lookup of question id → static options from the form schema
    const questionOptionsMap: Record<string, string[]> = {};
    for (const sec of sections) {
      for (const q of sec.questions) {
        if (q.options) questionOptionsMap[q.id] = q.options;
      }
    }

    return {
      formId: formId,
      formName: formDefinition.name,
      sections: sections.map((sec: any) => ({
        id: sec.id,
        title: sec.title,
        description: sec.description,
        showIf: sec.showIf,
        questions: sec.questions.map((q: any) => {
          const dynamicOpts = getDynamicOptions(formId, q.id, currentValues as Record<string, unknown>);
          const dynamicDeps = getDynamicDependsOn(formId, q.id);

          // For dynamic fields, compute all possible option sets by
          // varying each controlling field through its possible values
          let allDynamicOptions: Record<string, string[]> | undefined;
          if (dynamicOpts != null && dynamicDeps) {
            allDynamicOptions = {};
            // Currently supports single controlling field
            const controlId = dynamicDeps[0];
            const controlOptions = questionOptionsMap[controlId] ?? [];
            for (const val of controlOptions) {
              const simulated = { ...currentValues, [controlId]: val };
              const opts = getDynamicOptions(formId, q.id, simulated as Record<string, unknown>);
              if (opts) allDynamicOptions[val] = opts;
            }
          }

          return {
            id: q.id,
            label: q.label,
            type: q.type,
            helpText: q.helpText,
            infoText: q.infoText,
            options: dynamicOpts ?? q.options,
            isDynamic: dynamicOpts != null,
            dynamicDependsOn: dynamicDeps,
            allDynamicOptions,
            showIf: q.showIf,
            visibilityMode: q.visibilityMode,
            placeholder: q.placeholder,
            dependsOn: q.dependsOn,
          };
        }),
      })),
    };
  };

  const getFormData = () => watch();

  const postEmbedFormContextRef = useRef<() => void>(() => {});
  postEmbedFormContextRef.current = () => {
    const configId = studioConfiguration?.configurationId;
    postStarling('form-context', {
      ...(configId ? { configId } : {}),
      formContext: getFormContext(),
      formData: getFormData(),
    });
  };

  useEffect(() => {
    if (!isEmbed) return;
    function onMessage(event: MessageEvent) {
      if (!isAllowedEmbedParentOrigin(event.origin)) return;
      const data = event.data as { type?: unknown } | null;
      if (!data || data.type !== ATLAS_GET_FORM_CONTEXT_MESSAGE) return;
      postEmbedFormContextRef.current();
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isEmbed]);

  useEffect(() => {
    if (!isEmbed || isPersistedDataLoading) return;
    postEmbedFormContextRef.current();
  }, [isEmbed, isPersistedDataLoading, persistedFormValues]);

  // Shared chat state for both desktop and mobile instances
  const sharedChatState = useChatBotState(
    undefined,
    API_ENDPOINTS.CHAT_CONFIGURATOR(formId),
    getFormContext,
    getFormData
  );

  const flatSections = useMemo(() => flattenFormSections(sections), [sections]);

  const persistButtonLabel =
    headerConfig.saveActionButtonText ??
    `${headerConfig.saveActionLabel ?? 'Save'} Configuration`;

  useEffect(() => {
    if (!configuratorSession || readOnly) {
      setFormHasUnsavedChanges(false);
      return () => setFormHasUnsavedChanges(false);
    }
    setFormHasUnsavedChanges(isDirty);
    return () => setFormHasUnsavedChanges(false);
  }, [isDirty, configuratorSession, readOnly, setFormHasUnsavedChanges]);

  const visibleQuestions = useMemo(
    () => visibleQuestionsForValues(flatSections, values, flattenFormQuestions),
    [flatSections, values]
  );

  const hasVisibleValidationErrors = useMemo(() => {
    return visibleQuestions.some((q) => {
      if (questionFailsCustomValidators(q, values)) return true;
      const custom = q.validation?.customValidate;
      const passingCustomKeys = custom
        ? Array.isArray(custom)
          ? custom
          : [custom]
        : [];
      return fieldHasBlockingValidationError(errors, q.id, passingCustomKeys);
    });
  }, [visibleQuestions, values, errors]);

  const crossFieldIds = useMemo(
    () => [
      ...new Set(
        visibleQuestions
          .filter((q) => {
            const custom = q.validation?.customValidate;
            if (!custom) return false;
            const keys = Array.isArray(custom) ? custom : [custom];
            return keys.some((key) => CROSS_FIELD_VALIDATOR_KEYS.has(key));
          })
          .map((q) => q.id)
      ),
    ],
    [visibleQuestions]
  );

  const crossFieldValuesKey = useMemo(
    () => crossFieldIds.map((id) => `${id}:${String(values[id] ?? '')}`).join('|'),
    [crossFieldIds, values]
  );

  useEffect(() => {
    if (!configuratorSession || readOnly || crossFieldIds.length === 0) return;
    for (const id of crossFieldIds) {
      const q = visibleQuestions.find((qq) => qq.id === id);
      if (q && !questionFailsCustomValidators(q, values)) clearErrors(id);
    }
    void trigger(crossFieldIds);
  }, [configuratorSession, readOnly, crossFieldIds, crossFieldValuesKey, trigger, clearErrors, visibleQuestions, values]);

  useEffect(() => {
    if (!configuratorSession || readOnly) {
      setFormHasValidationErrors(false);
      return () => setFormHasValidationErrors(false);
    }
    setFormHasValidationErrors(hasVisibleValidationErrors);
    return () => setFormHasValidationErrors(false);
  }, [
    hasVisibleValidationErrors,
    configuratorSession,
    readOnly,
    setFormHasValidationErrors,
  ]);

  const prepareNewConfigPersist = useCallback(async () => {
    const live = watch() as Record<string, unknown>;
    if (!readOnly) {
      const visibleFieldIds = visibleFieldIdsForValues(flatSections, live);
      const ok = await trigger(visibleFieldIds);
      if (!ok) return { ok: false, configData: {}, formValues: {} };
    }
    const configData = configRecordFromBuilt(formExporter.buildConfig(live, exporterContext));
    return { ok: true, configData, formValues: live };
  }, [flatSections, trigger, watch, formExporter, exporterContext, readOnly]);

  const prepareNewConfigPersistRef = useRef(prepareNewConfigPersist);
  prepareNewConfigPersistRef.current = prepareNewConfigPersist;

  const lastPostedConfigRef = useRef<string | null>(null);
  const watchedValuesKey = isEmbed ? JSON.stringify(values) : "";

  useEffect(() => {
    if (!isEmbed || isPersistedDataLoading) return;
    const timer = window.setTimeout(() => {
      const live = watch() as Record<string, unknown>;
      const configData = configRecordFromBuilt(formExporter.buildConfig(live, exporterContext));
      const configId = studioConfiguration?.configurationId;
      const signature = JSON.stringify({ configId: configId ?? null, configData });
      if (signature === lastPostedConfigRef.current) return;
      lastPostedConfigRef.current = signature;
      postStarling('config', configId ? { configId, configData } : { configData });
    }, EMBED_LIVE_CONFIG_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [
    isEmbed,
    isPersistedDataLoading,
    watchedValuesKey,
    watch,
    formExporter,
    exporterContext,
    studioConfiguration?.configurationId,
  ]);

  useEffect(() => {
    if (!configuratorSession) {
      registerPersistPrepare(null);
      return () => registerPersistPrepare(null);
    }
    registerPersistPrepare(() => prepareNewConfigPersistRef.current());
    return () => registerPersistPrepare(null);
  }, [configuratorSession, registerPersistPrepare]);

  useEffect(() => {
    const isSavedStudio = Boolean(configuratorSession && !configuratorSession.isNewUnsaved);
    if (!isSavedStudio) {
      registerAfterConfigurationPersist(null);
      return () => registerAfterConfigurationPersist(null);
    }
    registerAfterConfigurationPersist(() => {
      reset(watch());
    });
    return () => registerAfterConfigurationPersist(null);
  }, [configuratorSession, registerAfterConfigurationPersist, reset, watch]);

  const scrollTo = useCallback((idx: number) => {
    setActiveSection(idx);
    setPendingScrollIndex(idx);
  }, []);

  useEffect(() => {
    registerScrollToSection(scrollTo);
    return () => registerScrollToSection(null);
  }, [registerScrollToSection, scrollTo]);

  const visibleTopSections = useMemo(
    () => sections.map((sec: SectionSchema, idx: number) => ({ sec, idx }))
      .filter(({ sec }: { sec: SectionSchema; idx: number }) => evaluateShowIf(sec.showIf, values)),
    [sections, values]
  );

  useEffect(() => {
    if (pendingScrollIndex === null) return;

    let attempts = 0;
    let frameId = 0;

    const tryScroll = () => {
      const el = sectionRefs.current[pendingScrollIndex];
      if (el) {
        scrollSectionToTopCenter(el);
        setPendingScrollIndex(null);
        return;
      }

      attempts += 1;
      if (attempts >= SECTION_SCROLL_MAX_ATTEMPTS) {
        setPendingScrollIndex(null);
        return;
      }

      frameId = requestAnimationFrame(tryScroll);
    };

    frameId = requestAnimationFrame(tryScroll);
    return () => cancelAnimationFrame(frameId);
  }, [pendingScrollIndex]);

  const prevVisibilityRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    const prev = prevVisibilityRef.current;

    for (const sec of flatSections) {
      const isVisible = evaluateShowIf(sec.showIf, values);
      const wasVisible = prev[sec.id] ?? true;

      if (wasVisible && !isVisible) {
        for (const q of flattenFormQuestions(sec)) {
          if (q.defaultValue !== undefined) {
            const current = methods.getValues(q.id);

            if (current !== q.defaultValue) {
              setValue(q.id, q.defaultValue, {
                shouldValidate: false,
                shouldDirty: false,
                shouldTouch: false,
              });
            }
          }
        }
      }

      prev[sec.id] = isVisible;
    }
  }, [flatSections, values, setValue, methods]);

  // Sync calculated fields into form state via separate calculations registry; only runs for questions in this form
  useEffect(() => {
    for (const sec of flatSections) {
      for (const q of flattenFormQuestions(sec)) {
        if (q.type === "calculated" && q.dependsOn?.length) {
          const value = getCalculatedValue(formId, q.id, values as Record<string, unknown>);
          if (value !== undefined) {
            const current = methods.getValues(q.id);
            if (current != value) {
              setValue(q.id, value, { shouldValidate: false, shouldDirty: false, shouldTouch: false });
            }
          }
        }
      }
    }
  }, [formId, flatSections, values, setValue, methods]);

  const linkedVectorPrevious = useRef<Record<string, unknown> | null>(null);
  useEffect(() => {
    const updates = linkedVectorFieldUpdates(formId, linkedVectorPrevious.current, values);
    linkedVectorPrevious.current = {
      vlen_width: values.vlen_width,
      dlen_width: values.dlen_width,
    };
    if (!updates) return;
    for (const [fieldId, value] of Object.entries(updates)) {
      setValue(fieldId, value, { shouldValidate: false, shouldDirty: false, shouldTouch: false });
    }
  }, [formId, values, setValue]);

  const showPersistedSkeleton = Boolean(isPersistedDataLoading);

  return (
    <FormProvider {...methods}>
      <div className="bg-transparent text-foreground">

        <div className="w-full min-w-0 transition-all">



          {/* ---------------- GRID LAYOUT ---------------- */}
          {showPersistedSkeleton ? (
            <FormConfiguratorPersistedSkeleton />
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-12 gap-8 transition-all">

            {/* ---------------- LEFT COLUMN (SECTION NAV + DOWNLOAD) ---------------- */}
            <aside
              className={`
                hidden
                md:block
                md:col-span-1
                lg:col-span-3
              `}
            >
              {/* Sticky wrapper that maintains grid layout */}
              <div className="sticky top-6 flex flex-col items-start text-left space-y-6">

                {/* Sidebar Panel */}
                <div
                  className="
                    bg-card
                    rounded-2xl
                    shadow-md
                    border border-border
                    ring-2 ring-black/5 dark:ring-white/10
                    p-4 
                    w-full
                  "
                >
                  <h2 className="text-md font-semibold mb-2 text-foreground">
                    Sections
                  </h2>

                  <div className="text-sm flex flex-col gap-2">
                    {visibleTopSections.map(({ sec, idx }: { sec: SectionSchema; idx: number }) => (
                      <button
                        key={sec.id}
                        onClick={() => scrollTo(idx)}
                        className={`
                          w-full text-left px-2 py-1 rounded-lg transition font-medium
                          ${activeSection === idx
                            ? "bg-brand-primary/10 text-brand-primary shadow-sm"
                            : "text-muted-foreground hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-200"
                          }
                        `}
                      >
                        {sec.title}
                      </button>
                    ))}

                    <hr className="my-2 border-border" />

                    <div className="w-full min-w-0 pt-1 [&>div]:block [&>div]:w-full [&_button]:w-full [&_button]:justify-center [&_button]:text-sm [&_button]:py-2.5">
                      <DownloadDropdown
                        formData={values}
                        exporter={formExporter}
                        exportContext={exporterContext}
                      />
                    </div>
                  </div>
                </div>

              </div>
            </aside>

            {/* ---------------- MAIN CONTENT ---------------- */}
            <main
              className={`
                col-span-1
                md:col-span-2
                ${isEmbed ? 'lg:col-span-9' : 'lg:col-span-5'}
              `}
            >
              {configuratorSession && !readOnly && !showPersistedSkeleton && (isDirty || hasVisibleValidationErrors) ? (
                <div className="sticky top-6 z-10 mb-6 space-y-3">
                  {isDirty ? (
                    <div
                      className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-amber-400 bg-amber-100 px-3 py-1.5 text-md font-semibold leading-snug text-amber-900 shadow-sm dark:border-yellow-400/60 dark:bg-yellow-300/25 dark:text-yellow-100"
                      role="status"
                      aria-live="polite"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <AlertTriangle
                          className="h-4 w-4 shrink-0 text-amber-700 dark:text-yellow-500"
                          aria-hidden
                        />
                        <span>You have unsaved changes</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void invokeSave()}
                        className="shrink-0 rounded border-0 bg-transparent p-0 text-sm font-semibold text-amber-900 underline decoration-amber-800 underline-offset-2 hover:text-amber-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-800 dark:text-yellow-100 dark:decoration-yellow-400 dark:hover:text-yellow-50 dark:focus-visible:outline-yellow-400"
                      >
                        Save
                      </button>
                    </div>
                  ) : null}
                  {hasVisibleValidationErrors ? (
                    <div
                      className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-red-400 bg-red-100 px-3 py-1.5 text-md font-semibold leading-snug text-red-900 shadow-sm dark:border-red-600 dark:bg-red-950/40 dark:text-red-200"
                      role="alert"
                      aria-live="polite"
                    >
                      <AlertTriangle
                        className="h-4 w-4 shrink-0 text-red-700 dark:text-red-400"
                        aria-hidden
                      />
                      <span>
                        Fix validation errors in the IP Config Editor before opening other tabs.
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="space-y-8">
                {visibleTopSections.map(({ sec, idx }: { sec: SectionSchema; idx: number }) => (
                  <div
                    key={sec.id}
                    ref={(el) => { sectionRefs.current[idx] = el; }}
                  >
                    <Disclosure defaultOpen>
                      {({ open }) => (
                        <div
                          className={`
                            bg-card border rounded-2xl
                            shadow-md hover:shadow-xl
                            transition-all duration-300
                            ${activeSection === idx
                              ? "border-brand-primary ring-2 ring-brand-primary/30"
                              : "border-border ring-1 ring-black/5 dark:ring-white/10"
                            }
                          `}
                        >
                          <Disclosure.Button
                            onClick={() => setActiveSection(idx)}
                            className={`
                              w-full flex justify-between items-center
                              px-4 py-3 text-left transition
                              ${activeSection === idx
                                ? "bg-brand-primary/5"
                                : "hover:bg-neutral-100 dark:hover:bg-neutral-200"
                              }
                            `}
                          >
                            <h3 className="text-lg font-semibold text-foreground">{sec.title}</h3>
                            <ChevronDown
                              className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""
                                }`}
                            />
                          </Disclosure.Button>

                          <Disclosure.Panel
                            className="px-4 pb-4"
                            onClick={() => setActiveSection(idx)}
                            onFocus={() => setActiveSection(idx)}
                          >
                            <FormSection section={sec} formId={formId} readOnly={readOnly} />
                          </Disclosure.Panel>
                        </div>
                      )}
                    </Disclosure>
                  </div>
                ))}
              </div>

              {/* Bottom save: studio routes only (header-integrated save); standalone forms use exports / chat only */}
              {configuratorSession && !readOnly ? (
                <div className="mt-10 border-t border-border pt-6">
                  <div className="flex flex-wrap justify-end gap-3">
                    <button
                      type="button"
                      disabled={!canPersist}
                      aria-disabled={!canPersist}
                      onClick={() => void invokeSave()}
                      className="
                        rounded-lg border border-brand-primary bg-brand-primary px-6 py-3 font-semibold text-white shadow-sm
                        transition hover:opacity-90
                        disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:opacity-40
                      "
                    >
                      {persistButtonLabel}
                    </button>
                  </div>
                </div>
              ) : null}
            </main>

            {/* Reserve chat column on desktop so sidebar + form width stay fixed when chat is closed */}
            {!isEmbed ? (
            <aside className="hidden min-w-0 lg:block lg:col-span-4" aria-hidden={!showChat}>
              {showChat ? (
                <div className="sticky top-6 w-full">
                  <div className="h-[80vh] w-full overflow-hidden bg-card rounded-lg shadow-lg border border-border">
                    <ChatBot
                      apiEndpoint={API_ENDPOINTS.CHAT_CONFIGURATOR(formId)}
                      title="Configuration Assistant"
                      subtitle="Ask about your configuration"
                      placeholder="Ask a question..."
                      onClose={() => setShowChat(false)}
                      chatState={sharedChatState}
                      getFormContext={getFormContext}
                      getFormData={getFormData}
                    />
                  </div>
                </div>
              ) : null}
            </aside>
            ) : null}
          </div>
          )}

          {!showPersistedSkeleton && !isEmbed ? (
            <>
          {/* Chat Toggle Button - hidden on mobile when chat is open */}
          <button
            onClick={() => setShowChat(!showChat)}
            className={`fixed bottom-6 right-6 z-50 px-4 py-3 bg-brand-primary text-white rounded-full shadow-lg hover:opacity-90 transition flex items-center gap-2 ${showChat ? 'lg:flex max-lg:hidden' : 'flex'
              }`}
          >
            <MessageCircle size={20} />
            <span className="hidden sm:inline">{showChat ? 'Hide Chat' : 'Chat'}</span>
          </button>

          {/* MOBILE CHAT OVERLAY */}
          <div className={`lg:hidden fixed inset-0 z-40 transition-opacity duration-200 ${showChat ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}>
            {/* Background overlay */}
            <div className="absolute inset-0 bg-black bg-opacity-50" onClick={() => setShowChat(false)} />
            {/* Chat container */}
            <div className="absolute bottom-0 right-0 w-full h-96 overflow-hidden bg-card shadow-lg rounded-t-lg border-t border-border">
              <ChatBot
                apiEndpoint={API_ENDPOINTS.CHAT_CONFIGURATOR(formId)}
                title="Configuration Assistant"
                subtitle="Ask about your configuration"
                placeholder="Ask a question..."
                onClose={() => setShowChat(false)}
                chatState={sharedChatState}
                getFormContext={getFormContext}
                getFormData={getFormData}
              />
            </div>
          </div>
            </>
          ) : null}
        </div>
      </div>
    </FormProvider>
  );
}
