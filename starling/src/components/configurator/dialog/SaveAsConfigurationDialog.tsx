'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { Select } from '@/components/ui/Select/Select';
import { ConfiguratorFormDialog } from './ConfiguratorFormDialog';
import { ConfiguratorDialogInlineError } from './ConfiguratorDialogInlineError';
import { loadConfiguratorProjectSelectOptions } from '@/utils/configurator/projectSelectOptions';

export type SaveAsConfigurationPayload = {
  targetProjectId: string;
  name: string;
};

interface SaveAsConfigurationDialogProps {
  open: boolean;
  onClose: () => void;
  /** Project the configuration currently lives in — pre-selected in the dropdown. */
  defaultProjectId: string;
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
  sourceConfigurationName,
  onSaveAs,
  disablePrimary = false,
}: SaveAsConfigurationDialogProps) {
  const [projectOptions, setProjectOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const [projectId, setProjectId] = useState('');
  const [configName, setConfigName] = useState('');
  const [projectError, setProjectError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    async function loadProjects() {
      setProjectsLoading(true);
      setProjectsError(null);
      setProjectError(null);
      setNameError(null);
      setSubmitting(false);

      const defaultCopyName = `${sourceConfigurationName.trim() || 'Untitled'} (copy)`;
      setConfigName(defaultCopyName);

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
  }, [open, defaultProjectId, sourceConfigurationName]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let ok = true;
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
              disablePrimary || projectsLoading || !!projectsError || submitting
            }
          >
            Save as...
          </Button>
        </>
      }
    >
      {projectsError ? <ConfiguratorDialogInlineError>{projectsError}</ConfiguratorDialogInlineError> : null}

      <Select
        label="Project"
        required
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
