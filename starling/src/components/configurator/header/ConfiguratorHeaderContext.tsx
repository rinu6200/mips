'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { mergeConfig } from './configuratorHeaderDefaults';
import type {
  ConfiguratorBreadcrumb,
  ConfiguratorHeaderConfig,
  ConfiguratorPersistPrepareFn,
  ConfiguratorPersistPrepareResult,
  ConfiguratorSaveHandler,
  ConfiguratorScrollToSectionFn,
} from '@/types/configurator/configStudio/configuratorHeaderTypes';

export type {
  ConfiguratorBreadcrumb,
  ConfiguratorHeaderConfig,
  ConfiguratorPersistPrepareFn,
  ConfiguratorPersistPrepareResult,
  ConfiguratorSaveHandler,
  ConfiguratorScrollToSectionFn,
} from '@/types/configurator/configStudio/configuratorHeaderTypes';
export { UNTITLED_CONFIG_NAME } from './configuratorHeaderDefaults';

type ConfiguratorHeaderContextValue = {
  config: ConfiguratorHeaderConfig;
  setHeader: (patch: Partial<ConfiguratorHeaderConfig>) => void;
  resetHeader: () => void;
  /** Register the active Save action (e.g. from ConfiguratorStudioWorkspace). */
  registerSaveHandler: (handler: ConfiguratorSaveHandler | null) => void;
  invokeSave: () => Promise<void>;
  /**
   * FormRenderer registers a handler that validates visible fields and returns exporter `buildConfig` JSON.
   * When absent (e.g. visual-only studio), persist flow uses an empty object.
   */
  registerPersistPrepare: (fn: ConfiguratorPersistPrepareFn | null) => void;
  runPersistPrepare: () => Promise<ConfiguratorPersistPrepareResult>;
  /** True when the IP config form has unsaved edits (react-hook-form dirty). */
  formHasUnsavedChanges: boolean;
  setFormHasUnsavedChanges: (dirty: boolean) => void;
  /** True when visible IP config fields have react-hook-form validation errors. */
  formHasValidationErrors: boolean;
  setFormHasValidationErrors: (hasErrors: boolean) => void;
  /** FormRenderer registers a callback to clear dirty state after a successful PATCH. */
  registerAfterConfigurationPersist: (fn: (() => void) | null) => void;
  /** Invokes the callback registered via `registerAfterConfigurationPersist` (e.g. after PATCH). */
  runAfterConfigurationPersist: () => void;
  /** FormRenderer registers scroll + highlight for a section index (review page Edit). */
  registerScrollToSection: (fn: ConfiguratorScrollToSectionFn | null) => void;
  requestScrollToSection: (sectionIndex: number) => void;
};

const ConfiguratorHeaderContext = createContext<ConfiguratorHeaderContextValue | null>(null);

function searchParamsWithoutTab(searchParams: URLSearchParams): string {
  const next = new URLSearchParams(searchParams.toString());
  next.delete('tab');
  return next.toString();
}

export function ConfiguratorHeaderProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [override, setOverride] = useState<Partial<ConfiguratorHeaderConfig> | null>(null);
  const [formHasUnsavedChanges, setFormHasUnsavedChanges] = useState(false);
  const [formHasValidationErrors, setFormHasValidationErrors] = useState(false);
  const saveHandlerRef = useRef<ConfiguratorSaveHandler | null>(null);
  const persistPrepareRef = useRef<ConfiguratorPersistPrepareFn | null>(null);
  const afterConfigurationPersistRef = useRef<(() => void) | null>(null);
  const scrollToSectionRef = useRef<ConfiguratorScrollToSectionFn | null>(null);
  const pendingScrollToSectionRef = useRef<number | null>(null);
  const routeSearch = searchParamsWithoutTab(searchParams);

  // Layout effect so page-level useEffects can set the header after this reset.
  useLayoutEffect(() => {
    setOverride(null);
    setFormHasUnsavedChanges(false);
    setFormHasValidationErrors(false);
  }, [pathname, routeSearch]);

  const config = useMemo(
    () => mergeConfig(pathname, searchParams, override),
    [pathname, searchParams, override]
  );

  const setHeader = useCallback((patch: Partial<ConfiguratorHeaderConfig>) => {
    setOverride((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetHeader = useCallback(() => {
    setOverride(null);
  }, []);

  const registerSaveHandler = useCallback((handler: ConfiguratorSaveHandler | null) => {
    saveHandlerRef.current = handler;
  }, []);

  const invokeSave = useCallback(async () => {
    await saveHandlerRef.current?.();
  }, []);

  const registerPersistPrepare = useCallback((fn: ConfiguratorPersistPrepareFn | null) => {
    persistPrepareRef.current = fn;
  }, []);

  const runPersistPrepare = useCallback(async (): Promise<ConfiguratorPersistPrepareResult> => {
    const fn = persistPrepareRef.current;
    if (!fn) return { ok: true, configData: {}, hasFormPayload: false };
    const result = await fn();
    return {
      ...result,
      hasFormPayload: result.hasFormPayload !== undefined ? result.hasFormPayload : true,
    };
  }, []);

  const registerAfterConfigurationPersist = useCallback((fn: (() => void) | null) => {
    afterConfigurationPersistRef.current = fn;
  }, []);

  const runAfterConfigurationPersist = useCallback(() => {
    afterConfigurationPersistRef.current?.();
  }, []);

  const registerScrollToSection = useCallback((fn: ConfiguratorScrollToSectionFn | null) => {
    scrollToSectionRef.current = fn;
    if (fn && pendingScrollToSectionRef.current !== null) {
      const sectionIndex = pendingScrollToSectionRef.current;
      pendingScrollToSectionRef.current = null;
      fn(sectionIndex);
    }
  }, []);

  const requestScrollToSection = useCallback((sectionIndex: number) => {
    if (scrollToSectionRef.current) {
      scrollToSectionRef.current(sectionIndex);
      return;
    }
    pendingScrollToSectionRef.current = sectionIndex;
  }, []);

  const value = useMemo(
    () => ({
      config,
      setHeader,
      resetHeader,
      registerSaveHandler,
      invokeSave,
      registerPersistPrepare,
      runPersistPrepare,
      formHasUnsavedChanges,
      setFormHasUnsavedChanges,
      formHasValidationErrors,
      setFormHasValidationErrors,
      registerAfterConfigurationPersist,
      runAfterConfigurationPersist,
      registerScrollToSection,
      requestScrollToSection,
    }),
    [
      config,
      setHeader,
      resetHeader,
      registerSaveHandler,
      invokeSave,
      registerPersistPrepare,
      runPersistPrepare,
      formHasUnsavedChanges,
      setFormHasUnsavedChanges,
      formHasValidationErrors,
      setFormHasValidationErrors,
      registerAfterConfigurationPersist,
      runAfterConfigurationPersist,
      registerScrollToSection,
      requestScrollToSection,
    ]
  );

  return (
    <ConfiguratorHeaderContext.Provider value={value}>
      {children}
    </ConfiguratorHeaderContext.Provider>
  );
}

export function useConfiguratorHeader() {
  const ctx = useContext(ConfiguratorHeaderContext);
  if (!ctx) {
    throw new Error('useConfiguratorHeader must be used within ConfiguratorHeaderProvider');
  }
  return ctx;
}
