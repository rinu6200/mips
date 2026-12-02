'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { Label } from '@/components/ui/Label/Label';
import { Select } from '@/components/ui/Select/Select';
import { ConfiguratorFormDialog } from './ConfiguratorFormDialog';
import { ConfiguratorDialogInlineError } from './ConfiguratorDialogInlineError';
import { loadConfiguratorProjectSelectOptions } from '@/utils/configurator/projectSelectOptions';
import { createConfiguratorProject, fetchIpAccess } from '@/utils/configurator/api';
import { getFormIdFromIpId, hasFormConfiguratorModule } from '@/utils/configurator/ipSocLookup';
import { rememberConfiguratorProjectInSession } from '@/utils/configurator/projectSession';
import type { IpTypeSummary } from '@/types/configurator/configuratorApiSchemas';
import { CreateProjectDialog, type CreateProjectPayload } from './CreateProjectDialog';

export type CreateNewConfigPayload = {
  projectId: string;
  /** Opaque API `ipId` (e.g. `ip2401`). */
  ipId: string;
  /** Optional display name for the new configuration (passed to the editor via query). */
  name?: string;
};

interface CreateNewConfigDialogProps {
  open: boolean;
  onClose: () => void;
  /** When set (e.g. user is on a project hub), pre-select this project. */
  defaultProjectId: string | null;
  onCreate: (payload: CreateNewConfigPayload) => void;
  /** When false, the dialog cannot be dismissed. */
  dismissible?: boolean;
  /** Limit the IP list to IPs that have a form configurator module. */
  formIpsOnly?: boolean;
  /** Show a control that creates a project and selects it. */
  allowCreateProject?: boolean;
}

export function CreateNewConfigDialog({
  open,
  onClose,
  defaultProjectId,
  onCreate,
  dismissible = true,
  formIpsOnly = false,
  allowCreateProject = false,
}: CreateNewConfigDialogProps) {
  const [projectOptions, setProjectOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const [projectId, setProjectId] = useState('');
  const [configName, setConfigName] = useState('');
  const [ipId, setIpId] = useState('');
  const [projectError, setProjectError] = useState<string | null>(null);
  const [ipError, setIpError] = useState<string | null>(null);
  const [ipAccessError, setIpAccessError] = useState<string | null>(null);

  const [allowedIpTypes, setAllowedIpTypes] = useState<IpTypeSummary[] | null>(null);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    async function loadProjects() {
      setProjectsLoading(true);
      setProjectsError(null);
      setProjectError(null);
      setIpError(null);
      setIpAccessError(null);
      setConfigName('');
      setIpId('');
      setAllowedIpTypes(null);

      const { options: opts, error } = await loadConfiguratorProjectSelectOptions({
        ensureProjectId: defaultProjectId,
      });

      if (cancelled) return;

      if (error) {
        setProjectsError(error);
        setProjectOptions([]);
        setProjectId('');
      } else {
        setProjectOptions(opts);
        const ids = opts.map((o) => o.value);
        const initialProject =
          defaultProjectId && ids.includes(defaultProjectId)
            ? defaultProjectId
            : (opts[0]?.value ?? '');
        setProjectId(initialProject);
      }

      if (!cancelled) setProjectsLoading(false);
    }

    void loadProjects();
    return () => {
      cancelled = true;
    };
  }, [open, defaultProjectId]);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    async function loadAllowedIps() {
      try {
        const access = await fetchIpAccess();
        if (cancelled) return;
        const types = [...(access.allowedIpTypes ?? [])]
          .filter((ipType) => {
            if (!formIpsOnly) return true;
            const formId = getFormIdFromIpId(ipType.ipId);
            return Boolean(formId && hasFormConfiguratorModule(formId));
          })
          .sort((a, b) =>
            a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' })
          );
        setAllowedIpTypes(types);
        setIpAccessError(
          formIpsOnly && types.length === 0
            ? 'No form-based IP types are available in the embedded editor.'
            : null
        );
      } catch {
        if (cancelled) return;
        setAllowedIpTypes([]);
        setIpAccessError('Could not load allowed IP types.');
      }
    }

    void loadAllowedIps();
    return () => {
      cancelled = true;
    };
  }, [open, formIpsOnly]);

  const ipOptions = useMemo(
    () => (allowedIpTypes ?? []).map((t) => ({ value: t.ipId, label: t.displayName })),
    [allowedIpTypes]
  );

  useEffect(() => {
    if (!open || allowedIpTypes === null) return;
    if (ipId && allowedIpTypes.some((t) => t.ipId === ipId)) return;
    setIpId(ipOptions[0]?.value ?? '');
  }, [open, allowedIpTypes, ipId, ipOptions]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    let ok = true;
    if (!projectId) {
      setProjectError('Select a project');
      ok = false;
    } else {
      setProjectError(null);
    }
    if (!ipId) {
      setIpError('Select an IP/SoC');
      ok = false;
    } else {
      setIpError(null);
    }
    if (!ok) return;

    const trimmedName = configName.trim();
    onCreate({
      projectId,
      ipId,
      ...(trimmedName ? { name: trimmedName } : {}),
    });
    if (dismissible) onClose();
  };

  const handleCreateProject = async (payload: CreateProjectPayload) => {
    const created = await createConfiguratorProject({
      name: payload.title,
      ...(payload.description ? { description: payload.description } : {}),
      ...(payload.colorTag ? { color: payload.colorTag } : {}),
    });
    rememberConfiguratorProjectInSession(created.projectId, created.name);
    setProjectOptions((prev) => {
      const next = [
        ...prev.filter((option) => option.value !== created.projectId),
        { value: created.projectId, label: created.name },
      ];
      next.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
      return next;
    });
    setProjectId(created.projectId);
    setProjectError(null);
    setProjectsError(null);
  };

  return (
    <>
      <ConfiguratorFormDialog
      open={open}
      onClose={onClose}
      dismissible={dismissible}
      title="Create New Config"
      onSubmit={handleSubmit}
      footer={
        <>
          {dismissible ? (
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            disabled={projectsLoading || !!projectsError || !!ipAccessError || ipOptions.length === 0}
          >
            Create New Config
          </Button>
        </>
      }
    >
      {projectsError ? <ConfiguratorDialogInlineError>{projectsError}</ConfiguratorDialogInlineError> : null}
      {ipAccessError ? <ConfiguratorDialogInlineError>{ipAccessError}</ConfiguratorDialogInlineError> : null}

      <div className="space-y-1.5">
        {allowCreateProject ? (
          <div className="flex items-center justify-between gap-3">
            <Label required>Project</Label>
            <button
              type="button"
              className="shrink-0 text-sm font-semibold text-brand-primary hover:underline disabled:opacity-50"
              disabled={projectsLoading}
              onClick={() => setCreateProjectOpen(true)}
            >
              Create a new project
            </button>
          </div>
        ) : null}
        <Select
          label={allowCreateProject ? undefined : 'Project'}
          required={!allowCreateProject}
          placeholder={projectsLoading ? 'Loading...' : 'Select project'}
          options={projectOptions}
          value={projectId}
          onValueChange={(v) => {
            setProjectId(v);
            if (projectError) setProjectError(null);
          }}
          error={projectError ?? undefined}
          clearable={false}
          searchable
          disabled={projectsLoading || !!projectsError}
        />
      </div>

      <Input
        label="Configuration name (optional)"
        value={configName}
        onChange={(e) => setConfigName(e.target.value)}
        placeholder="Optional — defaults to Untitled Config"
      />

      <Select
        label="IP/SoC"
        required
        placeholder={allowedIpTypes === null ? 'Loading...' : 'Select IP/SoC'}
        options={ipOptions}
        value={ipId}
        onValueChange={(v) => {
          setIpId(v);
          if (ipError) setIpError(null);
        }}
        error={ipError ?? undefined}
        clearable={false}
        searchable
        disabled={projectsLoading || allowedIpTypes === null || ipOptions.length === 0}
      />
      </ConfiguratorFormDialog>
      {allowCreateProject ? (
        <CreateProjectDialog
          open={createProjectOpen}
          onClose={() => setCreateProjectOpen(false)}
          onCreate={handleCreateProject}
        />
      ) : null}
    </>
  );
}
