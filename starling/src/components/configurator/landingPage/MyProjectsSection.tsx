'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FolderOpen, Layers } from 'lucide-react';
import { Button } from '@/components/ui/Button/Button';
import { Tooltip } from '@/components/ui/Tooltip/Tooltip';
import { getProjectInitials, projectColorMarkClass } from '@/utils/configurator/projectUtils';
import { createConfiguratorProject } from '@/utils/configurator/api';
import { mapProjectReadToConfiguratorProject } from '@/utils/configurator/myProjectsMapping';
import {
  type ConfiguratorProject,
  type ConfiguratorProjectCardMeta,
} from '@/types/configurator/configStudio/myProjectsTypes';
import {
  CreateProjectDialog,
  type CreateProjectPayload,
} from '@/components/configurator/dialog/CreateProjectDialog';
import {
  configuratorProjectConfigUrl,
  configuratorProjectPath,
} from '@/utils/configurator/urls';
import { rememberConfiguratorProjectInSession } from '@/utils/configurator/projectSession';
import { isConfiguratorConfigIdSegment } from '@/utils/configurator/configId';
import { ConfiguratorProjectsSkeleton } from '@/components/configurator/ConfiguratorSkeleton';

function ProjectInitialsMark({ title, colorTag }: { title: string; colorTag?: ConfiguratorProject['colorTag'] }) {
  return (
    <div
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${projectColorMarkClass(colorTag)}`}
      aria-hidden
    >
      {getProjectInitials(title)}
    </div>
  );
}

function resolveCardMeta(
  project: ConfiguratorProject,
  metaByProjectId?: Record<string, ConfiguratorProjectCardMeta>
): ConfiguratorProjectCardMeta {
  const fromConfigs = metaByProjectId?.[project.id];
  if (fromConfigs) {
    return {
      ...fromConfigs,
      lastActivityAt: fromConfigs.lastActivityAt ?? project.updatedAt ?? null,
    };
  }
  return {
    configCount: project.configurationCount ?? 0,
    lastActivityAt: project.updatedAt ?? null,
    lastSavedConfig: null,
    ipSocs: [],
  };
}

interface MyProjectsSectionProps {
  projects?: ConfiguratorProject[];
  /** Section heading (default: My Projects). */
  sectionTitle?: string;
  /** When true, show a skeleton for the project cards (e.g. while GET /api/configurator/projects runs). */
  loading?: boolean;
  /** Live stats from the configs list, keyed by project id. */
  metaByProjectId?: Record<string, ConfiguratorProjectCardMeta>;
  onSelectProject?: (project: ConfiguratorProject) => void;
  /** Fired after the project is created via POST /api/configurator/projects. */
  onProjectCreated?: (project: ConfiguratorProject) => void;
}

export function MyProjectsSection({
  projects = [] as ConfiguratorProject[],
  sectionTitle = 'My Projects',
  loading = false,
  metaByProjectId,
  onSelectProject,
  onProjectCreated,
}: MyProjectsSectionProps) {
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [projectsList, setProjectsList] = useState<ConfiguratorProject[]>(projects);

  useEffect(() => {
    setProjectsList(projects);
  }, [projects]);

  const sortedProjects = useMemo(
    () =>
      [...projectsList].sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
      ),
    [projectsList]
  );

  const handleCreateProject = useCallback(
    async (payload: CreateProjectPayload) => {
      const created = await createConfiguratorProject({
        logoId: payload.logoId,
        name: payload.title,
        ...(payload.description ? { description: payload.description } : {}),
        ...(payload.colorTag ? { color: payload.colorTag } : {}),
      });
      const newProject = mapProjectReadToConfiguratorProject(created);

      rememberConfiguratorProjectInSession(newProject.id, newProject.title);
      setProjectsList((prev) => [newProject, ...prev]);
      onProjectCreated?.(newProject);
    },
    [onProjectCreated]
  );

  return (
    <section
      className="mb-10 rounded-2xl border border-border bg-card p-6 shadow-sm"
      aria-labelledby="configurator-my-projects-heading"
      aria-busy={loading && sortedProjects.length === 0}
    >
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h2
          id="configurator-my-projects-heading"
          className="text-lg font-bold leading-7 text-foreground"
        >
          {sectionTitle}
        </h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 border-[1.5px] border-brand-primary font-semibold text-brand-primary hover:bg-brand-primary/5"
          onClick={() => setCreateDialogOpen(true)}
        >
          Create a New Project
        </Button>
      </div>

      <CreateProjectDialog
        open={createDialogOpen}
        onClose={() => setCreateDialogOpen(false)}
        onCreate={handleCreateProject}
      />

      {loading && sortedProjects.length === 0 ? (
        <ConfiguratorProjectsSkeleton />
      ) : sortedProjects.length === 0 ? (
        <div
          role="status"
          className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-border bg-muted px-6 py-14 text-center sm:py-16"
        >
          <FolderOpen className="h-12 w-12 shrink-0 text-muted-foreground" strokeWidth={1.25} aria-hidden />
          <div className="max-w-md space-y-2">
            <p className="text-base font-bold text-foreground">No projects yet</p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Projects hold your saved IP configurations in one place. Create a project to get started.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 border-[1.5px] border-brand-primary font-semibold text-brand-primary hover:bg-brand-primary/5"
            onClick={() => setCreateDialogOpen(true)}
          >
            Create your first project
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {sortedProjects.map((project) => {
            const description = project.description?.trim() || null;
            const meta = resolveCardMeta(project, metaByProjectId);
            const configLabel =
              meta.configCount === 1 ? '1 config' : `${meta.configCount} configs`;
            const lastSavedConfig =
              meta.lastSavedConfig &&
              isConfiguratorConfigIdSegment(meta.lastSavedConfig.id)
                ? meta.lastSavedConfig
                : null;
            const lastSavedHref = lastSavedConfig
              ? configuratorProjectConfigUrl(lastSavedConfig.projectId, lastSavedConfig.id)
              : null;

            const card = (
              <div className="flex h-full w-full min-w-0 items-start gap-3 overflow-visible rounded-lg border border-transparent bg-muted p-4 text-left transition-colors hover:border-brand-primary/60 hover:bg-card hover:shadow-sm">
                <Link
                  href={configuratorProjectPath(project.id)}
                  className="shrink-0 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2"
                  onClick={() => onSelectProject?.(project)}
                  aria-label={project.title}
                >
                  <ProjectInitialsMark title={project.title} colorTag={project.colorTag} />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    {project.logoId ? (
                      <p className="min-w-0 truncate text-xs text-muted-foreground">{project.logoId}</p>
                    ) : null}
                    <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground/80">
                      <Layers className="h-3.5 w-3.5" aria-hidden />
                      {configLabel}
                    </span>
                  </div>
                  <Link
                    href={configuratorProjectPath(project.id)}
                    className="block truncate text-sm font-bold text-foreground hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2"
                    onClick={() => onSelectProject?.(project)}
                  >
                    {project.title}
                  </Link>
                  {lastSavedConfig && lastSavedHref ? (
                    <div className="mt-0.5 flex min-w-0 items-center gap-x-2 whitespace-nowrap text-xs">
                      <span className="shrink-0 text-muted-foreground">Latest: </span>
                      <Link
                        href={lastSavedHref}
                        className="min-w-0 truncate font-medium text-foreground underline"
                        title={lastSavedConfig.name}
                      >
                        {lastSavedConfig.name}
                      </Link>
                    </div>
                  ) : null}
                </div>
              </div>
            );

            return (
              <div key={project.id} className="flex h-full min-h-0 w-full min-w-0 flex-col">
                {description ? (
                  <Tooltip
                    content={description}
                    position="bottom"
                    wrapperClassName="block h-full w-full min-h-0"
                    className="z-[200] max-w-xs !whitespace-normal break-words text-left font-medium leading-snug"
                  >
                    {card}
                  </Tooltip>
                ) : (
                  card
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
