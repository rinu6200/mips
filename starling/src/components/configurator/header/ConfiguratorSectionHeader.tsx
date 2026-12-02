'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Eye, Folder } from 'lucide-react';
import { UNTITLED_CONFIG_NAME, useConfiguratorHeader } from './ConfiguratorHeaderContext';
import { CreateNewConfigDialog } from '@/components/configurator/dialog/CreateNewConfigDialog';
import { ConfiguratorEditableTitle } from '@/components/configurator/header/ConfiguratorEditableTitle';
import { OpenProjectConfigsDialog } from '@/components/configurator/dialog/OpenProjectConfigsDialog';
import {
  readConfiguratorProjectTitleFromSession,
  rememberConfiguratorProjectInSession,
} from '@/utils/configurator/projectSession';
import {
  isStudioConfiguratorRoute,
  parseConfiguratorRoute,
  projectIdForStudioRoute,
  projectIdFromConfiguratorRoute,
  savedProjectConfigFromRoute,
} from '@/utils/configurator/route';
import {
  configuratorNewConfigPath,
  configuratorProjectConfigUrl,
  configuratorProjectPath,
} from '@/utils/configurator/urls';
import { ConfiguratorConfigActions } from '@/components/configurator/ConfiguratorConfigActions';
import type { ConfiguratorOpenAnotherConfigProps } from '@/components/configurator/ConfiguratorConfigActions';
import { CreateProjectDialog, type CreateProjectPayload } from '@/components/configurator/dialog/CreateProjectDialog';
import { ConfiguratorSkeletonBar } from '@/components/configurator/ConfiguratorSkeleton';
import { API_ENDPOINTS } from '@/config/api';
import { http } from '@/lib/http';
import type { ProjectRead } from '@/types/configurator/configuratorApiSchemas';
import { Badge, Button, useToast } from '@/components/ui';
import { Tooltip } from '@/components/ui/Tooltip/Tooltip';
import { updateConfiguration } from '@/utils/configurator/api';

const primaryHeaderActionClass =
  'inline-flex h-10 items-center justify-center rounded-lg border border-brand-primary bg-brand-primary px-4 text-base font-semibold text-white shadow-sm transition-all duration-200 hover:opacity-90 active:scale-[0.98]';

const outlineHeaderActionClass =
  'inline-flex h-10 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-brand-primary bg-card px-4 text-base font-semibold text-brand-primary shadow-sm transition-all duration-200 hover:bg-brand-primary/5 active:scale-[0.98]';

export function ConfiguratorSectionHeader() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { config, setHeader, invokeSave, formHasUnsavedChanges } = useConfiguratorHeader();
  const { showToast } = useToast();
  const {
    title,
    subtitle,
    titleEditable,
    breadcrumbs,
    createConfigHref,
    createConfigLabel = 'Create New Config',
    createConfigDisabled = false,
    createConfigDisabledReason = null,
    showSaveAction,
    saveActionLabel = 'Save',
    saveActionButtonText = null,
    titleLoading = false,
    showPreviewOnlyBadge = false,
    previewOnlyTooltip = null,
  } = config;

  const [createConfigOpen, setCreateConfigOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [projectConfigsOpen, setProjectConfigsOpen] = useState(false);
  /** Headless `Dialog` injects focus sentinels that can mismatch SSR vs client — mount after hydrate. */
  const [configDialogsReady, setConfigDialogsReady] = useState(false);
  useEffect(() => {
    setConfigDialogsReady(true);
  }, []);

  const route = useMemo(() => parseConfiguratorRoute(pathname), [pathname]);
  const defaultProjectIdForDialog = projectIdFromConfiguratorRoute(route);
  const isConfiguratorHub = route.kind === 'hub';
  const isProjectNewPath = route.kind === 'projectNew';
  const savedProjectConfig = savedProjectConfigFromRoute(route);
  const projectIdForStudio = projectIdForStudioRoute(route);

  const projectDisplayName =
    (projectIdForStudio ? readConfiguratorProjectTitleFromSession(projectIdForStudio) : null) ??
    'Project';

  /** Saved configs: require dirty form before PATCH. Save as... stays enabled. */
  const persistSaveDisabled =
    route.kind === 'projectSaved' && !formHasUnsavedChanges && !saveActionButtonText;

  const configActionContext = useMemo(() => {
    if (!projectIdForStudio) return null;
    const urlConfigId = savedProjectConfig?.configId ?? null;
    const studio = config.studioSavedConfiguration;
    const meta =
      studio && urlConfigId && studio.configurationId === urlConfigId ? studio : null;
    return {
      projectId: projectIdForStudio,
      projectDisplayName: projectDisplayName,
      configurationId: urlConfigId,
      configurationName: title.trim() || 'Untitled Config',
      ipDisplayName: meta?.ipDisplayName ?? null,
      configurationStatus: meta?.status ?? null,
      authorEmail: meta?.authorEmail ?? null,
      authorDisplayName: meta?.authorDisplayName ?? null,
      configurationCreatedAt: meta?.createdAt ?? null,
      configurationUpdatedAt: meta?.updatedAt ?? null,
    };
  }, [
    projectIdForStudio,
    projectDisplayName,
    savedProjectConfig,
    title,
    config.studioSavedConfiguration,
  ]);

  const openAnotherConfigProps = useMemo((): ConfiguratorOpenAnotherConfigProps | null => {
    if (!projectIdForStudio) return null;
    return {
      projectId: projectIdForStudio,
      projectName: projectDisplayName,
      draftIpDisplay: null,
      isNewConfigRoute: isProjectNewPath,
      currentConfigId: savedProjectConfig?.configId ?? null,
      currentTitle: title,
    };
  }, [
    projectIdForStudio,
    projectDisplayName,
    isProjectNewPath,
    savedProjectConfig,
    title,
  ]);

  const applyStudioTitleToHeader = useCallback(
    (name: string) => {
      if (isStudioConfiguratorRoute(route)) {
        const crumbs = [...breadcrumbs];
        if (crumbs.length > 0) {
          crumbs[crumbs.length - 1] = { ...crumbs[crumbs.length - 1], label: name };
        }
        setHeader({ title: name, breadcrumbs: crumbs });
      } else {
        setHeader({ title: name });
      }
    },
    [route, breadcrumbs, setHeader]
  );

  const commitConfigTitle = useCallback(
    (next: string) => {
      const trimmed = next.trim() || UNTITLED_CONFIG_NAME;
      const current = title.trim() || UNTITLED_CONFIG_NAME;
      if (trimmed === current) return;

      const previousTitle = title;
      applyStudioTitleToHeader(trimmed);

      const configId = savedProjectConfig?.configId;
      if (!configId) return;

      void (async () => {
        try {
          await updateConfiguration(configId, { name: trimmed });
          showToast('Configuration renamed.', 'success');
        } catch (err: unknown) {
          applyStudioTitleToHeader(previousTitle);
          const message = err instanceof Error ? err.message : 'Failed to rename configuration';
          showToast(message, 'error');
        }
      })();
    },
    [title, savedProjectConfig, applyStudioTitleToHeader, showToast]
  );

  const studioTrailingActions =
    projectIdForStudio ? (
      <div className="inline-flex shrink-0 items-center gap-1">
        <Tooltip content="Open" position="bottom" wrapperClassName="inline-flex shrink-0">
          <button
            type="button"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-neutral-100 hover:text-brand-primary dark:hover:bg-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
            aria-label="Open"
            onClick={() => setProjectConfigsOpen(true)}
          >
            <Folder className="h-4 w-4" aria-hidden />
          </button>
        </Tooltip>

        <Tooltip content="More actions" position="bottom" wrapperClassName="inline-flex shrink-0">
          <ConfiguratorConfigActions
            context={configActionContext}
            openAnotherConfig={openAnotherConfigProps}
            onConfigurationDeleted={(deletedId) => {
              if (savedProjectConfig?.configId === deletedId && savedProjectConfig.projectId) {
                router.push(configuratorProjectPath(savedProjectConfig.projectId));
              }
            }}
            onConfigurationRenamed={(renamedId, name) => {
              if (savedProjectConfig?.configId === renamedId) {
                applyStudioTitleToHeader(name);
              }
            }}
            onConfigurationMoved={(oldId, updated) => {
              if (savedProjectConfig?.configId !== oldId) return;
              const snap = updated.projectNameSnapshot?.trim();
              if (snap) {
                rememberConfiguratorProjectInSession(updated.projectId, snap);
              }
              router.replace(
                configuratorProjectConfigUrl(
                  updated.projectId,
                  updated.configurationId,
                  searchParams.get('tab')
                )
              );
            }}
          />
        </Tooltip>
      </div>
    ) : null;

  return (
    <header className="border-b border-border bg-transparent">
      <div className="mx-auto px-4 sm:px-8 py-4 md:py-6">
        <div className="flex flex-col gap-3">
          <nav
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium leading-5 tracking-[0.25px]"
            aria-label="Breadcrumb"
          >
            {breadcrumbs.map((crumb, index) => (
              <Fragment key={`${crumb.label}-${index}`}>
                {index > 0 && (
                  <span className="text-muted-foreground font-light select-none" aria-hidden>
                    &gt;
                  </span>
                )}
                {crumb.href ? (
                  <Link
                    href={crumb.href}
                    className="shrink-0 text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="shrink-0 font-bold text-foreground">{crumb.label}</span>
                )}
              </Fragment>
            ))}
          </nav>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              {titleEditable ? (
                <div className="flex min-w-0 flex-col gap-px">
                  {titleLoading ? (
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <ConfiguratorSkeletonBar className="h-9 max-w-md flex-1 min-w-[12rem]" />
                      {studioTrailingActions}
                    </div>
                  ) : (
                  <ConfiguratorEditableTitle
                    value={title}
                    onCommit={commitConfigTitle}
                    trailingAction={studioTrailingActions}
                  />
                  )}
                  {titleLoading ? (
                    <ConfiguratorSkeletonBar className="mt-1 h-4 w-48 max-w-full" />
                  ) : subtitle ? (
                    <p className="m-0 text-sm font-medium leading-5 tracking-[0.25px] text-muted-foreground">
                      {subtitle}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="flex min-w-0 flex-col gap-px">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h1 className="text-2xl font-bold leading-8 text-foreground">{title}</h1>
                    {studioTrailingActions}
                  </div>
                  {subtitle ? (
                    <p className="m-0 text-sm font-medium leading-5 tracking-[0.25px] text-muted-foreground">
                      {subtitle}
                    </p>
                  ) : null}
                </div>
              )}
            </div>

          {(createConfigHref !== null ||
            showSaveAction ||
            isConfiguratorHub ||
            showPreviewOnlyBadge) && (
            <div className="flex shrink-0 flex-wrap items-start justify-end gap-3">
              {showPreviewOnlyBadge ? (
                <Tooltip
                  content={
                    previewOnlyTooltip ??
                    'Return to Configurator Studio to create savable configurations.'
                  }
                  position="bottom"
                  wrapperClassName="inline-flex shrink-0"
                  className="z-[110] max-w-sm !whitespace-normal text-left font-medium leading-snug"
                >
                  <span className="inline-flex cursor-default">
                    <Badge
                      variant="dark"
                      size="md"
                      uppercase
                      icon={Eye}
                      className="!px-4 !py-1.5 !text-sm tracking-wider shadow-md border-2 border-neutral-300 bg-neutral-200 text-neutral-800 dark:border-neutral-500 dark:bg-neutral-600 dark:text-neutral-100"
                    >
                      preview only
                    </Badge>
                  </span>
                </Tooltip>
              ) : null}
              {showSaveAction ? (
                <button
                  type="button"
                  disabled={persistSaveDisabled}
                  aria-disabled={persistSaveDisabled}
                  className={`${primaryHeaderActionClass} shrink-0 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:opacity-50`}
                  onClick={() => {
                    void invokeSave();
                  }}
                >
                  {saveActionButtonText ?? saveActionLabel}
                </button>
              ) : null}
              {isConfiguratorHub ? (
                <button
                  type="button"
                  onClick={() => setCreateProjectOpen(true)}
                  className={outlineHeaderActionClass}
                >
                  Create New Project
                </button>
              ) : null}
              {createConfigHref !== null ? (
                <>
                  {createConfigDisabled ? (
                    <Tooltip
                      content={
                        createConfigDisabledReason ??
                        'Create a project to enable configuiration creation.'
                      }
                      position="bottom"
                      wrapperClassName="group inline-flex shrink-0"
                      className="z-[110] w-[min(42rem,calc(11vw-2rem))] !whitespace-normal text-left font-medium leading-snug"
                    >
                      <span className="inline-flex">
                        <button
                          type="button"
                          disabled
                          aria-disabled
                          className={`${primaryHeaderActionClass} shrink-0 cursor-not-allowed opacity-50 transition-colors group-hover:border-border group-hover:bg-neutral-100 dark:group-hover:bg-neutral-200`}
                        >
                          {createConfigLabel}
                        </button>
                      </span>
                    </Tooltip>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCreateConfigOpen(true)}
                      className={`${primaryHeaderActionClass} shrink-0`}
                    >
                      {createConfigLabel}
                    </button>
                  )}
                  {configDialogsReady ? (
                    <CreateNewConfigDialog
                      open={createConfigOpen}
                      onClose={() => setCreateConfigOpen(false)}
                      defaultProjectId={defaultProjectIdForDialog}
                      onCreate={({ projectId, ipId, name }) => {
                        router.push(configuratorNewConfigPath(projectId, ipId, { name }));
                      }}
                    />
                  ) : null}
                </>
              ) : null}
              {isConfiguratorHub && configDialogsReady ? (
                <CreateProjectDialog
                  open={createProjectOpen}
                  onClose={() => setCreateProjectOpen(false)}
                  onCreate={async (payload: CreateProjectPayload) => {
                    const response = await http.post(API_ENDPOINTS.CONFIGURATOR_PROJECTS, {
                      name: payload.title,
                      ...(payload.description ? { description: payload.description } : {}),
                      ...(payload.colorTag ? { color: payload.colorTag } : {}),
                    });

                    const data = (await response.json().catch(() => null)) as ProjectRead | null;

                    if (!response.ok) {
                      const detail =
                        data && typeof (data as any).detail === 'string' ? (data as any).detail : null;
                      throw new Error(detail || `Failed to create project (${response.status})`);
                    }

                    if (!data?.projectId || !data?.name) {
                      throw new Error('Project created, but response was missing required fields.');
                    }

                    rememberConfiguratorProjectInSession(data.projectId, data.name);
                    setHeader({ createConfigDisabled: false, createConfigDisabledReason: null });
                    router.push(configuratorProjectPath(data.projectId));
                  }}
                />
              ) : null}
            </div>
          )}
          </div>
        </div>
      </div>
      {configDialogsReady && projectIdForStudio ? (
        <OpenProjectConfigsDialog
          open={projectConfigsOpen}
          onClose={() => setProjectConfigsOpen(false)}
          projectId={projectIdForStudio}
          projectName={projectDisplayName}
          draftIpDisplay={null}
          isNewConfigRoute={isProjectNewPath}
          currentConfigId={savedProjectConfig?.configId ?? null}
          currentTitle={title}
        />
      ) : null}
    </header>
  );
}
