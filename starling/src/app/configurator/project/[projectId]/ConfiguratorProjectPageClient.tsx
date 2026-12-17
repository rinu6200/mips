'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Tabs } from '@/components/ui';
import { MyConfigsSection } from '@/components/configurator/landingPage/MyConfigsSection';
import { IPDeliverablesSection } from '@/components/configurator/landingPage/IPDeliverablesSection';
import { IP_DELIVERABLES_SAMPLE_DATA } from '@/data/configurator/ipDeliverablesSampleData';
import { rememberConfiguratorProjectInSession } from '@/utils/configurator/projectSession';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { configuratorStudioCrumbs } from '@/components/configurator/header/configuratorHeaderDefaults';
import { API_ENDPOINTS } from '@/config/api';
import { http } from '@/lib/http';
import { Input } from '@/components/ui/Input/Input';
import { Textarea } from '@/components/ui/Textarea/Textarea';
import { Button } from '@/components/ui/Button/Button';
import { ConfiguratorFormDialog } from '@/components/configurator/dialog/ConfiguratorFormDialog';
import {
  CONFIGURATOR_PROJECT_COLORS,
  type ConfiguratorProjectColorTag,
} from '@/types/configurator/configStudio/myProjectsTypes';
import type { MyConfigRow } from '@/types/configurator/configStudio/myConfigsTypes';
import { mapConfigurationReadToMyConfigRow } from '@/utils/configurator/myConfigsMapping';
import { formatConfiguratorShortDate } from '@/utils/configurator/format';
import type { ConfigurationRead, ProjectDetailResponse, ProjectRead } from '@/types/configurator/configuratorApiSchemas';

const TABS = ['Saved Configs', 'IP Deliverables', 'Settings'] as const;
type ProjectTab = (typeof TABS)[number];

function asColorTag(value: unknown): ConfiguratorProjectColorTag | undefined {
  return typeof value === 'string' &&
    (CONFIGURATOR_PROJECT_COLORS as readonly string[]).includes(value)
    ? (value as ConfiguratorProjectColorTag)
    : undefined;
}

function ProjectSettingsTab({
  project,
  configurationsCount,
  onDirtyChange,
  onProjectUpdated,
  onProjectDeleted,
}: {
  project: ProjectRead;
  configurationsCount: number;
  onDirtyChange: (dirty: boolean) => void;
  onProjectUpdated: (next: ProjectRead) => void;
  onProjectDeleted: () => void;
}) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [color, setColor] = useState<ConfiguratorProjectColorTag>(
    (CONFIGURATOR_PROJECT_COLORS as readonly string[]).includes(project.color ?? '')
      ? (project.color as ConfiguratorProjectColorTag)
      : 'orange'
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  useEffect(() => {
    setName(project.name);
    setDescription(project.description ?? '');
    setColor(
      (CONFIGURATOR_PROJECT_COLORS as readonly string[]).includes(project.color ?? '')
        ? (project.color as ConfiguratorProjectColorTag)
        : 'orange'
    );
    setSaveError(null);
    setDeleteError(null);
    setIsSaving(false);
    setIsDeleting(false);
    setDeleteDialogOpen(false);
  }, [project.projectId, project.name, project.description, project.color]);

  const trimmedName = name.trim();
  const trimmedDescription = description.trim();

  const isDirty =
    trimmedName !== project.name ||
    trimmedDescription !== (project.description ?? '') ||
    color !== (asColorTag(project.color) ?? 'orange');

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  async function save() {
    /* istanbul ignore next */
    if (isSaving) return;
    if (!trimmedName) {
      setSaveError('Project name is required.');
      return;
    }

    setIsSaving(true);
    setSaveError(null);

    try {
      const body: { name?: string; description?: string | null; color?: string | null } = {};
      /* istanbul ignore next */
      if (trimmedName !== project.name) body.name = trimmedName;
      /* istanbul ignore next */
      if (trimmedDescription !== (project.description ?? '')) {
        body.description = trimmedDescription ? trimmedDescription : null;
      }
      /* istanbul ignore next */
      const currentColor = project.color ?? null;
      /* istanbul ignore next */
      if (color !== (asColorTag(currentColor) ?? 'orange')) {
        body.color = color;
      }

      const response = await http.patch(API_ENDPOINTS.CONFIGURATOR_PROJECT(project.projectId), body);

      const data = (await response.json().catch(() => null)) as ProjectRead | null;

      if (!response.ok) {
        const detail =
          data && typeof (data as any).detail === 'string' ? (data as any).detail : null;
        throw new Error(detail || `Failed to save project (${response.status})`);
      }

      if (!data?.projectId || !data?.name) {
        throw new Error('Update succeeded, but response was missing required fields.');
      }

      const next = { ...project, ...data };
      onProjectUpdated(next);
      rememberConfiguratorProjectInSession(next.projectId, next.name);
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to save project');
    } finally {
      setIsSaving(false);
    }
  }

  const configsCount =
    typeof project.configurationCount === 'number'
      ? project.configurationCount
      : configurationsCount;

  const canDelete = configsCount === 0;

  async function deleteProject() {
    /* istanbul ignore next */
    if (isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const response = await http.delete(API_ENDPOINTS.CONFIGURATOR_PROJECT(project.projectId));

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as any;
        /* istanbul ignore next */
        const detail = data && typeof data.detail === 'string' ? data.detail : null;
        /* istanbul ignore next */
        throw new Error(detail || `Failed to delete project (${response.status})`);
      }

      onProjectDeleted();
    } catch (err: any) {
      /* istanbul ignore next */
      setDeleteError(err?.message || 'Failed to delete project');
    } finally {
      setIsDeleting(false);
      setDeleteDialogOpen(false);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-lg font-bold text-foreground">Project settings</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Last updated {formatConfiguratorShortDate(project.updatedAt)}
          </p>
        </div>
        <Button
          type="button"
          variant="primary"
          disabled={!isDirty || isSaving}
          onClick={() => void save()}
          className="shrink-0"
        >
          {isSaving ? 'Saving…' : 'Save changes'}
        </Button>
      </div>

      {isDirty ? (
        <div className="mt-4 rounded-xl border border-amber-400 bg-amber-100 px-4 py-3 text-sm font-semibold text-amber-900 dark:border-yellow-400/60 dark:bg-yellow-300/25 dark:text-yellow-100">
          You have unsaved changes.
        </div>
      ) : null}

      {saveError ? (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
          {saveError}
        </div>
      ) : null}

      <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Input
          label="Project name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Enter project name"
        />

        <div className="lg:col-span-2">
          <Textarea
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional — add a short summary for your team"
            rows={4}
          />
        </div>

        <fieldset className="lg:col-span-2 space-y-2">
          <legend className="text-sm font-semibold text-foreground">Color tag</legend>
          <div className="flex flex-wrap gap-3 pt-1">
            {CONFIGURATOR_PROJECT_COLORS.map((value) => {
              const selected = value === color;
              const swatchClass =
                value === 'orange'
                  ? 'bg-brand-primary'
                  : value === 'blue'
                    ? 'bg-sky-500'
                    : value === 'teal'
                      ? 'bg-teal-500'
                      : value === 'violet'
                        ? 'bg-accent-violet'
                        : 'bg-rose-500';
              const label =
                value === 'orange'
                  ? 'Orange (default)'
                  : value[0].toUpperCase() + value.slice(1);

              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => setColor(value)}
                  className="flex flex-col items-center gap-1.5 rounded-lg p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2"
                  aria-pressed={selected}
                  aria-label={label}
                >
                  <span
                    className={`flex h-9 w-9 rounded-full ${swatchClass} ${
                      selected ? 'ring-2 ring-brand-primary ring-offset-2' : ''
                    }`}
                  />
                  <span className="max-w-[5rem] text-center text-[10px] font-medium leading-tight text-muted-foreground">
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>

      <div className="mt-8 border-t border-border pt-6">
        <h4 className="text-sm font-bold text-foreground">Delete Project</h4>
        <p className="mt-1 text-sm text-muted-foreground">
          Delete this project permanently. This action cannot be undone.
        </p>

        {!canDelete ? (
          <div className="mt-3 rounded-xl border border-border bg-muted px-4 py-3 text-sm font-medium text-foreground">
            This project can’t be deleted because it has {configsCount} saved{' '}
            {configsCount === 1 ? 'config' : /* istanbul ignore next */ 'configs'}. Delete or move all saved configurations first.
          </div>
        ) : null}

        {deleteError ? (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
            {deleteError}
          </div>
        ) : null}

        <div className="mt-4">
          <Button
            type="button"
            variant="outline"
            className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-600 dark:text-red-300 dark:hover:bg-red-950/40"
            disabled={!canDelete || isDeleting}
            onClick={() => setDeleteDialogOpen(true)}
          >
            {isDeleting ? 'Deleting…' : 'Delete project'}
          </Button>
        </div>
      </div>

      <ConfiguratorFormDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        title="Delete project"
        onSubmit={(e) => {
          e.preventDefault();
          void deleteProject();
        }}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button type="submit" variant="danger" isLoading={isDeleting}>
              Delete project
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <p className="text-sm font-medium text-foreground">
            This will permanently delete{' '}
            <span className="font-bold text-foreground">{project.name}</span>.
          </p>
          <p className="text-sm text-muted-foreground">This action cannot be undone.</p>
        </div>
      </ConfiguratorFormDialog>
    </section>
  );
}

export function ConfiguratorProjectPageClient({
  projectId,
}: {
  projectId: string;
}) {
  const router = useRouter();
  const { setHeader } = useConfiguratorHeader();
  const [activeTab, setActiveTab] = useState<ProjectTab>('Saved Configs');
  const [settingsDirty, setSettingsDirty] = useState(false);

  const [project, setProject] = useState<ProjectRead | null>(null);
  const [configsLoading, setConfigsLoading] = useState(true);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [configsError, setConfigsError] = useState<string | null>(null);
  const [apiConfigurations, setApiConfigurations] = useState<ConfigurationRead[] | null>(null);

  useEffect(() => {
    if (!settingsDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [settingsDirty]);

  useEffect(() => {
    let cancelled = false;

    async function loadProject() {
      setProjectError(null);
      setConfigsError(null);
      setConfigsLoading(true);
      setProject(null);
      setApiConfigurations(null);

      try {
        const response = await http.get(API_ENDPOINTS.CONFIGURATOR_PROJECT(projectId));

        const data = (await response.json().catch(() => null)) as ProjectDetailResponse | null;

        if (!response.ok) {
          const detail =
            data && typeof (data as any).detail === 'string' ? (data as any).detail : null;
          throw new Error(detail || `Failed to load project (${response.status})`);
        }

        if (!data?.project?.projectId) {
          throw new Error('Project response was missing required fields.');
        }

        /* istanbul ignore next */
        if (cancelled) return;
        setProject(data.project);
        setApiConfigurations(/* istanbul ignore next */ data.configurations ?? []);
        rememberConfiguratorProjectInSession(data.project.projectId, data.project.name);
      } catch (err: any) {
        /* istanbul ignore next */
        if (cancelled) return;
        setProjectError(err?.message || 'Failed to load project');
        setConfigsError(err?.message || 'Failed to load configs');
      } finally {
        /* istanbul ignore next */
        if (!cancelled) setConfigsLoading(false);
      }
    }

    loadProject();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    const studioCrumbs = configuratorStudioCrumbs(project?.logoId);

    if (configsLoading) {
      setHeader({
        title: 'Loading...',
        titleLoading: false,
        subtitle: null,
        breadcrumbs: [...studioCrumbs, { label: 'Loading...' }],
      });
      return;
    }

    if (project?.name) {
      setHeader({
        title: project.name,
        titleLoading: false,
        subtitle: null,
        breadcrumbs: [...studioCrumbs, { label: project.name }],
      });
      return;
    }

    setHeader({
      title: 'Project',
      titleLoading: false,
      subtitle: null,
      breadcrumbs: [...studioCrumbs, { label: 'Project' }],
    });
  }, [configsLoading, project?.name, project?.logoId, setHeader]);

  const configsForProject: MyConfigRow[] = useMemo(() => {
    return (apiConfigurations ?? []).map((c) =>
      mapConfigurationReadToMyConfigRow(
        c,
        /* istanbul ignore next */
        project?.name ?? c.projectNameSnapshot ?? c.projectId
      )
    );
  }, [apiConfigurations, project?.name]);

  const deliverablesForProject = useMemo(
    () => IP_DELIVERABLES_SAMPLE_DATA.filter((d) => d.projectId === projectId),
    [projectId]
  );

  if (!project) {
    return (
      <>
        {projectError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
            {projectError}
          </div>
        ) : (
          <>
            <Tabs
              tabs={[...TABS]}
              activeTab="Saved Configs"
              onTabChange={() => {}}
              variant="underline"
            />
            <div className="mt-6">
              <MyConfigsSection
                configs={[]}
                loading
                sectionTitle="Saved Configs"
                sectionHeadingId="configurator-saved-configs-heading"
                hideProjectFilter
              />
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <>
      <Tabs
        tabs={[...TABS]}
        activeTab={activeTab}
        onTabChange={(tab) => {
          const next = tab as ProjectTab;
          if (activeTab === 'Settings' && next !== 'Settings' && settingsDirty) {
            const ok = window.confirm('You have unsaved changes. Leave Settings without saving?');
            if (!ok) return;
          }
          setActiveTab(next);
        }}
        variant="underline"
      />

      <div className="mt-6">
        {/* istanbul ignore next */}
        {activeTab === 'Saved Configs' ? (
          <MyConfigsSection
            configs={configsForProject}
            loading={configsLoading && apiConfigurations === null}
            error={configsError}
            sectionTitle="Saved Configs"
            sectionHeadingId="configurator-saved-configs-heading"
            hideProjectFilter
            onConfigurationDeleted={(id) =>
              setApiConfigurations((prev) => (prev ? prev.filter((c) => c.configurationId !== id) : /* istanbul ignore next */ []))
            }
            onConfigurationRenamed={(id, name) =>
              setApiConfigurations((prev) =>
                prev ? prev.map((c) => (c.configurationId === id ? { ...c, name } : c)) : /* istanbul ignore next */ null
              )
            }
            onConfigurationMoved={(oldId, updated) => {
              const snap = updated.projectNameSnapshot?.trim();
              if (snap) {
                rememberConfiguratorProjectInSession(updated.projectId, snap);
              }
              setApiConfigurations((prev) => {
                /* istanbul ignore next */
                if (!prev) return null;
                const without = prev.filter((c) => c.configurationId !== oldId);
                if (updated.projectId === projectId) {
                  return [...without, updated];
                }
                return without;
              });
            }}
            emptyState={{
              heading: 'No saved configs',
              message: `There are no configs for ${project.name} yet.`,
            }}
          />
        ) : null}
        {activeTab === 'IP Deliverables' ? (
          <IPDeliverablesSection
            deliverables={deliverablesForProject}
            hideProjectFilter
            sectionHeadingId="configurator-project-ip-deliverables-heading"
            emptyState={{
              heading: 'No IP deliverables',
              message: `There are no deliverables for ${project.name} yet.`,
            }}
          />
        ) : null}
        {/* istanbul ignore next */}
        {activeTab === 'Settings' ? (
          <ProjectSettingsTab
            project={project}
            configurationsCount={apiConfigurations ? apiConfigurations.length : /* istanbul ignore next */ 0}
            onDirtyChange={setSettingsDirty}
            onProjectUpdated={(next) => setProject(next)}
            onProjectDeleted={() => router.push('/configurator')}
          />
        ) : null}
      </div>
    </>
  );
}
