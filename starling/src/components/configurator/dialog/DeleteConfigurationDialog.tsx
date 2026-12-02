'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button/Button';
import { ConfiguratorFormDialog } from './ConfiguratorFormDialog';

export type DeleteConfigurationDialogMode = 'confirm' | 'notDraft' | 'notOwner';

type DeleteConfigurationDialogProps = {
  open: boolean;
  onClose: () => void;
  mode: DeleteConfigurationDialogMode | null;
  configurationName: string;
  /** Verbatim status string from the API (shown in notDraft mode). */
  configurationStatusDisplay?: string | null;
  /** Owner display name (notOwner mode). */
  configurationOwnerDisplayName?: string | null;
  /** Owner email (notOwner mode). */
  configurationOwnerEmail?: string | null;
  onConfirmDelete?: () => Promise<void>;
};

export function DeleteConfigurationDialog({
  open,
  onClose,
  mode,
  configurationName,
  configurationStatusDisplay,
  configurationOwnerDisplayName,
  configurationOwnerEmail,
  onConfirmDelete,
}: DeleteConfigurationDialogProps) {
  const [deleting, setDeleting] = useState(false);

  if (!open || !mode) return null;

  const title = 'Delete Configuration';

  const body =
    mode === 'confirm' ? (
      <p className="text-sm font-medium leading-relaxed text-muted-foreground">
        Permanently delete <span className="font-semibold text-foreground">{configurationName}</span>?
      </p>
    ) : mode === 'notDraft' ? (
      <div className="space-y-3 text-sm font-medium leading-relaxed text-muted-foreground">
        <p>
          Only configurations in <span className="font-semibold text-foreground">Draft</span> status can be
          deleted. This configuration is not a draft.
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
        Configurations can only be deleted by the user who created them. This configuration is owned by:{' '}
        <span className="font-semibold text-foreground">
          {configurationOwnerDisplayName?.trim() ? configurationOwnerDisplayName.trim() : '—'}{' '}
          {configurationOwnerEmail?.trim() ? configurationOwnerEmail.trim() : '—'}
        </span>
        .
      </p>
    );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode !== 'confirm' || !onConfirmDelete) {
      onClose();
      return;
    }
    setDeleting(true);
    try {
      await onConfirmDelete();
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <ConfiguratorFormDialog
      open={open}
      onClose={() => {
        if (!deleting) onClose();
      }}
      title={title}
      onSubmit={(ev) => void handleSubmit(ev)}
      footer={
        mode === 'confirm' ? (
          <>
            <Button type="button" variant="outline" onClick={onClose} disabled={deleting}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete'}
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
