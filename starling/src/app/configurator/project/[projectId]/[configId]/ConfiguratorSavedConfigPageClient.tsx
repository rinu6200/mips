'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import FormRenderer from '@/components/formConfigurator/FormRenderer';
import VisualConfiguratorPage from '@/components/visualConfigurator/SocConfigurator';
import { readConfiguratorProjectTitleFromSession } from '@/utils/configurator/projectSession';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { configuratorStudioCrumbs } from '@/components/configurator/header/configuratorHeaderDefaults';
import {
  formRegistry,
  hasFormConfiguratorModule,
  getFormIdFromIpId,
} from '@/utils/configurator/ipSocLookup';
import { configuratorProjectPath } from '@/utils/configurator/urls';
import { ConfiguratorStudioWorkspace } from '@/components/configurator/ConfiguratorStudioWorkspace';
import { ConfiguratorStudioSkeleton } from '@/components/configurator/ConfiguratorSkeleton';
import { useConfiguratorViewerEmail } from '@/components/configurator/ConfiguratorViewerContext';
import { getConfiguration } from '@/utils/configurator/api';
import { mergePersistedConfigDataIntoFormValues } from '@/utils/formConfigurator/formValuesFromPersistedConfig';
import { getConfiguratorReadOnlyReason } from '@/utils/configurator/ownership';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';

function resolveFormId(configuration: ConfigurationRead): string | null {
  const ipId = configuration.ipId?.trim();
  if (!ipId) return null;
  return getFormIdFromIpId(ipId);
}
//TODO: Clean up this file and merge it with the new configurator page client
export function ConfiguratorSavedConfigPageClient({
  projectId,
  serverProjectName,
  configId,
}: {
  projectId: string;
  serverProjectName: string | null;
  configId: string;
}) {
  const { setHeader, config: headerConfig } = useConfiguratorHeader();
  const viewerEmail = useConfiguratorViewerEmail();
  const [configuration, setConfiguration] = useState<ConfigurationRead | null>(null);
  const [formId, setFormId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError(null);
      setConfiguration(null);
      setFormId(null);

      const projectLabel =
        serverProjectName ??
        readConfiguratorProjectTitleFromSession(projectId) ??
        'Project';

      setHeader({
        titleLoading: true,
        subtitle: null,
        breadcrumbs: [
          { label: 'Dev Tools', href: '/customerportal' },
          { label: 'Config Studio', href: '/configurator' },
          { label: projectLabel, href: configuratorProjectPath(projectId) },
          { label: '…' },
        ],
        createConfigHref: null,
      });

      try {
        const data = await getConfiguration(configId);
        if (cancelled) return;

        if (data.projectId !== projectId) {
          setLoadError('This configuration does not belong to this project.');
          setHeader({ titleLoading: false, title: 'Not found' });
          setLoading(false);
          return;
        }

        if (!data.ipId) {
          setLoadError('This configuration has no IP type assigned.');
          setHeader({ titleLoading: false, title: data.name });
          setLoading(false);
          return;
        }

        const resolvedFormId = resolveFormId(data);
        if (!resolvedFormId) {
          notFound();
        }

        setConfiguration(data);
        setFormId(resolvedFormId);

        const displayProject =
          projectLabel === 'Project' && data.projectNameSnapshot
            ? data.projectNameSnapshot
            : projectLabel;

        const isReadOnly =
          getConfiguratorReadOnlyReason(data.status, data.authorEmail, viewerEmail) !== null;

        setHeader({
          title: data.name,
          titleLoading: false,
          titleEditable: !isReadOnly,
          subtitle: null,
          logoId: data.logoId,
          breadcrumbs: [
            ...configuratorStudioCrumbs(data.logoId),
            { label: displayProject, href: configuratorProjectPath(projectId) },
            { label: data.name },
          ],
          createConfigHref: null,
          saveActionButtonText: isReadOnly ? 'Save as...' : undefined,
          studioSavedConfiguration: {
            configurationId: data.configurationId,
            status: data.status,
            releaseIpVersion: data.releaseIpVersion ?? 0,
            authorEmail: data.authorEmail,
            authorDisplayName: data.authorDisplayName,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            ipDisplayName: /* istanbul ignore next */ data.ipDisplayName ?? null,
            logoId: data.logoId,
          },
        });
      } catch (err: unknown) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Failed to load configuration';
        setLoadError(message);
        setHeader({ titleLoading: false, title: 'Configuration' });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [configId, projectId, serverProjectName, viewerEmail, setHeader]);

  const mergedFormValues = useMemo(() => {
    if (!configuration || !formId || !hasFormConfiguratorModule(formId)) return null;
    const sections = formRegistry[formId].form.sections;

    return mergePersistedConfigDataIntoFormValues(sections, configuration.configData ?? undefined);
  }, [configuration, formId]);

  if (loadError) {
    return (
      <>
        <div className="max-w-lg space-y-4 rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm font-medium text-red-800">
          {loadError}
        </div>
        <Link
          href={configuratorProjectPath(projectId)}
          className="mt-4 inline-flex h-10 items-center justify-center rounded-lg border border-brand-primary bg-white px-4 text-base font-semibold text-brand-primary"
        >
          Back to project
        </Link>
      </>
    );
  }

  const showInitialSkeleton = loading || !configuration || !formId;

  const readOnlyReason = configuration
    ? getConfiguratorReadOnlyReason(configuration.status, configuration.authorEmail, viewerEmail)
    : null;

  return (
    <ConfiguratorStudioWorkspace
      projectId={projectId}
      configId={configId}
      ipId={configuration?.ipId ?? ''}
      formId={formId ?? 'I8500'}
      readOnlyReason={readOnlyReason}
      sourceConfigurationName={configuration ? headerConfig.title : null}
      studioConfiguration={configuration}
    >
      {showInitialSkeleton ? (
        <ConfiguratorStudioSkeleton />
      ) : formId && hasFormConfiguratorModule(formId) ? (
        <FormRenderer
          formId={formId}
          configuratorSession={{ isNewUnsaved: false }}
          isPersistedDataLoading={false}
          persistedFormValues={mergedFormValues}
          studioConfiguration={configuration}
          readOnly={readOnlyReason !== null}
        />
      ) : (
        <VisualConfiguratorPage />
      )}
    </ConfiguratorStudioWorkspace>
  );
}
