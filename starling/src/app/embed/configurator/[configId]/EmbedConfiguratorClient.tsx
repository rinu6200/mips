'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import FormRenderer from '@/components/formConfigurator/FormRenderer';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { Badge, Tooltip } from '@/components/ui';
import { ConfiguratorConfigActions } from '@/components/configurator/ConfiguratorConfigActions';
import {
  formRegistry,
  hasFormConfiguratorModule,
  getFormIdFromIpId,
  getIpSocBadgeFromIpId,
} from '@/utils/configurator/ipSocLookup';
import { ConfiguratorStudioWorkspace } from '@/components/configurator/ConfiguratorStudioWorkspace';
import { ConfiguratorStudioSkeleton } from '@/components/configurator/ConfiguratorSkeleton';
import { useConfiguratorViewerEmail } from '@/components/configurator/ConfiguratorViewerContext';
import { getConfiguration } from '@/utils/configurator/api';
import { configuratorEmbedConfigUrl, configuratorEmbedNewConfigPath } from '@/utils/configurator/urls';
import {
  isConfiguratorUnauthorizedError,
  postStarling,
} from '@/utils/configurator/embedAuth';
import { useConfiguratorAuthRevision } from '@/utils/configurator/useConfiguratorAuthRevision';
import { mergePersistedConfigDataIntoFormValues } from '@/utils/formConfigurator/formValuesFromPersistedConfig';
import { getConfiguratorReadOnlyReason } from '@/utils/configurator/ownership';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';

export function EmbedConfiguratorClient({ configId }: { configId: string }) {
  const router = useRouter();
  const { setHeader, invokeSave, formHasUnsavedChanges } = useConfiguratorHeader();
  const viewerEmail = useConfiguratorViewerEmail();
  const authRevision = useConfiguratorAuthRevision();
  const loadedConfigIdRef = useRef<string | null>(null);
  const [configuration, setConfiguration] = useState<ConfigurationRead | null>(null);
  const [formId, setFormId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saveAsOpen, setSaveAsOpen] = useState(false);

  useEffect(() => {
    // A new token for the same email should retry a failed load, not remount a form that already loaded.
    if (loadedConfigIdRef.current === configId) return;

    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError(null);
      setConfiguration(null);
      setFormId(null);

      try {
        const data = await getConfiguration(configId);
        if (cancelled) return;

        if (!data.ipId) {
          setLoadError('This configuration has no IP type assigned.');
          return;
        }

        const resolvedFormId = getFormIdFromIpId(data.ipId.trim());
        if (!resolvedFormId || !hasFormConfiguratorModule(resolvedFormId)) {
          setLoadError('This IP type is not supported in the embedded editor.');
          return;
        }

        loadedConfigIdRef.current = configId;
        setConfiguration(data);
        setFormId(resolvedFormId);
        setHeader({ title: data.name, createConfigHref: null });
        postStarling('ready', {
          configId: data.configurationId,
          name: data.name,
          readOnly:
            getConfiguratorReadOnlyReason(data.status, data.authorEmail, viewerEmail) !== null,
        });
      } catch (err: unknown) {
        if (cancelled) return;
        if (isConfiguratorUnauthorizedError(err)) {
          postStarling('unauthorized');
          setLoadError('Not authorized to view this configuration.');
          return;
        }
        setLoadError(err instanceof Error ? err.message : 'Failed to load configuration');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [configId, setHeader, viewerEmail, authRevision]);

  useEffect(() => {
    if (formHasUnsavedChanges) postStarling('dirty', { configId });
  }, [formHasUnsavedChanges, configId]);

  const mergedFormValues = useMemo(() => {
    if (!configuration || !formId) return null;
    return mergePersistedConfigDataIntoFormValues(
      formRegistry[formId].form.sections,
      configuration.configData ?? undefined
    );
  }, [configuration, formId]);

  const readOnlyReason = configuration
    ? getConfiguratorReadOnlyReason(configuration.status, configuration.authorEmail, viewerEmail)
    : null;
  const isReadOnly = readOnlyReason !== null;
  const ipBadge = configuration?.ipId ? getIpSocBadgeFromIpId(configuration.ipId) : null;

  if (loadError) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm font-medium text-red-800">
        {loadError}
      </div>
    );
  }

  const showSkeleton = loading || !configuration || !formId;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-background px-4 py-3 md:px-8">
        <div className="flex min-w-0 flex-nowrap items-center gap-2 basis-full md:basis-auto md:flex-1">
          <h1 className="min-w-0 truncate text-2xl font-bold leading-8 text-foreground">
            {configuration?.name ?? 'Configuration'}
          </h1>
          {ipBadge ? (
            <Badge variant={ipBadge.variant} size="sm" className="shrink-0">
              {configuration?.ipDisplayName?.trim() || ipBadge.label}
            </Badge>
          ) : null}
          {configuration ? (
            <Tooltip content="More actions" position="bottom" wrapperClassName="inline-flex shrink-0">
              <ConfiguratorConfigActions
                includeActions={['createNew', 'saveAs', 'rename', 'details', 'delete']}
                context={{
                  projectId: configuration.projectId,
                  projectDisplayName: configuration.projectNameSnapshot ?? null,
                  configurationId: configuration.configurationId,
                  configurationName: configuration.name,
                  logoId: configuration.logoId,
                  ipDisplayName: configuration.ipDisplayName ?? null,
                  configurationStatus: configuration.status,
                  authorEmail: configuration.authorEmail,
                  authorDisplayName: configuration.authorDisplayName,
                  configurationCreatedAt: configuration.createdAt,
                  configurationUpdatedAt: configuration.updatedAt,
                }}
                onConfigurationRenamed={(renamedId, name) => {
                  setConfiguration((prev) => (prev ? { ...prev, name } : prev));
                  setHeader({ title: name, createConfigHref: null });
                  postStarling('saved', { configId: renamedId, name });
                  if (formHasUnsavedChanges) postStarling('dirty', { configId: renamedId });
                }}
                onConfigurationSavedAs={(created) => {
                  router.replace(configuratorEmbedConfigUrl(created.configurationId));
                }}
                onConfigurationDeleted={(deletedId) => {
                  postStarling('deleted', { configId: deletedId });
                  router.replace(configuratorEmbedNewConfigPath());
                }}
                saveAsOpen={saveAsOpen}
                onSaveAsOpenChange={setSaveAsOpen}
              />
            </Tooltip>
          ) : null}
        </div>
        {!showSkeleton ? (
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-brand-primary bg-card px-4 text-base font-semibold text-brand-primary shadow-sm transition-all duration-200 hover:bg-brand-primary/5"
              onClick={() => setSaveAsOpen(true)}
            >
              Save as...
            </button>
            {!isReadOnly ? (
              <button
                type="button"
                className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border border-brand-primary bg-brand-primary px-4 text-base font-semibold text-white shadow-sm transition-all duration-200 hover:opacity-90"
                onClick={() => {
                  void invokeSave();
                }}
              >
                Save
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-8 md:py-6">
        <ConfiguratorStudioWorkspace
          embedMode
          projectId={configuration?.projectId ?? ''}
          configId={configId}
          ipId={configuration?.ipId ?? ''}
          formId={formId ?? ''}
          readOnlyReason={readOnlyReason}
          studioConfiguration={configuration}
        >
          {showSkeleton ? (
            <ConfiguratorStudioSkeleton />
          ) : formId ? (
            <fieldset disabled={isReadOnly} className="min-w-0 border-0 p-0">
              <FormRenderer
                formId={formId}
                configuratorSession={{ isNewUnsaved: false }}
                isPersistedDataLoading={false}
                persistedFormValues={mergedFormValues}
                studioConfiguration={configuration}
                readOnly={isReadOnly}
              />
            </fieldset>
          ) : null}
        </ConfiguratorStudioWorkspace>
      </div>
    </div>
  );
}
