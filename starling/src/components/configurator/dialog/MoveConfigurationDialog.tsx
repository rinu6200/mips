'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button/Button';
import { Select } from '@/components/ui/Select/Select';
import { ConfiguratorFormDialog } from './ConfiguratorFormDialog';
import { ConfiguratorDialogInlineError } from './ConfiguratorDialogInlineError';
import { loadConfiguratorProjectSelectOptions } from '@/utils/configurator/projectSelectOptions';

export type MoveConfigurationDialogMode = 'form' | 'notOwner' | 'notDraft';

type MoveConfigurationDialogProps = {
  open: boolean;
  onClose: () => void;
  mode: MoveConfigurationDialogMode | null;
  /** Project the configuration currently belongs to (excluded from destination list). */
  currentProjectId: string;
  configurationName: string;
  /** Verbatim status (shown in notDraft mode). */
  configurationStatusDisplay?: string | null;
  configurationOwnerDisplayName?: string | null;
  configurationOwnerEmail?: string | null;
  onConfirmMove?: (targetProjectId: string) => Promise<void>;
};

export function MoveConfigurationDialog({
  open,
  onClose,
  mode,
  currentProjectId,
  configurationName,
  configurationStatusDisplay,
  configurationOwnerDisplayName,
  configurationOwnerEmail,
  onConfirmMove,
}: MoveConfigurationDialogProps) {
  const [projectOptions, setProjectOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectId, setProjectId] = useState('');
  const [projectError, setProjectError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || mode !== 'form') return;

    let cancelled = false;

    async function loadProjects() {
      setProjectsLoading(true);
      setProjectsError(null);
      setProjectError(null);
      setSubmitting(false);

      const { options: allOpts, error } = await loadConfiguratorProjectSelectOptions({
        ensureProjectId: currentProjectId,
      });

      if (cancelled) return;

      if (error) {
        setProjectsError(error);
        setProjectOptions([]);
        setProjectId('');
      } else {
        const destinations = allOpts.filter((o) => o.value !== currentProjectId);
        setProjectOptions(destinations);

        if (destinations.length === 0) {
          setProjectId('');
          setProjectsError('You need at least one other project to move this configuration.');
        } else {
          setProjectsError(null);
          setProjectId(destinations[0]?.value ?? '');
        }
      }

      if (!cancelled) setProjectsLoading(false);
    }

    void loadProjects();
    return () => {
      cancelled = true;
    };
  }, [open, mode, currentProjectId]);

  if (!open || !mode) return null;

  const title = 'Move to Project';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode !== 'form' || !onConfirmMove) {
      onClose();
      return;
    }
    if (!projectId) {
      setProjectError('Select a project');
      return;
    }
    /* istanbul ignore next */
    if (projectId === currentProjectId) {
      setProjectError('Choose a different project than the current one');
      return;
    }
    setProjectError(null);
    setSubmitting(true);
    try {
      await onConfirmMove(projectId);
      onClose();
    } catch {
      /* Parent shows toast; keep dialog open */
    } finally {
      setSubmitting(false);
    }
  };

  const displayName = configurationName.trim() || 'Untitled Config';

  const body =
    mode === 'form' ? (
      <div className="space-y-4">
        <p className="text-sm font-medium leading-relaxed text-muted-foreground">
          Select the project that should contain{' '}
          <span className="font-semibold text-foreground">{displayName}</span>. A copy is created in
          that project (same as Save as…), then this draft is removed from the current project.
        </p>
        {projectsError ? <ConfiguratorDialogInlineError>{projectsError}</ConfiguratorDialogInlineError> : null}
        {!projectsError ? (
          <Select
            label="Destination project"
            required
            placeholder={projectsLoading ? 'Loading…' : 'Select project'}
            options={projectOptions}
            value={projectId}
            onValueChange={(v) => {
              setProjectId(v);
              if (projectError) setProjectError(null);
            }}
            error={projectError ?? undefined}
            clearable={false}
            searchable
            disabled={projectsLoading || projectOptions.length === 0}
          />
        ) : null}
      </div>
    ) : mode === 'notDraft' ? (
      <div className="space-y-3 text-sm font-medium leading-relaxed text-muted-foreground">
        <p>
          Only configurations in <span className="font-semibold text-foreground">Draft</span> status can be
          moved. This configuration is not a draft.
        </p>
        <p className="rounded-lg border border-border bg-muted px-3 py-2 text-foreground">
          <span className="text-muted-foreground">Status:</span>{' '}
          <span className="font-semibold text-foreground">
            {configurationStatusDisplay?.trim() ? configurationStatusDisplay : '—'}
          </span>
        </p>
      </div>
    ) : (
      <p className="text-sm font-medium leading-relaxed text-muted-foreground">
        Configurations can only be moved by the user who created them. This configuration is owned by:{' '}
        <span className="font-semibold text-foreground">
          {configurationOwnerDisplayName?.trim() ? configurationOwnerDisplayName.trim() : '—'}{' '}
          {configurationOwnerEmail?.trim() ? configurationOwnerEmail.trim() : '—'}
        </span>
        .
      </p>
    );

  return (
    <ConfiguratorFormDialog
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={title}
      onSubmit={(ev) => void handleSubmit(ev)}
      footer={
        mode === 'form' ? (
          <>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting || projectsLoading || !!projectsError || projectOptions.length === 0}
            >
              {submitting ? 'Moving…' : 'Move'}
            </Button>
          </>
        ) : (
          <Button type="button" variant="primary" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {body}
    </ConfiguratorFormDialog>
  );
}
