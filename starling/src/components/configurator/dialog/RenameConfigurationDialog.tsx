'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { ConfiguratorFormDialog } from './ConfiguratorFormDialog';

export type RenameConfigurationDialogMode = 'form' | 'notOwner';

type RenameConfigurationDialogProps = {
  open: boolean;
  onClose: () => void;
  mode: RenameConfigurationDialogMode | null;
  /** Current configuration name (form default). */
  currentName: string;
  configurationOwnerDisplayName?: string | null;
  configurationOwnerEmail?: string | null;
  onConfirmRename?: (name: string) => Promise<void>;
};

export function RenameConfigurationDialog({
  open,
  onClose,
  mode,
  currentName,
  configurationOwnerDisplayName,
  configurationOwnerEmail,
  onConfirmRename,
}: RenameConfigurationDialogProps) {
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || mode !== 'form') return;
    setName(currentName.trim() || '');
    setNameError(null);
    setSubmitting(false);
  }, [open, mode, currentName]);

  if (!open || !mode) return null;

  const title = 'Rename Configuration';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode !== 'form' || !onConfirmRename) {
      onClose();
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Enter a configuration name');
      return;
    }
    setNameError(null);
    if (trimmed === currentName.trim()) {
      onClose();
      return;
    }
    setSubmitting(true);
    try {
      await onConfirmRename(trimmed);
      onClose();
    } catch {
      /* Parent shows toast; keep dialog open */
    } finally {
      setSubmitting(false);
    }
  };

  const body =
    mode === 'form' ? (
      <Input
        label="Configuration name"
        required
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          if (nameError) setNameError(null);
        }}
        placeholder="Name for this configuration"
        error={nameError ?? undefined}
        autoFocus
      />
    ) : (
      <p className="text-sm font-medium leading-relaxed text-muted-foreground">
        Configurations can only be renamed by the user who created them. This configuration is owned by:{' '}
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
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Renaming…' : 'Rename'}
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
