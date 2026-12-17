'use client'

import { MyConfigsSection } from "@/components/configurator/landingPage/MyConfigsSection";
import { MyProjectsSection } from "@/components/configurator/landingPage/MyProjectsSection";
import { Select } from "@/components/ui/Select/Select";
import { rememberConfiguratorProjectInSession } from "@/utils/configurator/projectSession";
import { useConfiguratorHeader } from "@/components/configurator/header/ConfiguratorHeaderContext";
import { configuratorStudioCrumbs } from "@/components/configurator/header/configuratorHeaderDefaults";
import { listLogos } from "@/utils/configurator/logoAccess";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
  fetchIpAccess,
} from "@/utils/configurator/api";
import type { ConfigurationRead } from "@/types/configurator/configuratorApiSchemas";

const debugConfiguratorEmptyProjects = false;

const CREATE_CONFIG_REQUIRES_PROJECT =
  'Create a project to enable configuration creation.';

const ALL_LOGOS = '';
const ALL_LOGOS_LABEL = 'All customers';

function buildLogoOptions(logos: { logoId: string; logoName: string }[]) {
  return [
    { value: ALL_LOGOS, label: ALL_LOGOS_LABEL },
    ...logos.map((logo) => ({ value: logo.logoId, label: logo.logoName })),
  ];
}

export default function ConfiguratorClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selectedLogoId =
    (searchParams.get('customer') ?? searchParams.get('logo'))?.trim() ?? ALL_LOGOS;
  const [logosLoaded, setLogosLoaded] = useState(false);
  const [logoOptions, setLogoOptions] = useState([{ value: ALL_LOGOS, label: ALL_LOGOS_LABEL }]);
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

  const selectLogo = useCallback((logoId: string) => {
    const next = new URLSearchParams(searchParams.toString());
    next.delete('logo');
    const trimmed = logoId.trim();
    if (trimmed) next.set('customer', trimmed);
    else next.delete('customer');
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [pathname, router, searchParams]);

  useEffect(() => {
    if (!searchParams.has('logo')) return;
    selectLogo(searchParams.get('customer') ?? searchParams.get('logo') ?? '');
  }, [searchParams, selectLogo]);

  useEffect(() => {
    let cancelled = false;

    fetchIpAccess()
      .then((access) => {
        if (cancelled) return;
        setLogoOptions(buildLogoOptions(listLogos(access)));
      })
      .catch(() => {
        if (!cancelled) setLogoOptions([{ value: ALL_LOGOS, label: ALL_LOGOS_LABEL }]);
      })
      .finally(() => {
        if (!cancelled) setLogosLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!logosLoaded || !selectedLogoId) return;
    if (logoOptions.some((option) => option.value === selectedLogoId)) return;
    selectLogo(ALL_LOGOS);
  }, [logoOptions, logosLoaded, selectLogo, selectedLogoId]);

  useEffect(() => {
    setHeader({ breadcrumbs: configuratorStudioCrumbs(selectedLogoId) });
  }, [selectedLogoId, setHeader]);

  useEffect(() => {
    let cancelled = false;
    const logoIds = selectedLogoId ? [selectedLogoId] : undefined;

    async function loadProjects() {
      try {
        setProjects(null);
        setProjectsError(null);
        const apiProjects = await fetchConfiguratorProjects(logoIds);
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
  }, [applyCreateConfigAvailability, selectedLogoId, setHeader]);

  useEffect(() => {
    let cancelled = false;
    const logoIds = selectedLogoId ? [selectedLogoId] : undefined;

    async function loadConfigs() {
      setApiConfigs(null);
      setConfigsLoading(true);
      setConfigsError(null);

      try {
        const configurations = await fetchConfiguratorConfigurations(logoIds);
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
  }, [selectedLogoId]);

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

  const sectionScope = selectedLogoId
    ? (logoOptions.find((option) => option.value === selectedLogoId)?.label ?? selectedLogoId)
    : 'All';

  return (
    <>
      <div className="-mt-4 mb-3 flex items-center gap-3">
        <span className="text-sm font-medium text-neutral-500">Customer</span>
        <Select
          options={logoOptions}
          value={selectedLogoId}
          onValueChange={selectLogo}
          clearable={false}
          searchable={logoOptions.length > 8}
          additionalClassName="inline-block w-64"
        />
      </div>
      <MyConfigsSection
        sectionTitle={`${sectionScope} Configs`}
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
        sectionTitle={`${sectionScope} Projects`}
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
