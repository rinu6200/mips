'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import FormRenderer from '@/components/formConfigurator/FormRenderer';
import { Badge } from '@/components/ui';
import { CreateNewConfigDialog } from '@/components/configurator/dialog/CreateNewConfigDialog';
import {
  UNTITLED_CONFIG_NAME,
  useConfiguratorHeader,
} from '@/components/configurator/header/ConfiguratorHeaderContext';
import { ConfiguratorStudioWorkspace } from '@/components/configurator/ConfiguratorStudioWorkspace';
import { ConfiguratorStudioSkeleton } from '@/components/configurator/ConfiguratorSkeleton';
import { fetchConfiguratorProjectDetail, fetchIpAccess } from '@/utils/configurator/api';
import { ipGrantedByAnyLogo } from '@/utils/configurator/logoAccess';
import { configuratorEmbedNewConfigUrl } from '@/utils/configurator/urls';
import {
  getFormIdFromIpId,
  getIpSocBadgeFromIpId,
  hasFormConfiguratorModule,
} from '@/utils/configurator/ipSocLookup';
import {
  isConfiguratorUnauthorizedError,
  postStarling,
} from '@/utils/configurator/embedAuth';
import { useConfiguratorAuthRevision } from '@/utils/configurator/useConfiguratorAuthRevision';

type DraftState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; formId: string; projectName: string };

export function EmbedNewConfigClient({
  projectId,
  ipId,
  initialConfigName,
}: {
  projectId: string;
  /** Opaque IP id, for example `ip2401`. */
  ipId: string;
  initialConfigName: string;
}) {
  if (!projectId || !ipId) {
    return <EmbedCreateConfigGate />;
  }

  return (
    <EmbedNewConfigEditor
      projectId={projectId}
      ipId={ipId}
      initialConfigName={initialConfigName}
    />
  );
}

function EmbedCreateConfigGate() {
  const router = useRouter();

  return (
    <CreateNewConfigDialog
      open
      dismissible={false}
      formIpsOnly
      allowCreateProject
      defaultProjectId={null}
      onClose={() => {}}
      onCreate={({ projectId, ipId, name }) => {
        router.push(configuratorEmbedNewConfigUrl(projectId, ipId, { name }));
      }}
    />
  );
}

function EmbedNewConfigEditor({
  projectId,
  ipId,
  initialConfigName,
}: {
  projectId: string;
  ipId: string;
  initialConfigName: string;
}) {
  const { setHeader, invokeSave, formHasUnsavedChanges } = useConfiguratorHeader();
  const authRevision = useConfiguratorAuthRevision();
  const readyKeyRef = useRef<string | null>(null);
  const [draft, setDraft] = useState<DraftState>({ status: 'loading' });
  const title = initialConfigName.trim() || UNTITLED_CONFIG_NAME;
  const readyKey = `${projectId}:${ipId}`;

  useEffect(() => {
    setHeader({ title, createConfigHref: null });
  }, [setHeader, title]);

  useEffect(() => {
    if (formHasUnsavedChanges) postStarling('dirty');
  }, [formHasUnsavedChanges]);

  useEffect(() => {
    if (readyKeyRef.current === readyKey) return;

    let cancelled = false;

    async function load() {
      setDraft({ status: 'loading' });

      const formId = getFormIdFromIpId(ipId);
      if (!formId || !hasFormConfiguratorModule(formId)) {
        setDraft({
          status: 'error',
          message: 'This IP type is not supported in the embedded editor.',
        });
        return;
      }

      try {
        const [access, project] = await Promise.all([
          fetchIpAccess(),
          fetchConfiguratorProjectDetail(projectId),
        ]);
        if (cancelled) return;

        const hasAccess = ipGrantedByAnyLogo(access, ipId);
        if (!hasAccess) {
          setDraft({ status: 'error', message: 'You do not have access to this IP type.' });
          return;
        }

        readyKeyRef.current = readyKey;
        setDraft({ status: 'ready', formId, projectName: project.project.name });
      } catch (err: unknown) {
        if (cancelled) return;
        if (isConfiguratorUnauthorizedError(err)) {
          postStarling('unauthorized');
        }
        setDraft({
          status: 'error',
          message: err instanceof Error ? err.message : 'Failed to start a new configuration',
        });
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [ipId, projectId, authRevision, readyKey]);

  if (draft.status === 'error') {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm font-medium text-red-800">
        {draft.message}
      </div>
    );
  }

  const ready = draft.status === 'ready';
  const ipBadge = getIpSocBadgeFromIpId(ipId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-background px-4 py-3 md:px-8">
        <div className="flex min-w-0 flex-nowrap items-center gap-2 basis-full md:basis-auto md:flex-1">
          <h1 className="min-w-0 truncate text-2xl font-bold leading-8 text-foreground">{title}</h1>
          <Badge variant={ipBadge.variant} size="sm" className="shrink-0">
            {ipBadge.label}
          </Badge>
        </div>
        {ready ? (
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border border-brand-primary bg-brand-primary px-4 text-base font-semibold text-white shadow-sm transition-all duration-200 hover:opacity-90"
              onClick={() => {
                void invokeSave();
              }}
            >
              Save
            </button>
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-8 md:py-6">
        {ready ? (
          <ConfiguratorStudioWorkspace
            embedMode
            tabsLocked
            projectId={projectId}
            configId={null}
            ipId={ipId}
            formId={draft.formId}
          >
            <FormRenderer
              formId={draft.formId}
              draftIpId={ipId}
              configuratorSession={{ isNewUnsaved: true }}
              draftProjectName={draft.projectName}
            />
          </ConfiguratorStudioWorkspace>
        ) : (
          <ConfiguratorStudioSkeleton />
        )}
      </div>
    </div>
  );
}
