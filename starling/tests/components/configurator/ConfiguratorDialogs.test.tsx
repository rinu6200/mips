import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfiguratorFormDialog } from '@/components/configurator/dialog/ConfiguratorFormDialog';
import { ConfiguratorDialogInlineError } from '@/components/configurator/dialog/ConfiguratorDialogInlineError';
import { CreateProjectDialog } from '@/components/configurator/dialog/CreateProjectDialog';
import { CreateNewConfigDialog } from '@/components/configurator/dialog/CreateNewConfigDialog';
import { DeleteConfigurationDialog } from '@/components/configurator/dialog/DeleteConfigurationDialog';
import { SaveAsConfigurationDialog } from '@/components/configurator/dialog/SaveAsConfigurationDialog';
import { MoveConfigurationDialog } from '@/components/configurator/dialog/MoveConfigurationDialog';
import { RenameConfigurationDialog } from '@/components/configurator/dialog/RenameConfigurationDialog';
import { ConfigurationDetailsDialog } from '@/components/configurator/dialog/ConfigurationDetailsDialog';
import { OpenProjectConfigsDialog } from '@/components/configurator/dialog/OpenProjectConfigsDialog';

jest.setTimeout(15000);

jest.mock('@/utils/configurator/projectSelectOptions', () => ({
  loadConfiguratorProjectSelectOptions: jest.fn().mockResolvedValue({
    options: [
      { value: 'p-1', label: 'Project Alpha' },
      { value: 'p-2', label: 'Project Beta' },
    ],
    error: null,
  }),
}));

jest.mock('@/utils/configurator/api', () => ({
  fetchIpAccess: jest.fn().mockResolvedValue({
    allowedIpTypes: [
      { ipId: 'ip-1', displayName: 'MIPS I8500', ipType: 'Core' },
    ],
  }),
  fetchConfiguratorProjectDetail: jest.fn().mockResolvedValue({
    projectId: 'p-1',
    name: 'Project Alpha',
    configurations: [
      {
        configurationId: 'cfg-1',
        name: 'Config One',
        ipId: 'ip-1',
        ipDisplayName: 'MIPS I8500',
        ownerDisplayName: 'Alice',
        status: 'draft',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
  }),
}));

describe('Configurator Dialog Components', () => {
  const projOpts = require('@/utils/configurator/projectSelectOptions');
  const ppaApi = require('@/utils/configurator/api');

  beforeEach(() => {
    jest.clearAllMocks();
    (projOpts.loadConfiguratorProjectSelectOptions as jest.Mock).mockResolvedValue({
      options: [
        { value: 'p-1', label: 'Project Alpha' },
        { value: 'p-2', label: 'Project Beta' },
      ],
      error: null,
    });
    (ppaApi.fetchIpAccess as jest.Mock).mockResolvedValue({
      allowedIpTypes: [
        { ipId: 'ip-1', displayName: 'MIPS I8500', ipType: 'Core' },
      ],
    });
    (ppaApi.fetchConfiguratorProjectDetail as jest.Mock).mockResolvedValue({
      projectId: 'p-1',
      name: 'Project Alpha',
      configurations: [
        {
          configurationId: 'cfg-1',
          name: 'Config One',
          ipId: 'ip-1',
          ipDisplayName: 'MIPS I8500',
          ownerDisplayName: 'Alice',
          status: 'draft',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
    });
  });

  describe('ConfiguratorFormDialog & ConfiguratorDialogInlineError', () => {
    it('returns null when open is false', () => {
      const { container } = render(
        <ConfiguratorFormDialog
          open={false}
          onClose={jest.fn()}
          title="Test Dialog"
          footer={<button>OK</button>}
          onSubmit={jest.fn()}
        >
          <div>Content</div>
        </ConfiguratorFormDialog>
      );
      expect(container.firstChild).toBeNull();
    });

    it('renders title, footer and children when open is true', () => {
      render(
        <ConfiguratorFormDialog
          open={true}
          onClose={jest.fn()}
          title="Modal Header"
          footer={<button>Confirm Action</button>}
          onSubmit={jest.fn()}
        >
          <div data-testid="dialog-inner">Inner text</div>
        </ConfiguratorFormDialog>
      );

      expect(screen.getByRole('heading', { name: 'Modal Header' })).toBeInTheDocument();
      expect(screen.getByText('Confirm Action')).toBeInTheDocument();
      expect(screen.getByTestId('dialog-inner')).toBeInTheDocument();
    });

    it('renders inline error message with children', () => {
      render(
        <ConfiguratorDialogInlineError>Something failed</ConfiguratorDialogInlineError>
      );
      expect(screen.getByText('Something failed')).toBeInTheDocument();
    });
  });

  describe('CreateProjectDialog', () => {
    it('validates required project name and handles submission', async () => {
      const handleCreate = jest.fn();
      const handleClose = jest.fn();

      render(
        <CreateProjectDialog open={true} onClose={handleClose} onCreate={handleCreate} />
      );

      const submitBtn = screen.getByRole('button', { name: /^Create project$/i });
      await userEvent.click(submitBtn);

      expect(screen.getByText('Project name is required')).toBeInTheDocument();
      expect(handleCreate).not.toHaveBeenCalled();

      // Enter name and select color
      const nameInput = screen.getByPlaceholderText(/Enter project name/i);
      await userEvent.type(nameInput, 'Rocket Chip Project');

      const descInput = screen.getByPlaceholderText(/Optional — add a short summary/i);
      await userEvent.type(descInput, 'A great project description');

      // Click blue color swatch
      const blueSwatch = screen.getByRole('button', { name: /Blue/i });
      await userEvent.click(blueSwatch);

      await userEvent.click(submitBtn);

      expect(handleCreate).toHaveBeenCalledWith({
        title: 'Rocket Chip Project',
        description: 'A great project description',
        colorTag: 'blue',
      });
    });

    it('handles create failure error message', async () => {
      const handleCreate = jest.fn().mockRejectedValue(new Error('Project already exists'));
      render(
        <CreateProjectDialog open={true} onClose={jest.fn()} onCreate={handleCreate} />
      );

      const nameInput = screen.getByPlaceholderText(/Enter project name/i);
      await userEvent.type(nameInput, 'Existing Project');

      const submitBtn = screen.getByRole('button', { name: /^Create project$/i });
      await userEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText('Project already exists')).toBeInTheDocument();
      });
    });
  });

  describe('CreateNewConfigDialog', () => {
    it('loads project options and handles configuration creation', async () => {
      const handleCreate = jest.fn();
      const handleClose = jest.fn();

      render(
        <CreateNewConfigDialog
          open={true}
          onClose={handleClose}
          defaultProjectId="p-1"
          onCreate={handleCreate}
        />
      );

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Create New Config' })).toBeInTheDocument();
      });

      // Provide config name
      const nameInput = screen.getByPlaceholderText(/Optional — defaults to Untitled Config/i);
      await userEvent.type(nameInput, 'Core-Config-1');

      const submitBtn = screen.getByRole('button', { name: 'Create New Config' });
      await userEvent.click(submitBtn);

      expect(handleCreate).toHaveBeenCalledWith({
        projectId: 'p-1',
        ipId: 'ip-1',
        name: 'Core-Config-1',
      });
      expect(handleClose).toHaveBeenCalled();
    });

    it('handles select changes and sorting in CreateNewConfigDialog', async () => {
      const ppaApi = require('@/utils/configurator/api');
      (ppaApi.fetchIpAccess as jest.Mock).mockResolvedValueOnce({
        allowedIpTypes: [
          { ipId: 'ip-z', displayName: 'Zebra IP', ipType: 'Core' },
          { ipId: 'ip-a', displayName: 'Alpha IP', ipType: 'Core' },
        ],
      });

      render(
        <CreateNewConfigDialog
          open={true}
          onClose={jest.fn()}
          defaultProjectId="p-1"
          onCreate={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getAllByText('Alpha IP').length).toBeGreaterThan(0);
      });

      // Find the select trigger buttons (Select component has button with role button)
      // Project trigger contains "Project Alpha"
      // IP/SoC trigger contains "Alpha IP"
      const buttons = screen.getAllByRole('button');
      const projectBtn = buttons.find((b) => b.textContent?.includes('Project Alpha'));
      expect(projectBtn).toBeDefined();
      if (projectBtn) {
        fireEvent.click(projectBtn);
        // Find dropdown option button for Project Beta
        const opt = screen.getByRole('button', { name: 'Project Beta' });
        fireEvent.click(opt);
      }

      const ipBtn = buttons.find((b) => b.textContent?.includes('Alpha IP'));
      expect(ipBtn).toBeDefined();
      if (ipBtn) {
        fireEvent.click(ipBtn);
        // Find dropdown option button for Zebra IP
        const opt = screen.getByRole('button', { name: 'Zebra IP' });
        fireEvent.click(opt);
      }
    });
  });

  describe('DeleteConfigurationDialog', () => {
    it('handles confirm mode and triggers onConfirmDelete', async () => {
      const handleConfirm = jest.fn().mockResolvedValue(undefined);
      const handleClose = jest.fn();

      render(
        <DeleteConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="confirm"
          configurationName="Core_v1"
          onConfirmDelete={handleConfirm}
        />
      );

      expect(screen.getByText(/Permanently delete/i)).toBeInTheDocument();
      expect(screen.getByText('Core_v1')).toBeInTheDocument();

      const deleteBtn = screen.getByRole('button', { name: /Delete/i });
      await userEvent.click(deleteBtn);

      expect(handleConfirm).toHaveBeenCalled();
      expect(handleClose).toHaveBeenCalled();
    });

    it('closes on form submit when mode is not confirm or onConfirmDelete is missing', () => {
      const handleClose = jest.fn();
      render(
        <DeleteConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="notDraft"
          configurationName="Core_v1"
        />
      );
      const form = document.querySelector('form');
      if (form) fireEvent.submit(form);
      expect(handleClose).toHaveBeenCalled();
    });

    it('triggers onClose via backdrop/cancel when not deleting', async () => {
      const handleClose = jest.fn();
      render(
        <DeleteConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="confirm"
          configurationName="Core_v1"
        />
      );
      const closeBtn = screen.getByRole('button', { name: 'Close' });
      fireEvent.click(closeBtn);
      expect(handleClose).toHaveBeenCalled();
    });

    it('renders notDraft mode message and close action', async () => {
      const handleClose = jest.fn();

      render(
        <DeleteConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="notDraft"
          configurationName="Core_v1"
          configurationStatusDisplay="Released"
        />
      );

      expect(screen.getByText(/Only configurations in/i)).toBeInTheDocument();
      expect(screen.getByText('Released')).toBeInTheDocument();

      const closeButtons = screen.getAllByRole('button', { name: /Close/i });
      await userEvent.click(closeButtons[closeButtons.length - 1]);
      expect(handleClose).toHaveBeenCalled();
    });

    it('renders notOwner mode message and close action', async () => {
      const handleClose = jest.fn();

      render(
        <DeleteConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="notOwner"
          configurationName="Core_v1"
          configurationOwnerDisplayName="Alice Smith"
        />
      );

      expect(screen.getByText(/Configurations can only be deleted by the user who created them/i)).toBeInTheDocument();
      expect(screen.getByText(/Alice Smith/i)).toBeInTheDocument();
    });
  });

  describe('SaveAsConfigurationDialog', () => {
    it('loads project options and handles duplicate submission', async () => {
      const handleSaveAs = jest.fn().mockResolvedValue(undefined);
      const handleClose = jest.fn();

      render(
        <SaveAsConfigurationDialog
          open={true}
          onClose={handleClose}
          defaultProjectId="p-1"
          sourceConfigurationName="MainCore"
          onSaveAs={handleSaveAs}
        />
      );

      await waitFor(() => {
        expect(screen.getByDisplayValue('MainCore (copy)')).toBeInTheDocument();
      });

      // Type into configuration name input (covers lines 165-166)
      const input = screen.getByDisplayValue('MainCore (copy)');
      await userEvent.clear(input);

      // Submit with empty name to trigger nameError (covers lines 101-102)
      const saveAsButton = screen.getByRole('button', { name: 'Save as...' });
      await userEvent.click(saveAsButton);
      expect(screen.getByText('Enter a configuration name')).toBeInTheDocument();

      // Type new name, clearing error
      await userEvent.type(input, 'MainCore (new copy)');

      // Open Project dropdown and select Project Beta (covers lines 151-152)
      const buttons = screen.getAllByRole('button');
      const projectBtn = buttons.find((b) => b.textContent?.includes('Project Alpha'));
      if (projectBtn) {
        fireEvent.click(projectBtn);
        const opt = screen.getByRole('button', { name: 'Project Beta' });
        fireEvent.click(opt);
      }

      await userEvent.click(saveAsButton);

      await waitFor(() => {
        expect(handleSaveAs).toHaveBeenCalledWith({
          targetProjectId: 'p-2',
          name: 'MainCore (new copy)',
        });
      });
    });
  });

  describe('MoveConfigurationDialog', () => {
    it('handles notOwner and notDraft modes', async () => {
      const handleClose = jest.fn();
      const { rerender } = render(
        <MoveConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="notOwner"
          currentProjectId="p-1"
          configurationName="Core_A"
          configurationOwnerDisplayName="Bob Dylan"
        />
      );

      expect(screen.getByText(/Configurations can only be moved by the user who created them/i)).toBeInTheDocument();

      rerender(
        <MoveConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="notDraft"
          currentProjectId="p-1"
          configurationName="Core_A"
          configurationStatusDisplay="Approved"
        />
      );

      expect(screen.getByText(/Only configurations in/i)).toBeInTheDocument();
      expect(screen.getByText('Approved')).toBeInTheDocument();
    });

    it('loads destination options and handles move submission', async () => {
      const handleMove = jest.fn().mockResolvedValue(undefined);
      const handleClose = jest.fn();
      const projOpts = require('@/utils/configurator/projectSelectOptions');

      (projOpts.loadConfiguratorProjectSelectOptions as jest.Mock).mockResolvedValueOnce({
        options: [
          { value: 'p-1', label: 'Project Alpha' },
          { value: 'p-2', label: 'Project Beta' },
          { value: 'p-3', label: 'Project Gamma' },
        ],
        error: null,
      });

      render(
        <MoveConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="form"
          currentProjectId="p-1"
          configurationName="Core_A"
          onConfirmMove={handleMove}
        />
      );

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Move to Project' })).toBeInTheDocument();
      });

      // Change destination project option to Project Gamma (covers lines 136-137)
      const buttons = screen.getAllByRole('button');
      const projectBtn = buttons.find((b) => b.textContent?.includes('Project Beta'));
      if (projectBtn) {
        fireEvent.click(projectBtn);
        const opt = screen.getByRole('button', { name: 'Project Gamma' });
        fireEvent.click(opt);
      }

      const moveBtn = screen.getByRole('button', { name: 'Move' });
      await userEvent.click(moveBtn);

      await waitFor(() => {
        expect(handleMove).toHaveBeenCalledWith('p-3');
      });
    });

    it('triggers onClose when close button clicked in MoveConfigurationDialog', () => {
      const handleClose = jest.fn();
      render(
        <MoveConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="form"
          currentProjectId="p-1"
          configurationName="Core_A"
          onConfirmMove={jest.fn()}
        />
      );
      const closeBtn = screen.getByRole('button', { name: 'Close' });
      fireEvent.click(closeBtn);
      expect(handleClose).toHaveBeenCalled();
    });

    it('closes on form submit when mode is not form or onConfirmMove is missing', () => {
      const handleClose = jest.fn();
      render(
        <MoveConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="notOwner"
          currentProjectId="p-1"
          configurationName="Core_A"
        />
      );
      const form = document.querySelector('form');
      if (form) fireEvent.submit(form);
      expect(handleClose).toHaveBeenCalled();
    });
  });

  describe('RenameConfigurationDialog', () => {
    it('handles notOwner mode', () => {
      render(
        <RenameConfigurationDialog
          open={true}
          onClose={jest.fn()}
          mode="notOwner"
          currentName="Core_A"
          configurationOwnerDisplayName="Charlie Brown"
        />
      );

      expect(screen.getByText(/Configurations can only be renamed by the user who created them/i)).toBeInTheDocument();
      expect(screen.getByText(/Charlie Brown/i)).toBeInTheDocument();
    });

    it('validates name input and handles rename confirmation', async () => {
      const handleRename = jest.fn().mockResolvedValue(undefined);
      const handleClose = jest.fn();

      render(
        <RenameConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="form"
          currentName="Core_A"
          onConfirmRename={handleRename}
        />
      );

      const input = screen.getByRole('textbox');
      await userEvent.clear(input);

      const saveBtn = screen.getByRole('button', { name: /Rename/i });
      await userEvent.click(saveBtn);

      expect(screen.getByText('Enter a configuration name')).toBeInTheDocument();
      expect(handleRename).not.toHaveBeenCalled();

      // Submit identical name to currentName -> should close without calling onConfirmRename
      await userEvent.type(input, 'Core_A');
      await userEvent.click(saveBtn);
      expect(handleClose).toHaveBeenCalled();
      expect(handleRename).not.toHaveBeenCalled();

      await userEvent.clear(input);
      await userEvent.type(input, 'Core_Renamed');
      await userEvent.click(saveBtn);

      await waitFor(() => {
        expect(handleRename).toHaveBeenCalledWith('Core_Renamed');
        expect(handleClose).toHaveBeenCalled();
      });
    });

    it('closes on form submit when mode is not form or onConfirmRename is missing', () => {
      const handleClose = jest.fn();
      render(
        <RenameConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="notOwner"
          currentName="Core_A"
        />
      );
      const form = document.querySelector('form');
      if (form) fireEvent.submit(form);
      expect(handleClose).toHaveBeenCalled();
    });

    it('triggers onClose when close button clicked and not submitting in RenameConfigurationDialog', () => {
      const handleClose = jest.fn();
      render(
        <RenameConfigurationDialog
          open={true}
          onClose={handleClose}
          mode="form"
          currentName="Core_A"
          onConfirmRename={jest.fn()}
        />
      );
      const closeBtn = screen.getByRole('button', { name: 'Close' });
      fireEvent.click(closeBtn);
      expect(handleClose).toHaveBeenCalled();
    });
  });

  describe('ConfigurationDetailsDialog', () => {
    it('renders detail metadata when open is true', () => {
      render(
        <ConfigurationDetailsDialog
          open={true}
          onClose={jest.fn()}
          configurationName="HighPerformance_Core"
          projectName="Automotive Project"
          ipDisplayName="MIPS I8500"
          ownerDisplayName="Dev Engineer"
          ownerEmail="dev@mips.com"
          createdAt="2026-02-01T10:00:00Z"
          updatedAt="2026-02-05T12:00:00Z"
        />
      );

      expect(screen.getByText('HighPerformance_Core')).toBeInTheDocument();
      expect(screen.getByText('Automotive Project')).toBeInTheDocument();
      expect(screen.getByText('MIPS I8500')).toBeInTheDocument();
      expect(screen.getByText(/Dev Engineer/i)).toBeInTheDocument();
    });
  });

  describe('OpenProjectConfigsDialog', () => {
    it('fetches project configurations and displays list', async () => {
      render(
        <OpenProjectConfigsDialog
          open={true}
          onClose={jest.fn()}
          projectId="p-1"
          projectName="Project Alpha"
          isNewConfigRoute={false}
          currentConfigId="cfg-1"
          currentTitle="Config One"
        />
      );

      await waitFor(() => {
        expect(screen.getByText(/Project Alpha/i)).toBeInTheDocument();
        expect(screen.getByText('Config One')).toBeInTheDocument();
      });
    });

    it('handles filter by IP type, different statuses, and error in OpenProjectConfigsDialog', async () => {
      const ppaApi = require('@/utils/configurator/api');
      (ppaApi.fetchConfiguratorProjectDetail as jest.Mock).mockResolvedValueOnce({
        projectId: 'p-1',
        name: 'Project Alpha',
        configurations: [
          {
            configurationId: 'cfg-1',
            name: 'Config One',
            ipId: 'ip-1',
            ipDisplayName: 'MIPS I8500',
            ownerDisplayName: 'Alice',
            status: 'requested', // Requested
            updatedAt: '2026-01-01T00:00:00Z',
          },
          {
            configurationId: 'cfg-2',
            name: 'Config Two',
            ipId: 'ip-2',
            ipDisplayName: 'MIPS P8700',
            ownerDisplayName: 'Bob',
            status: 'completed', // Complete
            updatedAt: '2026-01-02T00:00:00Z',
          },
          {
            configurationId: 'cfg-3',
            name: 'Config Three',
            ipId: 'ip-3',
            ipDisplayName: 'RISC-V',
            ownerDisplayName: 'Charlie',
            status: 'unknown_status', // N/A
            updatedAt: '2026-01-03T00:00:00Z',
          },
        ],
      });

      render(
        <OpenProjectConfigsDialog
          open={true}
          onClose={jest.fn()}
          projectId="p-1"
          projectName="Project Alpha"
          isNewConfigRoute={true}
          draftIpDisplay="MIPS I8500"
          currentTitle="In-Progress Draft"
          currentConfigId={null}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Config Three')).toBeInTheDocument();
      });

      // Click filter buttons: specific IP then 'all'
      const filterP8700 = screen.getByRole('button', { name: 'MIPS P8700' });
      await userEvent.click(filterP8700);

      const filterAll = screen.getByRole('button', { name: 'All' });
      await userEvent.click(filterAll);

      // Also test error branch
      (ppaApi.fetchConfiguratorProjectDetail as jest.Mock).mockRejectedValueOnce(new Error('Project fetch failed'));
      const { unmount } = render(
        <OpenProjectConfigsDialog
          open={true}
          onClose={jest.fn()}
          projectId="p-err"
          projectName="Project Err"
          isNewConfigRoute={false}
          currentConfigId={null}
          currentTitle=""
        />
      );
      await waitFor(() => {
        expect(screen.getByText('Project fetch failed')).toBeInTheDocument();
      });
      unmount();
    });
  });

  describe('Dialog error & validation branches', () => {
    it('covers project/IP load errors and empty submit validations across CreateNewConfigDialog, MoveConfigurationDialog, SaveAsConfigurationDialog, and RenameConfigurationDialog', async () => {
      const projOpts = require('@/utils/configurator/projectSelectOptions');
      const ppaApi = require('@/utils/configurator/api');

      (projOpts.loadConfiguratorProjectSelectOptions as jest.Mock).mockResolvedValueOnce({ options: [], error: 'Load proj err' });
      (ppaApi.fetchIpAccess as jest.Mock).mockRejectedValueOnce(new Error('ip err'));

      const { unmount: u1 } = render(
        <CreateNewConfigDialog
          open={true}
          onClose={jest.fn()}
          defaultProjectId={null}
          onCreate={jest.fn()}
        />
      );
      await waitFor(() => {
        expect(screen.getByText(/Load proj err/i)).toBeInTheDocument();
        expect(screen.getByText(/Could not load allowed IP types/i)).toBeInTheDocument();
      });
      const form1 = document.querySelector('form');
      if (form1) fireEvent.submit(form1);
      u1();

      // MoveConfigurationDialog: error + zero other projects
      (projOpts.loadConfiguratorProjectSelectOptions as jest.Mock).mockResolvedValueOnce({ options: [], error: 'Move proj err' });
      const { unmount: u2 } = render(
        <MoveConfigurationDialog
          open={true}
          mode="form"
          currentProjectId="p-1"
          configurationName="Cfg"
          onClose={jest.fn()}
          onConfirmMove={jest.fn()}
        />
      );
      await waitFor(() => {
        expect(screen.getByText(/Move proj err/i)).toBeInTheDocument();
      });
      const form2 = document.querySelector('form');
      if (form2) fireEvent.submit(form2);
      u2();

      (projOpts.loadConfiguratorProjectSelectOptions as jest.Mock).mockResolvedValueOnce({
        options: [{ value: 'p-1', label: 'Current' }],
        error: null,
      });
      const { unmount: u3 } = render(
        <MoveConfigurationDialog
          open={true}
          mode="form"
          currentProjectId="p-1"
          configurationName="Cfg"
          onClose={jest.fn()}
          onConfirmMove={jest.fn()}
        />
      );
      await waitFor(() => {
        expect(screen.getByText(/at least one other project/i)).toBeInTheDocument();
      });
      u3();

      // SaveAsConfigurationDialog: project load error disables submission.
      (projOpts.loadConfiguratorProjectSelectOptions as jest.Mock).mockResolvedValueOnce({ options: [], error: 'Dup proj err' });
      const { unmount: u4 } = render(
        <SaveAsConfigurationDialog
          open={true}
          defaultProjectId="p-1"
          sourceConfigurationName="   "
          onClose={jest.fn()}
          onSaveAs={jest.fn()}
        />
      );
      await waitFor(() => {
        expect(screen.getByText(/Dup proj err/i)).toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: 'Save as...' })).toBeDisabled();
      u4();
    });
  });
});
