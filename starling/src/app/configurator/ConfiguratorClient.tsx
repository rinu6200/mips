'use client'

import { MyConfigsSection } from "@/components/configurator/landingPage/MyConfigsSection";
import { MyProjectsSection } from "@/components/configurator/landingPage/MyProjectsSection";
import { rememberConfiguratorProjectInSession } from "@/utils/configurator/projectSession";
import { useConfiguratorHeader } from "@/components/configurator/header/ConfiguratorHeaderContext";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ConfiguratorProject,
} from "@/types/configurator/configStudio/myProjectsTypes";
import type { MyConfigRow } from "@/types/configurator/configStudio/myConfigsTypes";
import { mapConfigurationReadToMyConfigRow } from "@/utils/configurator/myConfigsMapping";
import { mapProjectReadToConfiguratorProject } from "@/utils/configurator/myProjectsMapping";
import { buildProjectCardMeta } from "@/utils/configurator/projectCardMeta";
import {
  fetchConfiguratorConfigurations,
  fetchConfiguratorProjects,
} from "@/utils/configurator/api";
import type { ConfigurationRead } from "@/types/configurator/configuratorApiSchemas";

const debugConfiguratorEmptyProjects = false;

const CREATE_CONFIG_REQUIRES_PROJECT =
  'Create a project to enable configuration creation.';

export default function ConfiguratorClient() {
  const [projects, setProjects] = useState<ConfiguratorProject[] | null>(null);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const [apiConfigs, setApiConfigs] = useState<ConfigurationRead[] | null>(null);
  const [configsLoading, setConfigsLoading] = useState(false);
  const [configsError, setConfigsError] = useState<string | null>(null);

  const { setHeader } = useConfiguratorHeader();

  const applyCreateConfigAvailability = useCallback(
    (list: ConfiguratorProject[]) => {
      const empty = list.length === 0;
      setHeader({
        createConfigDisabled: empty,
        createConfigDisabledReason: empty ? CREATE_CONFIG_REQUIRES_PROJECT : null,
      });
    },
    [setHeader]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadProjects() {
      try {
        setProjectsError(null);
        const apiProjects = await fetchConfiguratorProjects();
        const mapped = apiProjects.map(mapProjectReadToConfiguratorProject);

        if (!cancelled) {
          const next = debugConfiguratorEmptyProjects ? [] : mapped;
          setProjects(next);
          applyCreateConfigAvailability(next);
        }
      } catch (err: any) {
        if (cancelled) return;
        setProjectsError(err?.message || 'Failed to load projects');
        setProjects([]);
        setHeader({
          createConfigDisabled: false,
          createConfigDisabledReason: null,
        });
      }
    }

    loadProjects();
    return () => {
      cancelled = true;
    };
  }, [applyCreateConfigAvailability, setHeader]);

  useEffect(() => {
    let cancelled = false;

    async function loadConfigs() {
      setConfigsLoading(true);
      setConfigsError(null);

      try {
        const configurations = await fetchConfiguratorConfigurations();
        if (!cancelled) setApiConfigs(configurations);
      } catch (err: any) {
        if (cancelled) return;
        setConfigsError(err?.message || 'Failed to load configs');
        setApiConfigs([]);
      } finally {
        if (!cancelled) setConfigsLoading(false);
      }
    }

    loadConfigs();
    return () => {
      cancelled = true;
    };
  }, []);

  const projectNameById = useMemo(() => {
    const map = new Map<string, string>();
    (projects ?? []).forEach((p) => map.set(p.id, p.title));
    return map;
  }, [projects]);

  const configs: MyConfigRow[] = useMemo(() => {
    return (apiConfigs ?? []).map((c) =>
      mapConfigurationReadToMyConfigRow(
        c,
        projectNameById.get(c.projectId) ?? c.projectNameSnapshot ?? c.projectId
      )
    );
  }, [apiConfigs, projectNameById]);

  const metaByProjectId = useMemo(
    () => buildProjectCardMeta(projects ?? [], apiConfigs),
    [apiConfigs, projects]
  );
  
  return (
    <>
      <MyConfigsSection
        configs={configs}
        loading={configsLoading && apiConfigs === null}
        error={configsError}
        onConfigurationDeleted={(id) =>
          setApiConfigs((prev) => prev?.filter((c) => c.configurationId !== id) ?? [])
        }
        onConfigurationRenamed={(id, name) =>
          setApiConfigs((prev) =>
            prev?.map((c) => (c.configurationId === id ? { ...c, name } : c)) ?? null
          )
        }
        onConfigurationMoved={(oldId, updated) => {
          const snap = updated.projectNameSnapshot?.trim();
          if (snap) {
            rememberConfiguratorProjectInSession(updated.projectId, snap);
          }
          setApiConfigs((prev) => {
            if (!prev) return [updated];
            return [...prev.filter((c) => c.configurationId !== oldId), updated];
          });
        }}
      />
      {projectsError ? (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
          {projectsError}
        </div>
      ) : null}
      <MyProjectsSection
        projects={projects ?? []}
        loading={projects === null}
        metaByProjectId={metaByProjectId}
        onProjectCreated={(newProject) => {
          setProjects((prev) => {
            const base = prev ?? [];
            return [newProject, ...base];
          });
          setHeader({
            createConfigDisabled: false,
            createConfigDisabledReason: null,
          });
        }}
      />
      {/* <IPDeliverablesSection /> */}
    </>
  );
}
