import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfiguratorStudioWorkspace } from '@/components/configurator/ConfiguratorStudioWorkspace';
import { useRouter } from 'next/navigation';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { useToast } from '@/components/ui';
import { createNewConfig, updateConfiguration, duplicateConfiguration } from '@/utils/configurator/api';

jest.mock('next/navigation', () => ({
  useRouter: jest.fn(),
  useSearchParams: () => new URLSearchParams(),
}));

let mockHeaderConfig = {
  title: 'My Custom Config',
  isTitleEditable: true,
  isDirty: false,
  isSaving: false,
};
let mockFormHasUnsavedChanges = false;
let mockFormHasValidationErrors = false;
const mockRegisterSaveHandler = jest.fn();
const mockRunPersistPrepare = jest.fn();
const mockRunAfterConfigurationPersist = jest.fn();
const mockRequestScrollToSection = jest.fn();

jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  UNTITLED_CONFIG_NAME: 'Untitled Configuration',
  useConfiguratorHeader: () => ({
    config: mockHeaderConfig,
    registerSaveHandler: mockRegisterSaveHandler,
    runPersistPrepare: mockRunPersistPrepare,
    formHasUnsavedChanges: mockFormHasUnsavedChanges,
    formHasValidationErrors: mockFormHasValidationErrors,
    runAfterConfigurationPersist: mockRunAfterConfigurationPersist,
    requestScrollToSection: mockRequestScrollToSection,
  }),
}));

const mockShowToast = jest.fn();
jest.mock('@/components/ui', () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock('@/utils/configurator/api', () => ({
  createNewConfig: jest.fn(),
  updateConfiguration: jest.fn(),
  duplicateConfiguration: jest.fn(),
}));

jest.mock('@/components/configurator/ppa/PpaAnalyticsTab', () => ({
  PpaAnalyticsTab: () => <div data-testid="ppa-analytics-tab">PPA Content</div>,
}));

jest.mock('@/components/configurator/dv/DvSubmissionTab', () => ({
  DvSubmissionTab: () => <div data-testid="dv-submission-tab">DV Content</div>,
}));

jest.mock('@/hooks/configurator/usePpaApi', () => ({
  usePpaApi: () => ({ authorize: jest.fn() }),
}));

jest.mock('@/utils/configurator/ppa/acquireIpdbToken', () => ({
  hasCachedIpdbAccount: () => false,
}));

jest.mock('@/components/configurator/dialog/SaveAsConfigurationDialog', () => ({
  SaveAsConfigurationDialog: ({ open, onClose, onSaveAs }: any) =>
    open ? (
      <div role="dialog" aria-label="Save As Config Dialog">
        <button
          type="button"
          onClick={() => {
            onSaveAs({ targetProjectId: 'proj-target', name: 'Copy Config' }).catch(() => {});
          }}
        >
          Confirm Save As
        </button>
        <button type="button" onClick={onClose}>
          Close Save As
        </button>
      </div>
    ) : null,
}));

describe('ConfiguratorStudioWorkspace Component', () => {
  const mockPush = jest.fn();
  const mockReplace = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({
      push: mockPush,
      replace: mockReplace,
    });
    mockRunPersistPrepare.mockResolvedValue({
      ok: true,
      configData: {},
    });
    mockFormHasUnsavedChanges = false;
    mockFormHasValidationErrors = false;
  });

  it('renders all studio tabs and children in the IP Config Editor tab', () => {
    render(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId="cfg-1"
        ipId="i8500"
        formId="I8500"
        tabsLocked={false}
      >
        <div data-testid="editor-child">Config Editor View</div>
      </ConfiguratorStudioWorkspace>
    );

    expect(screen.getByRole('tab', { name: /IP Config Editor/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /PPA Analytics/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Atlas Explorer/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /DV Submission/i })).toBeInTheDocument();
    expect(screen.getByTestId('editor-child')).toBeInTheDocument();
  });

  it('navigates to unlocked studio tabs', async () => {
    mockRunPersistPrepare.mockResolvedValue({
      ok: true,
      configData: {},
    });

    render(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId="cfg-1"
        ipId="i8500"
        formId="I8500"
        tabsLocked={false}
        studioConfiguration={{
          configurationId: 'cfg-1',
          name: 'Saved',
          projectId: 'proj-1',
          status: 'DRAFT',
          ipId: 'i8500',
          data: {},
        } as any}
      >
        <div>Editor View</div>
      </ConfiguratorStudioWorkspace>
    );

    // Click PPA tab
    const ppaTab = screen.getByRole('tab', { name: /PPA Analytics/i });
    await userEvent.click(ppaTab);
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/configurator/project/proj-1/cfg-1?tab=ppa'
    );

    // Click DV tab
    const dvTab = screen.getByRole('tab', { name: /DV Submission/i });
    await userEvent.click(dvTab);
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/configurator/project/proj-1/cfg-1?tab=dv'
    );

    // Click Atlas tab
    const atlasTab = screen.getByRole('tab', { name: /Atlas Explorer/i });
    await userEvent.click(atlasTab);
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/configurator/project/proj-1/cfg-1?tab=atlas'
    );
  });

  it('registers save handler and saves new draft configuration', async () => {
    let capturedSaveHandler: (() => Promise<void>) | null = null;
    mockRegisterSaveHandler.mockImplementation((handler: any) => {
      capturedSaveHandler = handler;
      return () => {};
    });

    mockRunPersistPrepare.mockResolvedValue({
      ok: true,
      configData: { l2_cache: true },
    });

    (createNewConfig as jest.Mock).mockResolvedValueOnce({
      configurationId: 'new-cfg-123',
    });

    render(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId={null}
        ipId="i8500"
        formId="I8500"
        tabsLocked={true}
      >
        <div>New Config Draft</div>
      </ConfiguratorStudioWorkspace>
    );

    expect(mockRegisterSaveHandler).toHaveBeenCalled();
    expect(capturedSaveHandler).toBeTruthy();

    // Execute save handler
    await capturedSaveHandler!();

    expect(createNewConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'proj-1',
        ipId: 'i8500',
        name: 'My Custom Config',
        configData: { l2_cache: true },
      })
    );
    expect(mockShowToast).toHaveBeenCalledWith(
      'Configuration saved: My Custom Config',
      'success'
    );
    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining('/configurator/project/proj-1/new-cfg-123')
    );
  });

  it('updates existing configuration when viewer owns config', async () => {
    let capturedSaveHandler: (() => Promise<void>) | null = null;
    mockRegisterSaveHandler.mockImplementation((handler: any) => {
      capturedSaveHandler = handler;
      return () => {};
    });

    mockRunPersistPrepare.mockResolvedValue({
      ok: true,
      hasFormPayload: true,
      configData: { fmax: 1200 },
    });

    (updateConfiguration as jest.Mock).mockResolvedValueOnce({
      configurationId: 'cfg-1',
      name: 'Updated Name',
      updatedAt: '2026-11-11T00:00:00Z',
    });

    render(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId="cfg-1"
        ipId="i8500"
        formId="I8500"
        tabsLocked={false}
        readOnlyReason={null}
      >
        <div>Saved Config</div>
      </ConfiguratorStudioWorkspace>
    );

    await capturedSaveHandler!();

    expect(updateConfiguration).toHaveBeenCalledWith(
      'cfg-1',
      expect.objectContaining({
        name: 'My Custom Config',
        configData: { fmax: 1200 },
      })
    );
    expect(mockShowToast).toHaveBeenCalledWith('Configuration updated.', 'success');
  });

  it('registers a beforeunload warning and locks feature tabs while the form is dirty', async () => {
    mockFormHasUnsavedChanges = true;

    render(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId="cfg-1"
        ipId="i8500"
        formId="I8500"
        tabsLocked={false}
      >
        <div>Editor</div>
      </ConfiguratorStudioWorkspace>
    );

    // Dispatch beforeunload
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);

    const ppaTab = screen.getByRole('tab', { name: /PPA Analytics/i });
    expect(ppaTab).toHaveAttribute('aria-disabled', 'true');
    expect(ppaTab).toHaveAttribute('aria-label', 'PPA Analytics. Save config to access this feature');
    await userEvent.click(ppaTab);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('handles validation and API error paths for createNewConfig and updateConfiguration', async () => {
    let capturedSaveHandler: (() => Promise<void>) | null = null;
    mockRegisterSaveHandler.mockImplementation((handler: any) => {
      capturedSaveHandler = handler;
      return () => {};
    });

    // 1. New config validation failed
    mockRunPersistPrepare.mockResolvedValueOnce({ ok: false });
    const { rerender } = render(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId={null}
        ipId="i8500"
        formId="I8500"
        tabsLocked={true}
      >
        <div>Draft</div>
      </ConfiguratorStudioWorkspace>
    );
    await capturedSaveHandler!();
    expect(mockShowToast).toHaveBeenCalledWith('Fix form errors before saving.', 'error');

    // 2. New config API throws
    mockRunPersistPrepare.mockResolvedValueOnce({ ok: true, configData: {} });
    (createNewConfig as jest.Mock).mockRejectedValueOnce(new Error('Create API error'));
    await capturedSaveHandler!();
    expect(mockShowToast).toHaveBeenCalledWith('Create API error', 'error');

    // 3. Saved mode missing configId
    rerender(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId={null}
        ipId="i8500"
        formId="I8500"
        tabsLocked={false}
      >
        <div>No ID</div>
      </ConfiguratorStudioWorkspace>
    );
    await capturedSaveHandler!();
    expect(mockShowToast).toHaveBeenCalledWith('Missing configuration id.', 'error');

    // 4. Saved mode validation failed & API error
    rerender(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId="cfg-1"
        ipId="i8500"
        formId="I8500"
        tabsLocked={false}
        readOnlyReason={null}
      >
        <div>Owner Saved</div>
      </ConfiguratorStudioWorkspace>
    );
    mockRunPersistPrepare.mockResolvedValueOnce({ ok: false });
    await capturedSaveHandler!();
    expect(mockShowToast).toHaveBeenCalledWith('Fix form errors before updating.', 'error');

    mockRunPersistPrepare.mockResolvedValueOnce({ ok: true, hasFormPayload: false, configData: {} });
    (updateConfiguration as jest.Mock).mockRejectedValueOnce(new Error('Update API error'));
    await capturedSaveHandler!();
    expect(mockShowToast).toHaveBeenCalledWith('Update API error', 'error');
  });

  it('opens duplicate dialog for non-owner save and handles duplicate as copy success/error', async () => {
    let capturedSaveHandler: (() => Promise<void>) | null = null;
    mockRegisterSaveHandler.mockImplementation((handler: any) => {
      capturedSaveHandler = handler;
      return () => {};
    });

    mockFormHasUnsavedChanges = true;
    render(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId="cfg-shared"
        ipId="i8500"
        formId="I8500"
        tabsLocked={false}
        readOnlyReason="not-owner"
        sourceConfigurationName="Shared Design"
      >
        <div>Non-owner view</div>
      </ConfiguratorStudioWorkspace>
    );

    expect(screen.getByRole('status')).toHaveTextContent(/You cannot edit a configuration you don't own/i);

    // Saving a read-only configuration opens the Save As dialog.
    await act(async () => {
      await capturedSaveHandler!();
    });
    expect(screen.getByRole('dialog', { name: 'Save As Config Dialog' })).toBeInTheDocument();

    // Validation failed on duplicate
    mockRunPersistPrepare.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Save As' }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Fix form errors before saving as...', 'error');
    });

    // API failure on duplicate
    mockRunPersistPrepare.mockResolvedValueOnce({ ok: true, hasFormPayload: true, configData: { a: 1 } });
    (duplicateConfiguration as jest.Mock).mockRejectedValueOnce(new Error('Copy error'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Save As' }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Copy error', 'error');
    });

    // Success duplicate
    mockRunPersistPrepare.mockResolvedValueOnce({ ok: true, hasFormPayload: true, configData: { a: 1 } });
    (duplicateConfiguration as jest.Mock).mockResolvedValueOnce({
      configurationId: 'cfg-copy-1',
      projectId: 'proj-target',
    });
    (updateConfiguration as jest.Mock).mockResolvedValueOnce({});
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Save As' }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Saved as: Copy Config', 'success');
      expect(mockReplace).toHaveBeenCalledWith('/configurator/project/proj-target/cfg-copy-1');
    });

    // Close dialog
    fireEvent.click(screen.getByRole('button', { name: 'Close Save As' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Save As Config Dialog' })).not.toBeInTheDocument();
    });
  });

  it('prevents switching tabs when formHasValidationErrors is true or tabsLocked is true', () => {
    mockFormHasValidationErrors = true;

    render(
      <ConfiguratorStudioWorkspace
        projectId="proj-1"
        configId="cfg-1"
        ipId="i8500"
        formId="I8500"
        tabsLocked={true}
      >
        <div>Locked Tabs</div>
      </ConfiguratorStudioWorkspace>
    );

    const ppaTab = screen.getByRole('tab', { name: /PPA Analytics/i });
    expect(ppaTab).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(ppaTab);
    expect(ppaTab).toHaveAttribute('aria-selected', 'false');
  });
});
