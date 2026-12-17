'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Lock } from 'lucide-react';
import {
  UNTITLED_CONFIG_NAME,
  useConfiguratorHeader,
} from '@/components/configurator/header/ConfiguratorHeaderContext';
import { configuratorEmbedConfigUrl, configuratorProjectConfigUrl } from '@/utils/configurator/urls';
import { useToast } from '@/components/ui';
import {
  createNewConfig,
  duplicateConfiguration,
  updateConfiguration,
} from '@/utils/configurator/api';
import { SaveAsConfigurationDialog } from '@/components/configurator/dialog/SaveAsConfigurationDialog';
import { DvSubmissionTab } from '@/components/configurator/dv/DvSubmissionTab';
import { PpaAnalyticsTab } from '@/components/configurator/ppa/PpaAnalyticsTab';
import { ConfiguratorPanelSkeleton } from '@/components/configurator/ConfiguratorSkeleton';
import { usePpaApi } from '@/hooks/configurator/usePpaApi';
import { hasCachedIpdbAccount } from '@/utils/configurator/ppa/acquireIpdbToken';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';
import { isConfiguratorUnauthorizedError, postStarling } from '@/utils/configurator/embedAuth';
import type { ConfiguratorReadOnlyReason } from '@/utils/configurator/ownership';

export type StudioTabId = 'ip-config' | 'ppa' | 'atlas' | 'dv';

const TABS: { id: StudioTabId; label: string }[] = [
  { id: 'ip-config', label: 'IP Config Editor' },
  { id: 'ppa', label: 'PPA Analytics' },
  { id: 'atlas', label: 'Atlas Explorer' },
  { id: 'dv', label: 'DV Submission' },
];

function studioTabFromSearchParam(value: string | null): StudioTabId {
  if (value === 'ppa' || value === 'atlas' || value === 'dv' || value === 'ip-config') {
    return value;
  }
  return 'ip-config';
}

function lockedTabMessage(unsaved: boolean, hasErrors: boolean): string | null {
  if (unsaved) return 'Save config to access this feature';
  if (hasErrors) return 'Fix errors in the IP Config Editor to access this feature';
  return null;
}

type ConfiguratorStudioWorkspaceProps = {
  projectId: string;
  /** Persisted config UUID when on saved route; `null` on `/new`. */
  configId: string | null;
  /** Opaque API `ipId` — used when creating a draft. */
  ipId: string;
  /** Local form registry key (`I8500`, …) for form review / DV tabs. */
  formId: string;
  tabsLocked?: boolean;
  /** Saved config is frozen (not a draft, or viewer is not the author). */
  readOnlyReason?: ConfiguratorReadOnlyReason | null;
  /** Server configuration name (for the Save as… dialog default). */
  sourceConfigurationName?: string | null;
  /** Saved configuration from GET /api/configurator/configurations/{id}. */
  studioConfiguration?: ConfigurationRead | null;
  /** IP Config Editor only: no studio tabs, PPA/DV, or Save as…. */
  embedMode?: boolean;
  children: React.ReactNode;
};

/**
 * Shared studio shell: Figma-style tab row (underline active tab; lock icons when `tabsLocked`)
 * and content area. Does not include the draft/saved badge.
 */
export function ConfiguratorStudioWorkspace({
  projectId,
  configId,
  ipId,
  formId,
  tabsLocked = false,
  readOnlyReason = null,
  sourceConfigurationName = null,
  studioConfiguration = null,
  embedMode = false,
  children,
}: ConfiguratorStudioWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();
  const {
    config,
    registerSaveHandler,
    runPersistPrepare,
    formHasUnsavedChanges,
    formHasValidationErrors,
    runAfterConfigurationPersist,
    requestScrollToSection,
  } = useConfiguratorHeader();
  const [saveAsDialogOpen, setSaveAsDialogOpen] = useState(false);
  const { authorize: authorizePpaAccess } = usePpaApi();
  const isReadOnly = readOnlyReason !== null;

  /** Draft or saved: warn on leave / show banner whenever the form is dirty. */
  const studioHasUnsavedChanges = Boolean(formHasUnsavedChanges);
  const otherTabsLocked = !isReadOnly && (tabsLocked || studioHasUnsavedChanges);
  const requestedTab = studioTabFromSearchParam(searchParams.get('tab'));
  const activeTab =
    requestedTab !== 'ip-config' && (otherTabsLocked || (!isReadOnly && formHasValidationErrors))
      ? 'ip-config'
      : requestedTab;

  useEffect(() => {
    if (!studioHasUnsavedChanges) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [studioHasUnsavedChanges]);

  const runSave = useCallback(async () => {
    if (tabsLocked) {
      const prep = await runPersistPrepare();
      if (!prep.ok) {
        showToast('Fix form errors before saving.', 'error');
        if (embedMode) postStarling('save-failed', { message: 'Fix form errors before saving.' });
        return;
      }
      const name = (config.title?.trim() ? config.title : UNTITLED_CONFIG_NAME).trim();
      try {
        const created = await createNewConfig({
          projectId,
          name,
          ipId,
          releaseIpVersion: 0,
          configData: prep.configData,
        });
        showToast(`Configuration saved: ${name}`, 'success');
        if (embedMode) {
          postStarling('saved', { configId: created.configurationId });
          router.replace(configuratorEmbedConfigUrl(created.configurationId));
        } else {
          router.replace(configuratorProjectConfigUrl(projectId, created.configurationId));
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to save configuration';
        showToast(message, 'error');
        if (embedMode) {
          postStarling('save-failed', { message });
          if (isConfiguratorUnauthorizedError(err)) postStarling('unauthorized');
        }
      }
      return;
    }

    if (!configId) {
      showToast('Missing configuration id.', 'error');
      postStarling('save-failed', { message: 'Missing configuration id.' });
      return;
    }

    if (isReadOnly) {
      if (!embedMode) {
        setSaveAsDialogOpen(true);
        return;
      }
      showToast('You cannot edit this configuration.', 'error');
      postStarling('save-failed', { message: 'You cannot edit this configuration.' });
      return;
    }

    const prep = await runPersistPrepare();
    if (!prep.ok) {
      showToast('Fix form errors before updating.', 'error');
      postStarling('save-failed', { message: 'Fix form errors before updating.' });
      return;
    }
    const name = (config.title?.trim() ? config.title : UNTITLED_CONFIG_NAME).trim();
    try {
      const body: { name: string; configData?: Record<string, unknown> } = { name };
      if (prep.hasFormPayload) body.configData = prep.configData;
      await updateConfiguration(configId, body);
      runAfterConfigurationPersist();
      showToast('Configuration updated.', 'success');
      postStarling('saved', { configId });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to update configuration';
      showToast(message, 'error');
      postStarling('save-failed', { message });
      if (isConfiguratorUnauthorizedError(err)) postStarling('unauthorized');
    }
  }, [
    tabsLocked,
    runPersistPrepare,
    config.title,
    projectId,
    ipId,
    router,
    showToast,
    configId,
    runAfterConfigurationPersist,
    embedMode,
    isReadOnly,
  ]);

  const handleSaveAs = useCallback(
    async ({ targetProjectId, name }: { targetProjectId: string; name: string }) => {
      /* istanbul ignore next */
      if (!configId) {
        showToast('Missing configuration id.', 'error');
        throw new Error('Missing configuration id');
      }
      const prep = await runPersistPrepare();
      if (!prep.ok) {
        showToast('Fix form errors before saving as...', 'error');
        throw new Error('Form validation failed');
      }
      try {
        const created = await duplicateConfiguration(configId, { targetProjectId });
        const body: { name: string; configData?: Record<string, unknown> } = { name };
        if (prep.hasFormPayload) body.configData = prep.configData;
        await updateConfiguration(created.configurationId, body);
        runAfterConfigurationPersist();
        showToast(`Saved as: ${name}`, 'success');
        router.replace(
          configuratorProjectConfigUrl(created.projectId, created.configurationId, requestedTab)
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to save as...';
        showToast(message, 'error');
        throw err instanceof Error ? err : new Error(message);
      }
    },
    [
      configId,
      runPersistPrepare,
      runAfterConfigurationPersist,
      requestedTab,
      showToast,
      router,
    ]
  );

  useEffect(() => {
    registerSaveHandler(runSave);
    return () => {
      registerSaveHandler(null);
    };
  }, [registerSaveHandler, runSave]);

  /* istanbul ignore next */
  const handleEditConfigSection = useCallback(
    (sectionIndex: number) => {
      if (configId) {
        router.replace(configuratorProjectConfigUrl(projectId, configId));
      }
      requestAnimationFrame(() => {
        requestScrollToSection(sectionIndex);
      });
    },
    [configId, projectId, router, requestScrollToSection]
  );

  const trySetActiveTab = async (next: StudioTabId) => {
    if (next === activeTab) return;

    if (activeTab === 'ip-config' && next !== 'ip-config' && !isReadOnly) {
      const prep = await runPersistPrepare();
      if (!prep.ok) return;
    }

    if (!configId) return;
    router.replace(configuratorProjectConfigUrl(projectId, configId, next));
  };

  const showReadOnlyBanner = Boolean(configId && isReadOnly);
  const readOnlyBannerText =
    readOnlyReason === 'not-draft'
      ? `This configuration has been submitted for Design Verification and can't be edited. Save a new copy to make changes.`
      : "You cannot edit a configuration you don't own. Save a copy to make changes.";
  const embedReadOnlyBannerText =
    readOnlyReason === 'not-draft'
      ? `This configuration has been submitted for Design Verification and can't be edited.`
      : "You cannot edit a configuration you don't own.";

  if (embedMode) {
    return (
      <div className="flex flex-col gap-6">
        {showReadOnlyBanner ? (
          <div
            className="rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-950 dark:border-sky-500/60 dark:bg-sky-400/20 dark:text-sky-100"
            role="status"
          >
            {embedReadOnlyBannerText}
          </div>
        ) : null}
        <div className="min-w-0">{children}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {showReadOnlyBanner ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-950 dark:border-sky-500/60 dark:bg-sky-400/20 dark:text-sky-100"
          role="status"
        >
          <p className="m-0 min-w-0">{readOnlyBannerText}</p>
          <button
            type="button"
            className="shrink-0 underline decoration-sky-700 underline-offset-2 hover:opacity-80 dark:decoration-sky-200"
            onClick={() => setSaveAsDialogOpen(true)}
          >
            Save as...
          </button>
        </div>
      ) : null}

      {configId && isReadOnly ? (
        <SaveAsConfigurationDialog
          open={saveAsDialogOpen}
          onClose={() => setSaveAsDialogOpen(false)}
          defaultProjectId={projectId}
          defaultLogoId={studioConfiguration?.logoId}
          sourceConfigurationName={sourceConfigurationName ?? UNTITLED_CONFIG_NAME}
          onSaveAs={handleSaveAs}
        />
      ) : null}

      <div
        className="flex flex-wrap gap-8 border-b border-border"
        role="tablist"
        aria-label="Configurator studio"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const isFeatureTab = tab.id !== 'ip-config';
          const lockedByUnsaved = otherTabsLocked && isFeatureTab;
          const lockedByErrors = !isReadOnly && formHasValidationErrors && isFeatureTab;
          const locked = lockedByUnsaved || lockedByErrors;
          const lockTooltip = lockedTabMessage(lockedByUnsaved, lockedByErrors);
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-disabled={locked}
              aria-label={lockTooltip ? `${tab.label}. ${lockTooltip}` : undefined}
              tabIndex={locked ? -1 : 0}
              onClick={() => {
                if (locked) return;
                // Popup must start in this click, before trySetActiveTab awaits persist.
                if (tab.id === 'ppa' && !hasCachedIpdbAccount()) {
                  void authorizePpaAccess();
                }
                void trySetActiveTab(tab.id);
              }}
              className={[
                // Unlocked tabs: same underline + hover pattern as `Tabs` variant="underline" (tickets page).
                'relative inline-flex items-center gap-1.5 pb-3 text-sm font-semibold transition-colors whitespace-nowrap -mb-[1px] border-b-2',
                locked
                  ? 'cursor-not-allowed border-transparent text-muted-foreground'
                  : isActive
                    ? 'border-brand-primary text-brand-primary'
                    : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground',
              ].join(' ')}
            >
              {tab.label}
              {lockTooltip ? (
                <span className="group/lock relative inline-flex">
                  <Lock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-1/2 top-full z-[100] mt-2 hidden w-max max-w-[16rem] -translate-x-1/2 rounded-lg bg-neutral-800 px-3 py-1.5 text-center text-xs font-bold whitespace-normal text-white shadow-xl group-hover/lock:block dark:bg-neutral-100 dark:text-neutral-900"
                  >
                    {lockTooltip}
                  </span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="min-w-0" role="tabpanel">
        <div className={activeTab === 'ip-config' ? undefined : 'hidden'} aria-hidden={activeTab !== 'ip-config'}>
          {children}
        </div>

        {activeTab === 'ppa' ? (
          ipId && studioConfiguration ? (
            <PpaAnalyticsTab
              ipId={ipId}
              studioConfigId={configId ?? ''}
              isActive
              configData={studioConfiguration.configData ?? null}
              configUpdatedAt={studioConfiguration.updatedAt}
              configStatus={studioConfiguration.status}
            />
          ) : (
            <ConfiguratorPanelSkeleton label="Loading PPA analytics" />
          )
        ) : null}

        {activeTab === 'dv' && studioConfiguration ? (
          <DvSubmissionTab
            ipId={ipId}
            formId={formId}
            studioConfiguration={studioConfiguration}
            isActive={activeTab === 'dv'}
            onEditConfigSection={isReadOnly ? undefined : handleEditConfigSection}
          />
        ) : null}

        {activeTab === 'atlas' ? (
          <p className="rounded-xl border border-dashed border-border bg-muted/80 px-4 py-10 text-center text-sm text-muted-foreground">
            This section is not available yet.
          </p>
        ) : null}
      </div>
    </div>
  );
}
