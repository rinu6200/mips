import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { ConfiguratorSectionHeader } from '@/components/configurator/header/ConfiguratorSectionHeader';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { updateConfiguration } from '@/utils/configurator/api';
import { http } from '@/lib/http';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockPathname = '/configurator';

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, className }: any) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

const mockShowToast = jest.fn();
jest.mock('@/components/ui', () => ({
  Badge: ({ children, className }: any) => <span className={className}>{children}</span>,
  Button: ({ children, onClick, disabled, ...props }: any) => (
    <button onClick={onClick} disabled={disabled} {...props}>{children}</button>
  ),
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock('@/components/ui/Tooltip/Tooltip', () => ({
  Tooltip: ({ content, children }: any) => (
    <div data-tooltip={typeof content === 'string' ? content : undefined}>
      {children}
    </div>
  ),
}));

jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  UNTITLED_CONFIG_NAME: 'Untitled Config',
  useConfiguratorHeader: jest.fn(),
}));

jest.mock('@/utils/configurator/api', () => ({
  updateConfiguration: jest.fn(),
}));

jest.mock('@/lib/http', () => ({
  http: {
    post: jest.fn(),
  },
}));

jest.mock('@/utils/configurator/projectSession', () => ({
  readConfiguratorProjectTitleFromSession: jest.fn(() => 'Demo Project'),
  rememberConfiguratorProjectInSession: jest.fn(),
}));

jest.mock('@/components/configurator/header/ConfiguratorEditableTitle', () => ({
  ConfiguratorEditableTitle: ({ value, onCommit, trailingAction }: any) => (
    <div data-testid="editable-title">
      <span>{value}</span>
      <button type="button" onClick={() => onCommit('  Renamed Title  ')}>
        Commit Title
      </button>
      <button type="button" onClick={() => onCommit(value)}>
        Commit Same Title
      </button>
      {trailingAction}
    </div>
  ),
}));

jest.mock('@/components/configurator/ConfiguratorConfigActions', () => ({
  ConfiguratorConfigActions: ({
    onConfigurationDeleted,
    onConfigurationRenamed,
    onConfigurationMoved,
  }: any) => (
    <div data-testid="config-actions">
      <button type="button" onClick={() => onConfigurationDeleted('11111111-1111-4111-8111-111111111111')}>
        Trigger Delete
      </button>
      <button type="button" onClick={() => onConfigurationRenamed('11111111-1111-4111-8111-111111111111', 'Updated By Action')}>
        Trigger Rename
      </button>
      <button
        type="button"
        onClick={() =>
          onConfigurationMoved('11111111-1111-4111-8111-111111111111', {
            configurationId: '11111111-1111-4111-8111-111111111111',
            projectId: 'proj-target',
            projectNameSnapshot: 'Target Project',
          })
        }
      >
        Trigger Move
      </button>
      <button
        type="button"
        onClick={() =>
          onConfigurationMoved('other-id', {
            configurationId: 'other-id',
            projectId: 'proj-other',
          })
        }
      >
        Trigger NonMatching Move
      </button>
    </div>
  ),
}));

jest.mock('@/components/configurator/dialog/CreateNewConfigDialog', () => ({
  CreateNewConfigDialog: ({ open, onClose, onCreate }: any) =>
    open ? (
      <div role="dialog" aria-label="Create New Config Dialog">
        <button onClick={() => onCreate({ projectId: 'proj-1', ipId: 'M8500', name: 'NewCfg' })}>
          Submit New Config
        </button>
        <button onClick={onClose}>Close New Config</button>
      </div>
    ) : null,
}));

jest.mock('@/components/configurator/dialog/OpenProjectConfigsDialog', () => ({
  OpenProjectConfigsDialog: ({ open, onClose }: any) =>
    open ? (
      <div role="dialog" aria-label="Open Project Configs Dialog">
        <button onClick={onClose}>Close Project Configs</button>
      </div>
    ) : null,
}));

jest.mock('@/components/configurator/dialog/CreateProjectDialog', () => ({
  CreateProjectDialog: ({ open, onClose, onCreate }: any) =>
    open ? (
      <div role="dialog" aria-label="Create Project Dialog">
        <button
          onClick={() => {
            onCreate({ title: 'Brand New Project', description: 'Desc', colorTag: '#123456' }).catch(() => {});
          }}
        >
          Submit Create Project
        </button>
        <button onClick={onClose}>Close Create Project</button>
      </div>
    ) : null,
}));

describe('ConfiguratorSectionHeader', () => {
  const mockSetHeader = jest.fn();
  const mockInvokeSave = jest.fn();

  const defaultConfig = {
    title: 'Configurator Studio',
    subtitle: 'Manage projects and configurations',
    titleEditable: false,
    breadcrumbs: [
      { label: 'Home', href: '/customerportal' },
      { label: 'Studio' },
    ],
    createConfigHref: '/configurator/new',
    createConfigLabel: 'Create New Config',
    createConfigDisabled: false,
    createConfigDisabledReason: null,
    showSaveAction: false,
    saveActionLabel: 'Save',
    saveActionButtonText: null,
    titleLoading: false,
    showPreviewOnlyBadge: false,
    previewOnlyTooltip: null,
    studioSavedConfiguration: null,
    viewerEmail: 'user@mips.com',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/configurator';
    (useConfiguratorHeader as jest.Mock).mockReturnValue({
      config: { ...defaultConfig },
      setHeader: mockSetHeader,
      invokeSave: mockInvokeSave,
      formHasUnsavedChanges: false,
    });
  });

  it('renders hub header, disabled Create New Config tooltip, Preview Only badge, and handles Create Project flow', async () => {
    mockPathname = '/configurator';
    (useConfiguratorHeader as jest.Mock).mockReturnValue({
      config: {
        ...defaultConfig,
        showPreviewOnlyBadge: true,
        createConfigDisabled: true,
      },
      setHeader: mockSetHeader,
      invokeSave: mockInvokeSave,
      formHasUnsavedChanges: false,
    });

    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ projectId: 'proj-new', name: 'Brand New Project' }),
    });

    render(<ConfiguratorSectionHeader />);

    // Preview only badge + disabled Create New Config
    expect(screen.getByText(/preview only/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create New Config' })).toBeDisabled();

    // Open Create Project dialog
    fireEvent.click(screen.getByRole('button', { name: 'Create New Project' }));
    expect(screen.getByRole('dialog', { name: 'Create Project Dialog' })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Submit Create Project' }));
    });

    await waitFor(() => {
      expect(mockSetHeader).toHaveBeenCalledWith({
        createConfigDisabled: false,
        createConfigDisabledReason: null,
      });
      expect(mockPush).toHaveBeenCalledWith('/configurator/project/proj-new');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close Create Project' }));
    expect(screen.queryByRole('dialog', { name: 'Create Project Dialog' })).not.toBeInTheDocument();
  });

  it('handles Create Project API failure errors and missing field responses', async () => {
    mockPathname = '/configurator';

    render(<ConfiguratorSectionHeader />);
    fireEvent.click(screen.getByRole('button', { name: 'Create New Project' }));

    // 1. Server returns error detail
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ detail: 'Duplicate project name' }),
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Submit Create Project' }));
    });

    // 2. Server returns ok: true but missing projectId
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({}),
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Submit Create Project' }));
    });

    expect(mockPush).not.toHaveBeenCalled();
  });

  it('handles Create New Config dialog open, submit, and close', () => {
    mockPathname = '/configurator/project/proj-1';

    render(<ConfiguratorSectionHeader />);

    fireEvent.click(screen.getByRole('button', { name: 'Create New Config' }));
    expect(screen.getByRole('dialog', { name: 'Create New Config Dialog' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Submit New Config' }));
    expect(mockPush).toHaveBeenCalledWith('/configurator/project/proj-1/new?id=M8500&name=NewCfg');

    fireEvent.click(screen.getByRole('button', { name: 'Close New Config' }));
    expect(screen.queryByRole('dialog', { name: 'Create New Config Dialog' })).not.toBeInTheDocument();
  });

  it('renders studio route with editable title, Save action, Open dialog, and title commit success/error', async () => {
    const validUuid = '11111111-1111-4111-8111-111111111111';
    mockPathname = `/configurator/project/proj-1/${validUuid}`;
    (useConfiguratorHeader as jest.Mock).mockReturnValue({
      config: {
        ...defaultConfig,
        title: 'Core Config 1',
        titleEditable: true,
        showSaveAction: true,
        saveActionButtonText: 'Save Changes',
        studioSavedConfiguration: {
          configurationId: validUuid,
          ipDisplayName: 'M8500',
          status: 'draft',
          authorEmail: 'user@mips.com',
          authorDisplayName: 'User',
          createdAt: '2026-01-01',
          updatedAt: '2026-01-02',
        },
      },
      setHeader: mockSetHeader,
      invokeSave: mockInvokeSave,
      formHasUnsavedChanges: true,
    });

    (updateConfiguration as jest.Mock).mockResolvedValueOnce({ id: validUuid, name: 'Renamed Title' });

    render(<ConfiguratorSectionHeader />);

    // Save button enabled and triggers invokeSave
    const saveBtn = screen.getByRole('button', { name: 'Save Changes' });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);
    expect(mockInvokeSave).toHaveBeenCalled();

    // Commit same title -> no API call
    fireEvent.click(screen.getByRole('button', { name: 'Commit Same Title' }));
    expect(updateConfiguration).not.toHaveBeenCalled();

    // Commit new title -> updates header and calls updateConfiguration
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Commit Title' }));
    });
    await waitFor(() => {
      expect(updateConfiguration).toHaveBeenCalledWith(validUuid, { name: 'Renamed Title' });
      expect(mockShowToast).toHaveBeenCalledWith('Configuration renamed.', 'success');
    });

    // Commit title error -> reverts title and shows error toast
    (updateConfiguration as jest.Mock).mockRejectedValueOnce(new Error('Rename failed'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Commit Title' }));
    });
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Rename failed', 'error');
    });

    // Open project configs dialog and close
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('dialog', { name: 'Open Project Configs Dialog' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close Project Configs' }));
    expect(screen.queryByRole('dialog', { name: 'Open Project Configs Dialog' })).not.toBeInTheDocument();

    // Trigger ConfiguratorConfigActions callbacks
    fireEvent.click(screen.getByRole('button', { name: 'Trigger Rename' }));
    expect(mockSetHeader).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Updated By Action' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trigger NonMatching Move' }));
    expect(mockReplace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Move' }));
    expect(mockReplace).toHaveBeenCalledWith(`/configurator/project/proj-target/${validUuid}`);

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Delete' }));
    expect(mockPush).toHaveBeenCalledWith('/configurator/project/proj-1');
  });

  it('renders loading skeleton bars when titleLoading and titleEditable are true, and supports new route title commit', () => {
    mockPathname = '/configurator/project/proj-1/new';
    (useConfiguratorHeader as jest.Mock).mockReturnValue({
      config: {
        ...defaultConfig,
        title: 'Draft Config',
        titleEditable: true,
        titleLoading: true,
        subtitle: '',
      },
      setHeader: mockSetHeader,
      invokeSave: mockInvokeSave,
      formHasUnsavedChanges: false,
    });

    const { rerender } = render(<ConfiguratorSectionHeader />);
    expect(screen.queryByTestId('editable-title')).not.toBeInTheDocument();

    // Now test new route without configId when titleLoading is false
    (useConfiguratorHeader as jest.Mock).mockReturnValue({
      config: {
        ...defaultConfig,
        title: 'Draft Config',
        titleEditable: true,
        titleLoading: false,
      },
      setHeader: mockSetHeader,
      invokeSave: mockInvokeSave,
      formHasUnsavedChanges: false,
    });
    rerender(<ConfiguratorSectionHeader />);
    fireEvent.click(screen.getByRole('button', { name: 'Commit Title' }));
    expect(updateConfiguration).not.toHaveBeenCalled();

    // Test non-studio route with titleEditable to cover line 143
    mockPathname = '/configurator/other';
    (useConfiguratorHeader as jest.Mock).mockReturnValue({
      config: {
        ...defaultConfig,
        title: 'Project Title',
        titleEditable: true,
        titleLoading: false,
      },
      setHeader: mockSetHeader,
      invokeSave: mockInvokeSave,
      formHasUnsavedChanges: false,
    });
    rerender(<ConfiguratorSectionHeader />);
    fireEvent.click(screen.getByRole('button', { name: 'Commit Title' }));
    expect(mockSetHeader).toHaveBeenCalledWith({ title: 'Renamed Title' });
  });
});
