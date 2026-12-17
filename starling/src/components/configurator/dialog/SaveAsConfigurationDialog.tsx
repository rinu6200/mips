'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { Select } from '@/components/ui/Select/Select';
import { ConfiguratorFormDialog } from './ConfiguratorFormDialog';
import { ConfiguratorDialogInlineError } from './ConfiguratorDialogInlineError';
import { fetchIpAccess } from '@/utils/configurator/api';
import { listLogos } from '@/utils/configurator/logoAccess';
import {
  loadConfiguratorProjectSelectOptions,
  type ProjectIdNameOption,
} from '@/utils/configurator/projectSelectOptions';

export type SaveAsConfigurationPayload = {
  targetProjectId: string;
  name: string;
};

interface SaveAsConfigurationDialogProps {
  open: boolean;
  onClose: () => void;
  /** Project the configuration currently lives in — pre-selected in the dropdown. */
  defaultProjectId: string;
  /** Logo of the configuration being copied — pre-selected in the dropdown. */
  defaultLogoId?: string | null;
  /** Base name from the server (e.g. `config123`); the field defaults to `{base} (copy)`. */
  sourceConfigurationName: string;
  onSaveAs: (payload: SaveAsConfigurationPayload) => Promise<void>;
  /** When true, the primary action is disabled (e.g. form has no unsaved edits). */
  disablePrimary?: boolean;
}

export function SaveAsConfigurationDialog({
  open,
  onClose,
  defaultProjectId,
  defaultLogoId,
  sourceConfigurationName,
  onSaveAs,
  disablePrimary = false,
}: SaveAsConfigurationDialogProps) {
  const [allProjects, setAllProjects] = useState<ProjectIdNameOption[]>([]);
  const [logoOptions, setLogoOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [logoLoadError, setLogoLoadError] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  const [logoId, setLogoId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [configName, setConfigName] = useState('');
  const [projectError, setProjectError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    async function load() {
      setProjectsLoading(true);
      setProjectsError(null);
      setLogoLoadError(null);
      setLogoError(null);
      setProjectError(null);
      setNameError(null);
      setSubmitting(false);
      setLogoId('');
      setProjectId('');
      setConfigName(`${sourceConfigurationName.trim() || 'Untitled'} (copy)`);

      const [projectsResult, accessResult] = await Promise.allSettled([
        loadConfiguratorProjectSelectOptions({ ensureProjectId: defaultProjectId }),
        fetchIpAccess(),
      ]);

      if (cancelled) return;

      const projects = projectsResult.status === 'fulfilled' ? projectsResult.value : null;
      if (!projects || projects.error) {
        setProjectsError(projects?.error || 'Failed to load projects');
        setAllProjects([]);
      } else {
        setProjectsError(null);
        setAllProjects(projects.options);
      }

      if (accessResult.status === 'fulfilled') {
        const logos = listLogos(accessResult.value);
        setLogoOptions(logos.map((logo) => ({ value: logo.logoId, label: logo.logoName })));
        const projectLogo = projects?.options.find((option) => option.value === defaultProjectId)?.logoId;
        const preferred = defaultLogoId?.trim() || projectLogo || '';
        const initialLogo = logos.some((logo) => logo.logoId === preferred)
          ? preferred
          : logos.length === 1
            ? logos[0].logoId
            : '';
        setLogoId(initialLogo);
        if (logos.length === 0) setLogoLoadError('No customer profiles are associated with your account.');
      } else {
        setLogoOptions([]);
        setLogoLoadError('Could not load customers.');
      }

      if (!cancelled) setProjectsLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, defaultProjectId, defaultLogoId, sourceConfigurationName]);

  const projectOptions = useMemo(
    () =>
      allProjects
        .filter((project) => project.logoId === logoId)
        .map((project) => ({ value: project.value, label: project.label })),
    [allProjects, logoId]
  );

  useEffect(() => {
    if (!open || projectsLoading) return;
    setProjectId((current) => {
      if (current && projectOptions.some((option) => option.value === current)) return current;
      if (defaultProjectId && projectOptions.some((option) => option.value === defaultProjectId)) {
        return defaultProjectId;
      }
      return projectOptions[0]?.value ?? '';
    });
  }, [open, projectsLoading, projectOptions, defaultProjectId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let ok = true;
    if (!logoId) {
      setLogoError('Select a customer');
      ok = false;
    } else {
      setLogoError(null);
    }
    if (!projectId) {
      setProjectError('Select a project');
      ok = false;
    } else {
      setProjectError(null);
    }
    const trimmedName = configName.trim();
    if (!trimmedName) {
      setNameError('Enter a configuration name');
      ok = false;
    } else {
      setNameError(null);
    }
    if (!ok) return;

    setSubmitting(true);
    try {
      await onSaveAs({ targetProjectId: projectId, name: trimmedName });
      onClose();
    } catch {
      /* Parent shows toast; keep dialog open */
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ConfiguratorFormDialog
      open={open}
      onClose={onClose}
      title="Save as..."
      onSubmit={(ev) => void handleSubmit(ev)}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={
              disablePrimary || projectsLoading || !!projectsError || !!logoLoadError || !logoId || submitting
            }
          >
            Save as...
          </Button>
        </>
      }
    >
      {projectsError ? <ConfiguratorDialogInlineError>{projectsError}</ConfiguratorDialogInlineError> : null}
      {logoLoadError ? <ConfiguratorDialogInlineError>{logoLoadError}</ConfiguratorDialogInlineError> : null}

      <Select
        label="Customer"
        required
        placeholder={projectsLoading ? 'Loading...' : 'Select customer'}
        options={logoOptions}
        value={logoId}
        onValueChange={(value) => {
          setLogoId(value);
          if (logoError) setLogoError(null);
        }}
        error={logoError ?? undefined}
        clearable={false}
        searchable={logoOptions.length > 8}
        disabled={projectsLoading || logoOptions.length === 0}
      />

      <Select
        label="Project"
        required
        placeholder={!logoId ? 'Select a customer first' : projectsLoading ? 'Loading...' : 'Select project'}
        options={projectOptions}
        value={projectId}
        onValueChange={(v) => {
          setProjectId(v);
          if (projectError) setProjectError(null);
        }}
        error={projectError ?? undefined}
        clearable={false}
        searchable
        disabled={projectsLoading || !!projectsError || !logoId}
      />

      <Input
        label="Configuration name"
        required
        value={configName}
        onChange={(e) => {
          setConfigName(e.target.value);
          if (nameError) setNameError(null);
        }}
        placeholder="Name for the new configuration"
        error={nameError ?? undefined}
      />
    </ConfiguratorFormDialog>
  );
}
