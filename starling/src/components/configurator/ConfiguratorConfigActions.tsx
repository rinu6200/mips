'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MoreVertical } from 'lucide-react';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { useConfiguratorViewerEmail } from '@/components/configurator/ConfiguratorViewerContext';
import { SaveAsConfigurationDialog, type SaveAsConfigurationPayload } from '@/components/configurator/dialog/SaveAsConfigurationDialog';
import {
  OpenProjectConfigsDialog,
  type OpenProjectConfigsDialogProps,
} from '@/components/configurator/dialog/OpenProjectConfigsDialog';
import { DeleteConfigurationDialog, type DeleteConfigurationDialogMode} from '@/components/configurator/dialog/DeleteConfigurationDialog';
import { RenameConfigurationDialog, type RenameConfigurationDialogMode,} from '@/components/configurator/dialog/RenameConfigurationDialog';
import { MoveConfigurationDialog, type MoveConfigurationDialogMode,} from '@/components/configurator/dialog/MoveConfigurationDialog';
import { ConfigurationDetailsDialog } from '@/components/configurator/dialog/ConfigurationDetailsDialog';
import type { ConfiguratorConfigActionContext } from '@/types/configurator/configStudio/configuratorConfigActionsTypes';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';
import { configuratorEmbedNewConfigPath, configuratorProjectConfigUrl } from '@/utils/configurator/urls';
import {
  deleteConfiguration,
  duplicateConfiguration,
  updateConfiguration,
} from '@/utils/configurator/api';
import {
  getConfiguratorReadOnlyReason,
  isConfigurationStatusDraft,
  viewerOwnsConfiguration,
} from '@/utils/configurator/ownership';
import { Button, useToast } from '@/components/ui';
import {ConfiguratorDropdown, type ConfiguratorDropdownItem,} from '@/components/configurator/ConfiguratorDropdown';

export type ConfiguratorOpenAnotherConfigProps = Omit<OpenProjectConfigsDialogProps, 'open' | 'onClose'>;

export type ConfiguratorConfigActionsProps = {
  /**
   * Active configuration for menu actions. `configurationId` null hides save as/move/rename/delete
   * that require a persisted config (e.g. unsaved draft header).
   */
  context: ConfiguratorConfigActionContext | null;
  /** When set, shows “Open Another Config” and opens the picker for this project. */
  openAnotherConfig?: ConfiguratorOpenAnotherConfigProps | null;
  /** Extra items after the standard set (e.g. “Download” on IP deliverables rows). */
  trailingDropdownItems?: ConfiguratorDropdownItem[];
  align?: 'left' | 'right';
  triggerAriaLabel?: string;
  /** After a successful DELETE (e.g. refresh list or navigate away). */
  onConfigurationDeleted?: (configurationId: string) => void;
  /** After a successful PATCH rename (e.g. update hub row or studio header title). */
  onConfigurationRenamed?: (configurationId: string, name: string) => void;
  /** After Save as…. When set, skips navigating to the studio URL. */
  onConfigurationSavedAs?: (created: ConfigurationRead, name: string) => void;
  /**
   * After a successful move: source id was removed (draft delete); `updated` is the new row in the target project.
   * Implemented as save as → PATCH (name/configData) → delete source, matching published OpenAPI (no project on PATCH).
   */
  onConfigurationMoved?: (oldConfigurationId: string, updated: ConfigurationRead) => void;
  /**
   * Standard kebab items to show when a persisted config is in `context`.
   * Omit to keep the studio default (save as, rename, details, delete).
   */
  includeActions?: Array<'saveAs' | 'rename' | 'details' | 'delete' | 'createNew'>;
  /** Controlled Save as… dialog. Omit to keep the dialog internal to this menu. */
  saveAsOpen?: boolean;
  onSaveAsOpenChange?: (open: boolean) => void;
};

export function ConfiguratorConfigActions({
  context,
  openAnotherConfig,
  trailingDropdownItems = [],
  align = 'right',
  triggerAriaLabel = 'More actions',
  onConfigurationDeleted,
  onConfigurationRenamed,
  onConfigurationSavedAs,
  onConfigurationMoved,
  includeActions,
  saveAsOpen: saveAsOpenProp,
  onSaveAsOpenChange,
}: ConfiguratorConfigActionsProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const viewerEmail = useConfiguratorViewerEmail();
  const { runPersistPrepare, runAfterConfigurationPersist } = useConfiguratorHeader();

  const [openListOpen, setOpenListOpen] = useState(false);
  const [uncontrolledSaveAsOpen, setUncontrolledSaveAsOpen] = useState(false);
  const saveAsOpen = saveAsOpenProp ?? uncontrolledSaveAsOpen;
  const setSaveAsOpen = useCallback((open: boolean) => {
    if (saveAsOpenProp === undefined) setUncontrolledSaveAsOpen(open);
    onSaveAsOpenChange?.(open);
  }, [saveAsOpenProp, onSaveAsOpenChange]);
  const [moveDialogMode, setMoveDialogMode] = useState<MoveConfigurationDialogMode | null>(null);
  const [deleteDialogMode, setDeleteDialogMode] = useState<DeleteConfigurationDialogMode | null>(null);
  const [renameDialogMode, setRenameDialogMode] = useState<RenameConfigurationDialogMode | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const hasPersistedConfig = Boolean(context?.configurationId);
  const showAction = useCallback(
    (action: 'saveAs' | 'rename' | 'details' | 'delete') =>
      !includeActions || includeActions.includes(action),
    [includeActions]
  );

  const dropdownItems = useMemo((): ConfiguratorDropdownItem[] => {
    const items: ConfiguratorDropdownItem[] = [];

    if (openAnotherConfig) {
      items.push({
        label: 'Open Another Config',
        onClick: () => setOpenListOpen(true),
      });
    }

    if (includeActions?.includes('createNew')) {
      items.push({
        label: 'Create New Config',
        onClick: () => router.push(configuratorEmbedNewConfigPath()),
      });
    }

    if (hasPersistedConfig && context) {
      const isReadOnly =
        getConfiguratorReadOnlyReason(
          context.configurationStatus,
          context.authorEmail,
          viewerEmail
        ) !== null;

      if (showAction('saveAs')) {
        items.push({
          label: 'Save as...',
          onClick: () => setSaveAsOpen(true),
        });
      }
      if (showAction('rename') && !isReadOnly) {
        items.push({
          label: 'Rename',
          onClick: () => setRenameDialogMode('form'),
        });
      }
      if (showAction('details')) {
        items.push({
          label: 'Details',
          onClick: () => setDetailsOpen(true),
        });
      }
      if (showAction('delete')) {
        items.push({
          label: 'Delete',
          variant: 'danger',
          onClick: () => {
            const statusRaw = context.configurationStatus ?? '';
            if (!viewerOwnsConfiguration(context.authorEmail, viewerEmail)) {
              setDeleteDialogMode('notOwner');
              return;
            }
            if (!isConfigurationStatusDraft(statusRaw)) {
              setDeleteDialogMode('notDraft');
              return;
            }
            setDeleteDialogMode('confirm');
          },
        });
      }
    }

    items.push(...trailingDropdownItems);
    return items;
  }, [
    openAnotherConfig,
    hasPersistedConfig,
    context,
    trailingDropdownItems,
    viewerEmail,
    includeActions,
    router,
    setSaveAsOpen,
    showAction,
  ]);

  const handleConfirmRename = useCallback(
    async (name: string) => {
      const configId = context?.configurationId;
      if (!configId) {
        showToast('Missing configuration id.', 'error');
        throw new Error('Missing configuration id');
      }
      await updateConfiguration(configId, { name });
      showToast('Configuration renamed.', 'success');
      onConfigurationRenamed?.(configId, name);
    },
    [context, onConfigurationRenamed, showToast]
  );

  const handleConfirmMove = useCallback(
    async (targetProjectId: string) => {
      const configId = context?.configurationId;
      if (!configId) {
        showToast('Missing configuration id.', 'error');
        throw new Error('Missing configuration id');
      }
      if (targetProjectId === context?.projectId) {
        showToast('Choose a different project.', 'error');
        throw new Error('Same project');
      }
      const prep = await runPersistPrepare();
      if (!prep.ok) {
        showToast('Fix form errors before moving.', 'error');
        throw new Error('Form validation failed');
      }
      const created = await duplicateConfiguration(configId, { targetProjectId });
      const patchBody: { name?: string | null; configData?: Record<string, unknown> } = {};
      const nameTrim = context?.configurationName?.trim();
      if (nameTrim) patchBody.name = nameTrim;
      if (prep.hasFormPayload) patchBody.configData = prep.configData;
      let moved: ConfigurationRead = created;
      if (Object.keys(patchBody).length > 0) {
        moved = await updateConfiguration(created.configurationId, patchBody);
      }
      runAfterConfigurationPersist();
      await deleteConfiguration(configId);
      showToast('Configuration moved.', 'success');
      onConfigurationMoved?.(configId, moved);
    },
    [context, onConfigurationMoved, runAfterConfigurationPersist, runPersistPrepare, showToast]
  );

  const handleSaveAs = useCallback(
    async ({ targetProjectId, name }: SaveAsConfigurationPayload) => {
      const configId = context?.configurationId;
      if (!configId) {
        showToast('Unable to save as a new configuration.', 'error');
        throw new Error('Missing configuration id');
      }
      const prep = await runPersistPrepare();
      if (!prep.ok) {
        showToast('Fix form errors before saving as...', 'error');
        throw new Error('Form validation failed');
      }
      try {
        const created = await duplicateConfiguration(configId, { targetProjectId });
        const body: { name: string; configData?: Record<string, unknown> } = { name };
        if (prep.hasFormPayload) body.configData = prep.configData;
        const updated = await updateConfiguration(created.configurationId, body);
        runAfterConfigurationPersist();
        showToast(`Saved as: ${name}`, 'success');
        if (onConfigurationSavedAs) {
          onConfigurationSavedAs(updated, name);
        } else {
          router.replace(configuratorProjectConfigUrl(created.projectId, created.configurationId));
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to save as...';
        showToast(message, 'error');
        throw err instanceof Error ? err : new Error(message);
      }
    },
    [
      context,
      onConfigurationSavedAs,
      runPersistPrepare,
      runAfterConfigurationPersist,
      showToast,
      router,
    ]
  );

  const handleConfirmDelete = useCallback(async () => {
    const configId = context?.configurationId;
    if (!configId) {
      showToast('Missing configuration id.', 'error');
      return;
    }
    await deleteConfiguration(configId);
    showToast('Configuration deleted.', 'success');
    onConfigurationDeleted?.(configId);
  }, [context, onConfigurationDeleted, showToast]);

  if (dropdownItems.length === 0) {
    return null;
  }

  const saveAsDefaultProjectId = context?.projectId ?? '';
  const saveAsSourceName = context?.configurationName?.trim() || 'Untitled Config';

  return (
    <>
      <ConfiguratorDropdown
        align={align}
        trigger={
          <Button variant="ghost" size="sm" icon={MoreVertical} aria-label={triggerAriaLabel} />
        }
        items={dropdownItems}
      />

      {openAnotherConfig ? (
        <OpenProjectConfigsDialog
          open={openListOpen}
          onClose={() => setOpenListOpen(false)}
          {...openAnotherConfig}
        />
      ) : null}

      {hasPersistedConfig && context && showAction('saveAs') ? (
        <SaveAsConfigurationDialog
          open={saveAsOpen}
          onClose={() => setSaveAsOpen(false)}
          defaultProjectId={saveAsDefaultProjectId}
          defaultLogoId={context.logoId}
          sourceConfigurationName={saveAsSourceName}
          onSaveAs={handleSaveAs}
        />
      ) : null}

      {hasPersistedConfig && context && !includeActions ? (
        <MoveConfigurationDialog
          open={moveDialogMode !== null}
          onClose={() => setMoveDialogMode(null)}
          mode={moveDialogMode}
          currentProjectId={context.projectId}
          configurationName={context.configurationName.trim() || 'Untitled Config'}
          configurationStatusDisplay={context.configurationStatus ?? null}
          configurationOwnerDisplayName={context.authorDisplayName ?? null}
          configurationOwnerEmail={context.authorEmail ?? null}
          onConfirmMove={handleConfirmMove}
        />
      ) : null}

      {hasPersistedConfig && context && showAction('rename') ? (
        <RenameConfigurationDialog
          open={renameDialogMode !== null}
          onClose={() => setRenameDialogMode(null)}
          mode={renameDialogMode}
          currentName={context.configurationName.trim() || 'Untitled Config'}
          configurationOwnerDisplayName={context.authorDisplayName ?? null}
          configurationOwnerEmail={context.authorEmail ?? null}
          onConfirmRename={handleConfirmRename}
        />
      ) : null}

      {hasPersistedConfig && context && showAction('details') ? (
        <ConfigurationDetailsDialog
          open={detailsOpen}
          onClose={() => setDetailsOpen(false)}
          configurationName={context.configurationName.trim() || 'Untitled Config'}
          projectName={context.projectDisplayName ?? null}
          logoId={context.logoId ?? null}
          ipDisplayName={context.ipDisplayName ?? null}
          ownerDisplayName={context.authorDisplayName ?? null}
          ownerEmail={context.authorEmail ?? null}
          createdAt={context.configurationCreatedAt ?? null}
          updatedAt={context.configurationUpdatedAt ?? null}
        />
      ) : null}

      {showAction('delete') ? (
        <DeleteConfigurationDialog
          open={deleteDialogMode !== null}
          onClose={() => setDeleteDialogMode(null)}
          mode={deleteDialogMode}
          configurationName={context?.configurationName?.trim() || 'Untitled Config'}
          configurationStatusDisplay={context?.configurationStatus ?? null}
          configurationOwnerDisplayName={context?.authorDisplayName ?? null}
          configurationOwnerEmail={context?.authorEmail ?? null}
          onConfirmDelete={handleConfirmDelete}
        />
      ) : null}
    </>
  );
}

export type { ConfiguratorConfigActionContext } from '@/types/configurator/configStudio/configuratorConfigActionsTypes';
