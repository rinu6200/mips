import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfiguratorProjectPageClient } from '@/app/configurator/project/[projectId]/ConfiguratorProjectPageClient';
import { http } from '@/lib/http';
import { useRouter } from 'next/navigation';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';

jest.mock('next/navigation', () => ({
  useRouter: jest.fn(),
}));

jest.mock('@/lib/http', () => ({
  http: {
    get: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

const mockSetHeader = jest.fn();
jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  useConfiguratorHeader: () => ({
    setHeader: mockSetHeader,
    config: {
      title: 'Project Title',
    },
  }),
}));

jest.mock('@/components/configurator/landingPage/MyConfigsSection', () => ({
  MyConfigsSection: ({
    configs,
    onConfigurationDeleted,
    onConfigurationRenamed,
    onConfigurationMoved,
  }: any) => (
    <div data-testid="project-configs-section">
      <span>Configs: {configs.length}</span>
      {configs.map((c: any) => (
        <span key={c.id}>{c.configName || c.name}</span>
      ))}
      <button type="button" onClick={() => onConfigurationRenamed?.('cfg-1', 'Renamed Config')}>
        Mock Rename Cfg
      </button>
      <button type="button" onClick={() => onConfigurationRenamed?.('cfg-nonexistent', 'Nonexistent Config')}>
        Mock Rename Nonexistent Cfg
      </button>
      <button
        type="button"
        onClick={() =>
          onConfigurationMoved?.('cfg-1', {
            configurationId: 'cfg-1',
            name: 'Moved Inside Project',
            projectId: 'p100',
            ipId: 'ip8527',
            projectNameSnapshot: 'Project Omega',
          })
        }
      >
        Mock Move Same Project
      </button>
      <button
        type="button"
        onClick={() =>
          onConfigurationMoved?.('cfg-1', {
            configurationId: 'cfg-1',
            name: 'Moved Elsewhere',
            projectId: 'p-other',
            projectNameSnapshot: 'Other Project',
          })
        }
      >
        Mock Move Other Project
      </button>
      <button
        type="button"
        onClick={() =>
          onConfigurationMoved?.('cfg-1', {
            configurationId: 'cfg-1',
            name: 'Moved Without Snapshot',
            projectId: 'p-other-2',
            projectNameSnapshot: '',
          })
        }
      >
        Mock Move No Snapshot
      </button>
      <button type="button" onClick={() => onConfigurationDeleted?.('cfg-1')}>
        Mock Delete Cfg
      </button>
    </div>
  ),
}));

jest.mock('@/components/configurator/landingPage/IPDeliverablesSection', () => ({
  IPDeliverablesSection: () => <div data-testid="ip-deliverables-section">Deliverables Tab</div>,
}));

describe('ConfiguratorProjectPageClient Component', () => {
  const mockPush = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({
      push: mockPush,
    });
  });

  it('loads project details and configs, and renders tabs', async () => {
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/api/configurator/projects/p100')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            project: {
              projectId: 'p100',
              name: 'Project Omega',
              description: 'Omega description',
              color: 'teal',
              configurationsCount: 1,
            },
            configurations: [
              {
                configurationId: 'cfg-1',
                name: 'Omega Core',
                projectId: 'p100',
                ipId: 'ip8527',
                status: 'SAVED',
              },
            ],
          }),
        });
      }
      return Promise.reject(new Error('Unknown url'));
    });

    render(
      <ConfiguratorProjectPageClient
        projectId="p100"
        viewerEmail="user@mips.com"
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('project-configs-section')).toBeInTheDocument();
      expect(screen.getByText('Configs: 1')).toBeInTheDocument();
    });

    expect(mockSetHeader).toHaveBeenCalled();
  });

  it('switches to Settings tab and updates project details', async () => {
    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        project: {
          projectId: 'p100',
          name: 'Project Omega',
          description: 'Omega description',
          color: 'teal',
          configurationsCount: 0,
        },
        configurations: [],
      }),
    });

    (http.patch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        projectId: 'p100',
        name: 'Project Omega Renamed',
        description: 'New description',
        color: 'violet',
      }),
    });

    render(
      <ConfiguratorProjectPageClient
        projectId="p100"
        viewerEmail="user@mips.com"
      />
    );

    await waitFor(() => {
      expect(mockSetHeader).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Project Omega',
        })
      );
    });

    // Switch to Settings tab
    const settingsTab = screen.getByRole('button', { name: /Settings/i });
    await userEvent.click(settingsTab);

    // Edit Name, Description, and Color
    const nameInput = screen.getByDisplayValue('Project Omega');
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Project Omega Renamed');

    const descInput = screen.getByDisplayValue('Omega description');
    await userEvent.clear(descInput);
    await userEvent.type(descInput, 'Updated custom description');

    await userEvent.click(screen.getByRole('button', { name: 'Violet' }));

    // Click Save changes button
    const saveBtn = screen.getByRole('button', { name: /Save changes/i });
    await userEvent.click(saveBtn);

    await waitFor(() => {
      expect(http.patch).toHaveBeenCalledWith(
        expect.stringContaining('/api/configurator/projects/p100'),
        expect.objectContaining({
          name: 'Project Omega Renamed',
          description: 'Updated custom description',
          color: 'violet',
        })
      );
    });
  });

  it('handles project loading errors (HTTP error and missing required fields)', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ detail: 'Project not found' }),
    });

    const { rerender } = render(
      <ConfiguratorProjectPageClient projectId="p404" viewerEmail="user@mips.com" />
    );

    expect(await screen.findByText('Project not found')).toBeInTheDocument();

    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({}), // no detail
    });

    rerender(<ConfiguratorProjectPageClient projectId="p500" viewerEmail="user@mips.com" />);
    expect(await screen.findByText('Failed to load project (500)')).toBeInTheDocument();

    (http.get as jest.Mock).mockRejectedValueOnce('raw string get error');
    rerender(<ConfiguratorProjectPageClient projectId="praw" viewerEmail="user@mips.com" />);
    expect(await screen.findByText('Failed to load project')).toBeInTheDocument();

    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ project: {} }),
    });

    rerender(<ConfiguratorProjectPageClient projectId="p-bad" viewerEmail="user@mips.com" />);
    expect(
      await screen.findByText('Project response was missing required fields.')
    ).toBeInTheDocument();
  });

  it('handles MyConfigsSection callbacks and switching to IP Deliverables tab', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        project: {
          projectId: 'p100',
          name: 'Project Omega',
          color: 'blue',
          configurationCount: 1,
        },
        configurations: [
          {
            configurationId: 'cfg-1',
            name: 'Initial Config',
            projectId: 'p100',
            ipId: 'ip8527',
            status: 'SAVED',
          },
        ],
      }),
    });

    render(<ConfiguratorProjectPageClient projectId="p100" viewerEmail="user@mips.com" />);
    await screen.findByText('Initial Config');

    await userEvent.click(screen.getByRole('button', { name: 'Mock Rename Cfg' }));
    expect(screen.getByText('Renamed Config')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Mock Rename Nonexistent Cfg' }));
    expect(screen.getByText('Renamed Config')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Mock Move Same Project' }));
    expect(screen.getByText('Moved Inside Project')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Mock Move No Snapshot' }));
    expect(screen.getByText('Configs: 0')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Mock Move Other Project' }));
    expect(screen.getByText('Configs: 0')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Mock Delete Cfg' }));

    // Switch to IP Deliverables tab
    await userEvent.click(screen.getByRole('button', { name: /IP Deliverables/i }));
    expect(screen.getByTestId('ip-deliverables-section')).toBeInTheDocument();
  });

  it('validates settings form, handles dirty tab-switch warning, color selection, and patch error states', async () => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);

    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        project: {
          projectId: 'p100',
          name: 'Omega Project',
          description: 'Old description',
          color: 'teal',
          configurationCount: 1,
        },
        configurations: [{ configurationId: 'cfg-1', name: 'Cfg', projectId: 'p100', ipId: 'ip8527', status: 'DRAFT' }],
      }),
    });

    render(<ConfiguratorProjectPageClient projectId="p100" viewerEmail="user@mips.com" />);
    await screen.findByText('Configs: 1');

    await userEvent.click(screen.getByRole('button', { name: /Settings/i }));

    // Notice delete blocked banner when configurationCount > 0
    expect(screen.getByText(/has 1 saved config/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete project/i })).toBeDisabled();

    // Clear name -> validation error
    const nameInput = screen.getByDisplayValue('Omega Project');
    await userEvent.clear(nameInput);

    // Dirty warning banner + beforeunload handler
    expect(screen.getByText('You have unsaved changes.')).toBeInTheDocument();
    const unloadEv = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unloadEv);
    expect(unloadEv.defaultPrevented).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: /Save changes/i }));
    expect(screen.getByText('Project name is required.')).toBeInTheDocument();

    // Enter name, clear description to null, change color to Blue
    await userEvent.type(nameInput, 'Omega Updated');
    const descInput = screen.getByDisplayValue('Old description');
    await userEvent.clear(descInput);
    await userEvent.click(screen.getByRole('button', { name: 'Blue' }));

    // Patch fails with server detail
    (http.patch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ detail: 'Invalid project update' }),
    });
    await userEvent.click(screen.getByRole('button', { name: /Save changes/i }));
    expect(await screen.findByText('Invalid project update')).toBeInTheDocument();

    // Patch fails without detail (fallback status message)
    (http.patch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({}),
    });
    await userEvent.click(screen.getByRole('button', { name: /Save changes/i }));
    expect(await screen.findByText('Failed to save project (400)')).toBeInTheDocument();

    // Patch fails with non-Error throw
    (http.patch as jest.Mock).mockRejectedValueOnce('raw patch error');
    await userEvent.click(screen.getByRole('button', { name: /Save changes/i }));
    expect(await screen.findByText('Failed to save project')).toBeInTheDocument();

    // Patch ok: true but missing projectId/name
    (http.patch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });
    await userEvent.click(screen.getByRole('button', { name: /Save changes/i }));
    expect(
      await screen.findByText('Update succeeded, but response was missing required fields.')
    ).toBeInTheDocument();

    // Tab switch while dirty -> first confirm returns false (stays), second returns true (switches)
    await userEvent.click(screen.getByRole('button', { name: /Saved Configs/i }));
    expect(screen.getByText('Project settings')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Saved Configs/i }));
    expect(screen.getByTestId('project-configs-section')).toBeInTheDocument();

    confirmSpy.mockRestore();
  });

  it('handles project deletion failure and successful deletion redirect', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        project: {
          projectId: 'p-empty',
          name: 'Empty Project',
          configurationCount: 0,
        },
        configurations: [],
      }),
    });

    render(<ConfiguratorProjectPageClient projectId="p-empty" viewerEmail="user@mips.com" />);
    await waitFor(() => {
      expect(mockSetHeader).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Empty Project' })
      );
    });

    await userEvent.click(screen.getByRole('button', { name: /Settings/i }));

    // Open delete confirm dialog and test close button (line 294)
    const deleteTrigger = screen.getByRole('button', { name: /Delete project/i });
    await userEvent.click(deleteTrigger);
    expect(screen.getByText(/This will permanently delete/i)).toBeInTheDocument();
    const closeBtn = screen.getByRole('button', { name: 'Close' });
    await userEvent.click(closeBtn);
    await waitFor(() => {
      expect(screen.queryByText(/This will permanently delete/i)).not.toBeInTheDocument();
    });

    // Open delete confirm dialog and test cancel
    await userEvent.click(deleteTrigger);
    expect(screen.getByText(/This will permanently delete/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByText(/This will permanently delete/i)).not.toBeInTheDocument();
    });

    // Open again and fail delete
    await userEvent.click(screen.getByRole('button', { name: /Delete project/i }));
    (http.delete as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ detail: 'Cannot delete right now' }),
    });
    const submitBtns = screen.getAllByRole('button', { name: /Delete project/i });
    await userEvent.click(submitBtns[submitBtns.length - 1]);
    expect(await screen.findByText('Cannot delete right now')).toBeInTheDocument();

    // Open again and succeed delete
    await userEvent.click(screen.getByRole('button', { name: /Delete project/i }));
    (http.delete as jest.Mock).mockResolvedValueOnce({ ok: true });
    const submitBtns2 = screen.getAllByRole('button', { name: /Delete project/i });
    await userEvent.click(submitBtns2[submitBtns2.length - 1]);
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/configurator');
    });
  });
});
