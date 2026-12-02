'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import FormRenderer from '@/components/formConfigurator/FormRenderer';
import VisualConfiguratorPage from '@/components/visualConfigurator/SocConfigurator';
import { PageContent } from '@/components/layout/PageContent';
import {
  getFormIdFromIpId,
  hasFormConfiguratorModule,
  isSupportedConfigurator,
} from '@/utils/configurator/ipSocLookup';
import {
  readConfiguratorProjectTitleFromSession,
  rememberConfiguratorProjectInSession,
} from '@/utils/configurator/projectSession';
import {
  UNTITLED_CONFIG_NAME,
  useConfiguratorHeader,
} from '@/components/configurator/header/ConfiguratorHeaderContext';
import { configuratorProjectPath } from '@/utils/configurator/urls';
import { ConfiguratorStudioWorkspace } from '@/components/configurator/ConfiguratorStudioWorkspace';
import { ConfiguratorStudioSkeleton } from '@/components/configurator/ConfiguratorSkeleton';
import { fetchConfiguratorProjectDetail, fetchIpAccess } from '@/utils/configurator/api';

type NewConfigPageState =
  | { status: 'loading' }
  | { status: 'missing-ip'; projectName: string }
  | { status: 'not-found' }
  | { status: 'ready'; projectName: string; formId: string; ipId: string };

export function ConfiguratorNewConfigPageClient({
  projectId,
  serverProjectName,
  ipId: routeIpId,
  initialConfigName,
}: {
  projectId: string;
  serverProjectName: string | null;
  /** Opaque `ipId` from `?id=` query param. */
  ipId: string | undefined;
  initialConfigName?: string | undefined;
}) {
  const { setHeader } = useConfiguratorHeader();
  const [pageState, setPageState] = useState<NewConfigPageState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setPageState({ status: 'loading' });

      try {
        const projectName = await getProjectName(projectId, serverProjectName);
        if (cancelled) return;

        const opaqueIpId = routeIpId?.trim() ?? '';
        if (!opaqueIpId) {
          setPageState({ status: 'missing-ip', projectName });
          return;
        }

        const formId = await getAllowedFormId(opaqueIpId);
        if (cancelled) return;

        setPageState(
          formId
            ? { status: 'ready', projectName, formId, ipId: opaqueIpId }
            : { status: 'not-found' }
        );
      } catch {
        if (!cancelled) notFound();
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [projectId, serverProjectName, routeIpId]);

  useEffect(() => {
    const projectName =
      pageState.status === 'missing-ip' || pageState.status === 'ready'
        ? pageState.projectName : null;
    if (!projectName) return;

    const title = initialConfigName?.trim() || UNTITLED_CONFIG_NAME;

    setHeader({
      title,
      breadcrumbs: [
        { label: 'Dev Tools', href: '/customerportal' },
        { label: 'Config Studio', href: '/configurator' },
        { label: projectName, href: configuratorProjectPath(projectId) },
        { label: title },
      ],
      createConfigHref: null,
      studioSavedConfiguration: null,
    });
  }, [pageState, projectId, initialConfigName, setHeader]);

  if (pageState.status === 'loading') {
    return (
      <PageContent className="py-4 md:py-8">
        <ConfiguratorStudioSkeleton />
      </PageContent>
    );
  }

  if (pageState.status === 'missing-ip') {
    return (
      <PageContent className="px-4 py-4 md:px-8 md:py-8">
        <div className="max-w-lg space-y-4">
          <p className="text-sm text-neutral-500">
            No IP/SoC was specified. Open the project hub and start again from{' '}
            <span className="font-medium text-neutral-800">Create New Config</span>.
          </p>
          <Link
            href={configuratorProjectPath(projectId)}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-brand-primary bg-white px-4 text-base font-semibold text-brand-primary shadow-sm transition-all duration-200 hover:bg-brand-primary/5"
          >
            Back to project
          </Link>
        </div>
      </PageContent>
    );
  }

  if (pageState.status === 'not-found') {
    notFound();
  }

  const { projectName, formId, ipId: opaqueIpId } = pageState;

  return (
    <PageContent className="py-4 md:py-8">
      <ConfiguratorStudioWorkspace
        projectId={projectId}
        configId={null} 
        ipId={opaqueIpId}
        formId={formId}
        tabsLocked
      >
        {hasFormConfiguratorModule(formId) ? (
          <FormRenderer
            formId={formId}
            draftIpId={opaqueIpId}
            configuratorSession={{ isNewUnsaved: true }}
            draftProjectName={projectName}
          />
        ) : (
          <VisualConfiguratorPage />
        )}
      </ConfiguratorStudioWorkspace>
    </PageContent>
  );
}

// TODO: does this function exist elsewhere? Could be useful elsewhere.
async function getProjectName(
  projectId: string,
  serverProjectName: string | null
): Promise<string> {
  if (serverProjectName !== null) return serverProjectName;

  const fromSession = readConfiguratorProjectTitleFromSession(projectId);
  if (fromSession) return fromSession;

  const data = await fetchConfiguratorProjectDetail(projectId);
  rememberConfiguratorProjectInSession(data.project.projectId, data.project.name);
  return data.project.name;
}

//TODO: Could be useful elsewhere.
async function getAllowedFormId(ipId: string): Promise<string | null> {
  const formId = getFormIdFromIpId(ipId);
  if (!formId || !isSupportedConfigurator(formId)) return null;

  const access = await fetchIpAccess();
  const hasAccess = access.allowedIpTypes.some((entry) => entry.ipId === ipId);
  return hasAccess ? formId : null;
}
