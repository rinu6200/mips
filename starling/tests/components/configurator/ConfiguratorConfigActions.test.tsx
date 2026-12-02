import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfiguratorConfigActions, type ConfiguratorConfigActionContext } from '@/components/configurator/ConfiguratorConfigActions';
const mockRunPersistPrepare = jest.fn();
const mockRunAfterConfigurationPersist = jest.fn();
let mockViewerEmail: string | null = 'user@example.com';

jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  useConfiguratorHeader: () => ({
    config: { viewerEmail: mockViewerEmail },
    runPersistPrepare: mockRunPersistPrepare,
    runAfterConfigurationPersist: mockRunAfterConfigurationPersist,
  }),
}));

jest.mock('@/components/configurator/ConfiguratorViewerContext', () => ({
  useConfiguratorViewerEmail: () => mockViewerEmail,
}));

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: mockPush,
  }),
}));

const mockShowToast = jest.fn();
jest.mock('@/components/ui', () => {
  const actual = jest.requireActual('@/components/ui');
  return {
    ...actual,
    useToast: () => ({
      showToast: mockShowToast,
    }),
  };
});

jest.mock('@/utils/configurator/api', () => ({
  deleteConfiguration: jest.fn(),
  duplicateConfiguration: jest.fn(),
  updateConfiguration: jest.fn(),
}));

let capturedMoveHandler: ((targetProjectId: string) => Promise<void>) | null = null;
let capturedMoveClose: (() => void) | null = null;
let capturedRenameHandler: ((name: string) => Promise<void>) | null = null;
let capturedDeleteHandler: (() => Promise<void>) | null = null;
let capturedDuplicateHandler: ((payload: any) => Promise<void>) | null = null;

jest.mock('@/components/configurator/dialog/OpenProjectConfigsDialog', () => ({
  OpenProjectConfigsDialog: ({ open, onClose, ...props }: any) =>
    open ? (
      <div data-testid="mock-open-project-dialog">
        <span>Open Project Configs</span>
        <button onClick={onClose}>Close Open Project</button>
      </div>
    ) : null,
}));

jest.mock('@/components/configurator/dialog/SaveAsConfigurationDialog', () => ({
  SaveAsConfigurationDialog: ({ open, onClose, onSaveAs, defaultProjectId, sourceConfigurationName }: any) => {
    capturedDuplicateHandler = onSaveAs;
    return open ? (
      <div data-testid="mock-save-as-dialog">
        <span>Save as: {sourceConfigurationName}</span>
        <button onClick={() => onSaveAs({ targetProjectId: defaultProjectId || 'p-target', name: 'Copy of Config' })}>
          Trigger Save As
        </button>
        <button onClick={onClose}>Close Save As</button>
      </div>
    ) : null;
  },
}));

jest.mock('@/components/configurator/dialog/MoveConfigurationDialog', () => ({
  MoveConfigurationDialog: ({ open, onClose, onConfirmMove, mode, currentProjectId }: any) => {
    capturedMoveHandler = onConfirmMove;
    capturedMoveClose = onClose;
    return open ? (
      <div data-testid="mock-move-dialog">
        <span>Move Mode: {mode}</span>
        <button onClick={() => onConfirmMove('p-same')}>Move to Same Project</button>
        <button onClick={() => onConfirmMove('p-diff')}>Move to Diff Project</button>
        <button onClick={onClose}>Close Move</button>
      </div>
    ) : null;
  },
}));

jest.mock('@/components/configurator/dialog/RenameConfigurationDialog', () => ({
  RenameConfigurationDialog: ({ open, onClose, onConfirmRename, mode, currentName }: any) => {
    capturedRenameHandler = onConfirmRename;
    return open ? (
      <div data-testid="mock-rename-dialog">
        <span>Rename Mode: {mode} ({currentName})</span>
        <button onClick={() => onConfirmRename('New Renamed Name')}>Confirm Rename</button>
        <button onClick={onClose}>Close Rename</button>
      </div>
    ) : null;
  },
}));

jest.mock('@/components/configurator/dialog/ConfigurationDetailsDialog', () => ({
  ConfigurationDetailsDialog: ({ open, onClose, configurationName }: any) =>
    open ? (
      <div data-testid="mock-details-dialog">
        <span>Details: {configurationName}</span>
        <button onClick={onClose}>Close Details</button>
      </div>
    ) : null,
}));

jest.mock('@/components/configurator/dialog/DeleteConfigurationDialog', () => ({
  DeleteConfigurationDialog: ({ open, onClose, onConfirmDelete, mode, configurationName }: any) => {
    capturedDeleteHandler = onConfirmDelete;
    return open ? (
      <div data-testid="mock-delete-dialog">
        <span>Delete Mode: {mode} ({configurationName})</span>
        <button onClick={onConfirmDelete}>Confirm Delete</button>
        <button onClick={onClose}>Close Delete</button>
      </div>
    ) : null;
  },
}));

import * as api from '@/utils/configurator/api';

function renderWithContext(
  ui: React.ReactElement,
  contextOverrides: {
    runPersistPrepare?: () => Promise<any>;
    runAfterConfigurationPersist?: () => void;
    viewerEmail?: string | null;
  } = {}
) {
  mockViewerEmail = contextOverrides.viewerEmail !== undefined ? contextOverrides.viewerEmail : 'user@example.com';
  if (contextOverrides.runPersistPrepare) {
    mockRunPersistPrepare.mockImplementation(contextOverrides.runPersistPrepare);
  } else {
    mockRunPersistPrepare.mockResolvedValue({ ok: true, configData: { key: 'val' }, hasFormPayload: true });
  }
  if (contextOverrides.runAfterConfigurationPersist) {
    mockRunAfterConfigurationPersist.mockImplementation(contextOverrides.runAfterConfigurationPersist);
  } else {
    mockRunAfterConfigurationPersist.mockReset();
  }

  return render(ui);
}

describe('ConfiguratorConfigActions', () => {
  const baseContext: ConfiguratorConfigActionContext = {
    projectId: 'p-1',
    configurationId: 'cfg-1',
    configurationName: 'Test Config',
    configurationStatus: 'draft',
    authorEmail: 'user@example.com',
    authorDisplayName: 'User Name',
    projectDisplayName: 'Test Project',
    ipDisplayName: 'MIPS P5600',
    configurationCreatedAt: '2026-01-01',
    configurationUpdatedAt: '2026-01-02',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    capturedMoveHandler = null;
    capturedRenameHandler = null;
    capturedDeleteHandler = null;
    capturedDuplicateHandler = null;
  });

  it('renders null when there are no dropdown items (context is null and no extras)', () => {
    const { container } = renderWithContext(
      <ConfiguratorConfigActions context={null} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('opens and closes OpenProjectConfigsDialog when openAnotherConfig is provided', async () => {
    renderWithContext(
      <ConfiguratorConfigActions
        context={null}
        openAnotherConfig={{ currentProjectId: 'p-1', onSelectConfiguration: jest.fn() } as any}
      />
    );

    const trigger = screen.getByRole('button', { name: /More actions/i });
    await userEvent.click(trigger);

    const openAnotherBtn = screen.getByText('Open Another Config');
    await userEvent.click(openAnotherBtn);

    expect(screen.getByTestId('mock-open-project-dialog')).toBeInTheDocument();

    await userEvent.click(screen.getByText('Close Open Project'));
    expect(screen.queryByTestId('mock-open-project-dialog')).toBeNull();
  });

  it('handles Save as Copy (duplicate) flow successfully', async () => {
    (api.duplicateConfiguration as jest.Mock).mockResolvedValue({
      configurationId: 'cfg-new',
      projectId: 'p-target',
    });
    (api.updateConfiguration as jest.Mock).mockResolvedValue({
      configurationId: 'cfg-new',
      projectId: 'p-target',
    });

    const runAfterPersist = jest.fn();

    renderWithContext(
      <ConfiguratorConfigActions context={baseContext} />,
      { runAfterConfigurationPersist: runAfterPersist }
    );

    const trigger = screen.getByRole('button', { name: /More actions/i });
    await userEvent.click(trigger);

    await userEvent.click(screen.getByText('Save as...'));
    expect(screen.getByTestId('mock-save-as-dialog')).toBeInTheDocument();

    await userEvent.click(screen.getByText('Trigger Save As'));

    await waitFor(() => {
      expect(api.duplicateConfiguration).toHaveBeenCalledWith('cfg-1', { targetProjectId: 'p-1' });
      expect(api.updateConfiguration).toHaveBeenCalledWith('cfg-new', {
        name: 'Copy of Config',
        configData: { key: 'val' },
      });
      expect(runAfterPersist).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith('Saved as: Copy of Config', 'success');
      expect(mockReplace).toHaveBeenCalledWith('/configurator/project/p-target/cfg-new');
    });
  });

  it('handles Save as Copy validation failure and API errors', async () => {
    const runPersistPrepareFail = jest.fn().mockResolvedValue({ ok: false });

    renderWithContext(
      <ConfiguratorConfigActions context={baseContext} />,
      { runPersistPrepare: runPersistPrepareFail }
    );

    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    await userEvent.click(screen.getByText('Save as...'));

    expect(capturedDuplicateHandler).toBeTruthy();
    await expect(capturedDuplicateHandler!({ targetProjectId: 'p-target', name: 'Copy' })).rejects.toThrow('Form validation failed');
    expect(mockShowToast).toHaveBeenCalledWith('Fix form errors before saving as...', 'error');
  });

  it('handles Save as Copy error when duplicateConfiguration throws', async () => {
    (api.duplicateConfiguration as jest.Mock).mockRejectedValue(new Error('Network error on dup'));

    renderWithContext(<ConfiguratorConfigActions context={baseContext} />);

    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    await userEvent.click(screen.getByText('Save as...'));

    expect(capturedDuplicateHandler).toBeTruthy();
    await expect(capturedDuplicateHandler!({ targetProjectId: 'p-target', name: 'Copy' })).rejects.toThrow('Network error on dup');
    expect(mockShowToast).toHaveBeenCalledWith('Network error on dup', 'error');

    await userEvent.click(screen.getByText('Close Save As'));
    expect(screen.queryByTestId('mock-save-as-dialog')).toBeNull();
  });

  it('handles Rename dialog when user is owner and confirms rename successfully', async () => {
    const onRenamed = jest.fn();
    (api.updateConfiguration as jest.Mock).mockResolvedValue({ configurationId: 'cfg-1' });

    renderWithContext(
      <ConfiguratorConfigActions
        context={baseContext}
        onConfigurationRenamed={onRenamed}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    await userEvent.click(screen.getByText('Rename'));

    expect(screen.getByText(/Rename Mode: form/i)).toBeInTheDocument();

    await userEvent.click(screen.getByText('Confirm Rename'));

    await waitFor(() => {
      expect(api.updateConfiguration).toHaveBeenCalledWith('cfg-1', { name: 'New Renamed Name' });
      expect(mockShowToast).toHaveBeenCalledWith('Configuration renamed.', 'success');
      expect(onRenamed).toHaveBeenCalledWith('cfg-1', 'New Renamed Name');
    });
  });

  it('hides Rename for a non-owner and offers Save as instead', async () => {
    renderWithContext(
      <ConfiguratorConfigActions
        context={{ ...baseContext, authorEmail: 'other@example.com' }}
      />,
      { viewerEmail: 'viewer@example.com' }
    );

    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    expect(screen.queryByText('Rename')).toBeNull();
    expect(screen.getByText('Save as...')).toBeInTheDocument();
  });

  it('opens Details dialog and closes it', async () => {
    renderWithContext(<ConfiguratorConfigActions context={baseContext} />);

    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    await userEvent.click(screen.getByText('Details'));

    expect(screen.getByTestId('mock-details-dialog')).toBeInTheDocument();

    await userEvent.click(screen.getByText('Close Details'));
    expect(screen.queryByTestId('mock-details-dialog')).toBeNull();
  });

  it('handles Delete flow: mode is notOwner if user is not author', async () => {
    renderWithContext(
      <ConfiguratorConfigActions
        context={{ ...baseContext, authorEmail: 'other@example.com' }}
      />,
      { viewerEmail: 'viewer@example.com' }
    );

    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    await userEvent.click(screen.getByText('Delete'));

    expect(screen.getByText(/Delete Mode: notOwner/i)).toBeInTheDocument();
  });

  it('handles Delete flow: mode is notDraft if status is published/committed', async () => {
    renderWithContext(
      <ConfiguratorConfigActions
        context={{ ...baseContext, configurationStatus: 'committed' }}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    await userEvent.click(screen.getByText('Delete'));

    expect(screen.getByText(/Delete Mode: notDraft/i)).toBeInTheDocument();
  });

  it('handles Delete flow: mode is confirm and executes delete', async () => {
    const onDeleted = jest.fn();
    (api.deleteConfiguration as jest.Mock).mockResolvedValue(undefined);

    renderWithContext(
      <ConfiguratorConfigActions
        context={baseContext}
        onConfigurationDeleted={onDeleted}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    await userEvent.click(screen.getByText('Delete'));

    expect(screen.getByText(/Delete Mode: confirm/i)).toBeInTheDocument();

    await userEvent.click(screen.getByText('Confirm Delete'));

    await waitFor(() => {
      expect(api.deleteConfiguration).toHaveBeenCalledWith('cfg-1');
      expect(mockShowToast).toHaveBeenCalledWith('Configuration deleted.', 'success');
      expect(onDeleted).toHaveBeenCalledWith('cfg-1');
    });

    await userEvent.click(screen.getByText('Close Delete'));
    expect(screen.queryByTestId('mock-delete-dialog')).toBeNull();
  });

  it('renders trailing dropdown items and triggers their callbacks', async () => {
    const customClick = jest.fn();
    renderWithContext(
      <ConfiguratorConfigActions
        context={baseContext}
        trailingDropdownItems={[{ label: 'Custom Item', onClick: customClick }]}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    const customItem = screen.getByText('Custom Item');
    expect(customItem).toBeInTheDocument();

    await userEvent.click(customItem);
    expect(customClick).toHaveBeenCalled();
  });

  it('handles move flow including validation, same project check, and full move lifecycle', async () => {
    const onMoved = jest.fn();
    (api.duplicateConfiguration as jest.Mock).mockResolvedValue({ configurationId: 'cfg-dup', projectId: 'p-target' });
    (api.updateConfiguration as jest.Mock).mockResolvedValue({ configurationId: 'cfg-dup', projectId: 'p-target', name: 'Test Config' });
    (api.deleteConfiguration as jest.Mock).mockResolvedValue(undefined);

    renderWithContext(
      <ConfiguratorConfigActions
        context={baseContext}
        onConfigurationMoved={onMoved}
      />
    );

    expect(capturedMoveHandler).toBeTruthy();

    // 1. Same project error
    await expect(capturedMoveHandler!('p-1')).rejects.toThrow('Same project');
    expect(mockShowToast).toHaveBeenCalledWith('Choose a different project.', 'error');

    // 2. Successful move
    await capturedMoveHandler!('p-target');
    expect(api.duplicateConfiguration).toHaveBeenCalledWith('cfg-1', { targetProjectId: 'p-target' });
    expect(api.updateConfiguration).toHaveBeenCalledWith('cfg-dup', {
      name: 'Test Config',
      configData: { key: 'val' },
    });
    expect(api.deleteConfiguration).toHaveBeenCalledWith('cfg-1');
    expect(mockShowToast).toHaveBeenCalledWith('Configuration moved.', 'success');
    expect(onMoved).toHaveBeenCalledWith('cfg-1', expect.objectContaining({ configurationId: 'cfg-dup' }));
  });

  it('handles move flow when prep fails', async () => {
    const runPersistPrepareFail = jest.fn().mockResolvedValue({ ok: false });

    renderWithContext(
      <ConfiguratorConfigActions context={baseContext} />,
      { runPersistPrepare: runPersistPrepareFail }
    );

    expect(capturedMoveHandler).toBeTruthy();
    await expect(capturedMoveHandler!('p-target')).rejects.toThrow('Form validation failed');
    expect(mockShowToast).toHaveBeenCalledWith('Fix form errors before moving.', 'error');
  });

  it('handles handlers when configurationId is missing or empty', async () => {
    // 1. Delete with missing configId
    renderWithContext(
      <ConfiguratorConfigActions
        context={null}
        openAnotherConfig={{ currentProjectId: 'p-1', onSelectConfiguration: jest.fn() } as any}
      />
    );
    expect(capturedDeleteHandler).toBeTruthy();
    await capturedDeleteHandler!();
    expect(mockShowToast).toHaveBeenCalledWith('Missing configuration id.', 'error');

    // 2. Render with mutable context to capture handlers
    const mutableContext = { ...baseContext };
    renderWithContext(
      <ConfiguratorConfigActions
        context={mutableContext}
        openAnotherConfig={{ currentProjectId: 'p-1', onSelectConfiguration: jest.fn() } as any}
      />
    );

    const dupHandler = capturedDuplicateHandler!;
    const renameHandler = capturedRenameHandler!;
    const moveHandler = capturedMoveHandler!;

    // Mutate configurationId to empty string
    (mutableContext as any).configurationId = '';

    await expect(dupHandler({ targetProjectId: 'p-target', name: 'Test' })).rejects.toThrow('Missing configuration id');
    expect(mockShowToast).toHaveBeenCalledWith('Unable to save as a new configuration.', 'error');

    await expect(renameHandler('New Name')).rejects.toThrow('Missing configuration id');
    expect(mockShowToast).toHaveBeenCalledWith('Missing configuration id.', 'error');

    await expect(moveHandler('p-target')).rejects.toThrow('Missing configuration id');
    expect(mockShowToast).toHaveBeenCalledWith('Missing configuration id.', 'error');
  });

  it('handles onClose callbacks for all dialogs', async () => {
    renderWithContext(<ConfiguratorConfigActions context={baseContext} />);

    // Open Rename dialog
    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    await userEvent.click(screen.getByText('Rename'));
    expect(screen.getByTestId('mock-rename-dialog')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Close Rename'));
    expect(screen.queryByTestId('mock-rename-dialog')).toBeNull();

    // Open Save as dialog
    await userEvent.click(screen.getByRole('button', { name: /More actions/i }));
    await userEvent.click(screen.getByText('Save as...'));
    expect(screen.getByTestId('mock-save-as-dialog')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Close Save As'));
    expect(screen.queryByTestId('mock-save-as-dialog')).toBeNull();

    // Call capturedMoveClose
    expect(capturedMoveClose).toBeTruthy();
    act(() => {
      capturedMoveClose!();
    });
  });
});
