import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { ConfiguratorSavedConfigPageClient } from '@/app/configurator/project/[projectId]/[configId]/ConfiguratorSavedConfigPageClient';
import { ConfiguratorNewConfigPageClient } from '@/app/configurator/project/[projectId]/new/ConfiguratorNewConfigPageClient';
import { getConfiguration, fetchConfiguratorProjectDetail, fetchIpAccess } from '@/utils/configurator/api';
import {
  readConfiguratorProjectTitleFromSession,
  rememberConfiguratorProjectInSession,
} from '@/utils/configurator/projectSession';
import { notFound, useRouter } from 'next/navigation';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';

jest.mock('next/navigation', () => ({
  notFound: jest.fn(),
  useRouter: jest.fn(),
}));

jest.mock('@/utils/configurator/api', () => ({
  getConfiguration: jest.fn(),
  fetchConfiguratorProjectDetail: jest.fn(),
  fetchIpAccess: jest.fn(),
}));

const mockSetHeader = jest.fn();
jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  UNTITLED_CONFIG_NAME: 'Untitled Configuration',
  useConfiguratorHeader: () => ({
    setHeader: mockSetHeader,
    config: {
      title: 'Current Title',
    },
  }),
}));

jest.mock('@/components/configurator/ConfiguratorStudioWorkspace', () => ({
  ConfiguratorStudioWorkspace: ({ children, formId }: any) => (
    <div data-testid="studio-workspace">
      <span>Studio Form: {formId}</span>
      {children}
    </div>
  ),
}));

jest.mock('@/components/formConfigurator/FormRenderer', () => ({
  __esModule: true,
  default: ({ formId }: any) => <div data-testid="form-renderer">{formId}</div>,
}));

jest.mock('@/components/visualConfigurator/SocConfigurator', () => ({
  __esModule: true,
  default: () => <div data-testid="visual-configurator">Visual Configurator</div>,
}));

jest.mock('@/utils/configurator/projectSession', () => ({
  readConfiguratorProjectTitleFromSession: jest.fn().mockReturnValue(null),
  rememberConfiguratorProjectInSession: jest.fn(),
}));

describe('Configurator Saved and New Config Page Clients', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchConfiguratorProjectDetail as jest.Mock).mockReset();
    (fetchIpAccess as jest.Mock).mockReset();
    (fetchConfiguratorProjectDetail as jest.Mock).mockResolvedValue({
      project: { projectId: 'p1', name: 'Project 1', logoId: 'logo-1' },
    });
    (fetchIpAccess as jest.Mock).mockResolvedValue({
      allowedIpTypesByLogo: {
        'logo-1': {
          logoId: 'logo-1',
          logoName: 'Logo One',
          allowedIpTypes: [
            { ipId: 'ip8527', displayName: 'I8500' },
            { ipId: 'ipRavenDrive', displayName: 'Raven Drive' },
          ],
        },
      },
      entraGroupDisplayNames: [],
    });
    (useRouter as jest.Mock).mockReturnValue({
      push: jest.fn(),
    });
  });

  describe('ConfiguratorSavedConfigPageClient', () => {
    it('loads configuration and renders studio workspace for valid I8500 config', async () => {
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-1',
        projectId: 'p1',
        ipId: 'ip8527',
        ipDisplayName: 'I8500',
        name: 'My Saved I8500',
        authorEmail: 'user@mips.com',
        configData: { isa: '32' },
        data: {},
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-1"
        />
      );

      await waitFor(() => {
        expect(screen.getByTestId('studio-workspace')).toBeInTheDocument();
        expect(screen.getByText('Studio Form: I8500')).toBeInTheDocument();
      });

      expect(mockSetHeader).toHaveBeenCalled();
    });

    it('shows error if configuration belongs to different project', async () => {
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-1',
        projectId: 'p2', // Mismatch!
        ipId: 'ip8527',
        ipDisplayName: 'I8500',
        name: 'My Saved I8500',
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-1"
        />
      );

      await waitFor(() => {
        expect(
          screen.getByText('This configuration does not belong to this project.')
        ).toBeInTheDocument();
      });
    });

    it('shows error if configuration has no ipId', async () => {
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-1',
        projectId: 'p1',
        ipId: '', // Empty IP ID!
        name: 'Empty IP Config',
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-1"
        />
      );

      await waitFor(() => {
        expect(
          screen.getByText('This configuration has no IP type assigned.')
        ).toBeInTheDocument();
      });
    });

    it('calls notFound when resolveFormRouteId returns null', async () => {
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-1',
        projectId: 'p1',
        ipId: 'unknown-ip-id',
        ipDisplayName: 'UNKNOWN_IP_NAME_XYZ',
        name: 'Unknown IP Config',
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-1"
        />
      );

      await waitFor(() => {
        expect(notFound).toHaveBeenCalled();
      });
    });

    it('handles getConfiguration failure and displays loadError', async () => {
      (getConfiguration as jest.Mock).mockRejectedValueOnce(new Error('Network error on load'));

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-1"
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Network error on load')).toBeInTheDocument();
      });
    });

    it('merges persisted configData into form values when formRouteId is registered', async () => {
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-1',
        projectId: 'p1',
        ipId: 'ip8527',
        ipDisplayName: 'I8500',
        name: 'Saved with ConfigData',
        authorEmail: 'user@mips.com',
        configData: { isa: '64' },
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-1"
        />
      );

      await waitFor(() => {
        expect(screen.getByTestId('studio-workspace')).toBeInTheDocument();
        expect(screen.getByTestId('form-renderer')).toBeInTheDocument();
      });
    });

    it('renders VisualConfiguratorPage when formRouteId is RavenDrive (not in formRegistry)', async () => {
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-raven',
        projectId: 'p1',
        ipId: 'ipRavenDrive',
        ipDisplayName: 'Raven Drive',
        name: 'Saved Raven Config',
        authorEmail: 'user@mips.com',
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-raven"
        />
      );

      await waitFor(() => {
        expect(screen.getByTestId('studio-workspace')).toBeInTheDocument();
        expect(screen.getByTestId('visual-configurator')).toBeInTheDocument();
      });
    });

    it('falls back to session or "Project" label and uses projectNameSnapshot', async () => {
      (readConfiguratorProjectTitleFromSession as jest.Mock).mockReturnValueOnce(null);
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-snap',
        projectId: 'p1',
        ipId: 'ip8527',
        ipDisplayName: 'I8500',
        name: 'Config with Snapshot',
        projectNameSnapshot: 'Snapshot Project Name',
        authorEmail: 'other@mips.com',
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName={null}
          configId="cfg-snap"
        />
      );

      await waitFor(() => {
        expect(screen.getByTestId('studio-workspace')).toBeInTheDocument();
      });

      expect(mockSetHeader).toHaveBeenCalledWith(
        expect.objectContaining({
          saveActionButtonText: 'Save as...',
          breadcrumbs: expect.arrayContaining([
            expect.objectContaining({ label: 'Snapshot Project Name' }),
          ]),
        })
      );
    });

    it('handles non-Error rejection and fallback error message', async () => {
      (getConfiguration as jest.Mock).mockRejectedValueOnce('string-error');

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-err"
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Failed to load configuration')).toBeInTheDocument();
      });
    });

    it('ignores async results or rejections if unmounted while loading', async () => {
      let resolveConfig!: (v: any) => void;
      (getConfiguration as jest.Mock).mockReturnValueOnce(
        new Promise((r) => { resolveConfig = r; })
      );

      const { unmount } = render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-unmount"
        />
      );

      unmount();
      resolveConfig({
        configurationId: 'cfg-unmount',
        projectId: 'p1',
        ipId: 'ip8527',
        ipDisplayName: 'I8500',
        name: 'Late Config',
      });
      await Promise.resolve();
    });

    it('ignores rejection if unmounted', async () => {
      let rejectConfig!: (e: any) => void;
      (getConfiguration as jest.Mock).mockReturnValueOnce(
        new Promise((_, r) => { rejectConfig = r; })
      );

      const { unmount } = render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-unmount-err"
        />
      );

      unmount();
      rejectConfig(new Error('unmount error'));
      await Promise.resolve();
    });

    it('resolves the form by ipId when ipDisplayName is empty', async () => {
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-no-display',
        projectId: 'p1',
        ipId: 'ip8527',
        ipDisplayName: '',
        name: 'No Display Name',
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-no-display"
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Studio Form: I8500')).toBeInTheDocument();
      });
    });

    it('calls notFound when resolveFormRouteId returns null due to empty display and ipId', async () => {
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-both-empty',
        projectId: 'p1',
        ipId: '',
        ipDisplayName: undefined,
        name: 'Empty whitespace display',
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-both-empty"
        />
      );

      await waitFor(() => {
        expect(screen.getByText('This configuration has no IP type assigned.')).toBeInTheDocument();
      });
    });

    it('resolves the form when ipDisplayName is null and configData is undefined', async () => {
      (getConfiguration as jest.Mock).mockResolvedValueOnce({
        configurationId: 'cfg-null-ip-display',
        projectId: 'p1',
        ipId: 'ip8527',
        ipDisplayName: null,
        name: 'No IP Display Name in studio config',
        authorEmail: 'user@mips.com',
        configData: undefined,
      });

      render(
        <ConfiguratorSavedConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          configId="cfg-null-ip-display"
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Studio Form: I8500')).toBeInTheDocument();
      });
    });
  });

  describe('ConfiguratorNewConfigPageClient', () => {
    it('resolves IP access and renders studio workspace for new I8500 draft', async () => {
      (fetchConfiguratorProjectDetail as jest.Mock).mockResolvedValueOnce({
        project: { projectId: 'p1', name: 'Project 1', logoId: 'logo-1' },
      });

      (fetchIpAccess as jest.Mock).mockResolvedValueOnce({
        allowedIpTypesByLogo: {
          'logo-1': {
            logoId: 'logo-1',
            logoName: 'Logo One',
            allowedIpTypes: [{ ipId: 'ip8527', displayName: 'I8500' }],
          },
        },
        entraGroupDisplayNames: [],
      });

      render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          ipId="ip8527"
          initialConfigName="Draft Config"
        />
      );

      await waitFor(() => {
        expect(screen.getByTestId('studio-workspace')).toBeInTheDocument();
        expect(screen.getByText('Studio Form: I8500')).toBeInTheDocument();
      });
    });

    it('shows error message if ipId is not specified', async () => {
      render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          ipId={undefined}
        />
      );

      await waitFor(() => {
        expect(
          screen.getByText(/No IP\/SoC was specified/i)
        ).toBeInTheDocument();
      });
    });

    it('calls notFound when IP resolution fails', async () => {
      (fetchIpAccess as jest.Mock).mockResolvedValueOnce({
        allowedIpTypesByLogo: {
          'logo-1': {
            logoId: 'logo-1',
            logoName: 'Logo One',
            allowedIpTypes: [],
          },
        },
        entraGroupDisplayNames: [],
      });

      render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          ipId="unknown-ip"
        />
      );

      await waitFor(() => {
        expect(notFound).toHaveBeenCalled();
      });
    });

    it('loads project details when serverProjectName is null and renders a supported visual configurator', async () => {
      (fetchIpAccess as jest.Mock).mockResolvedValueOnce({
        allowedIpTypesByLogo: {
          'logo-1': {
            logoId: 'logo-1',
            logoName: 'Logo One',
            allowedIpTypes: [{ ipId: 'ipRavenDrive', displayName: 'Raven Drive' }],
          },
        },
        entraGroupDisplayNames: [],
      });

      render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName={null}
          ipId="ipRavenDrive"
        />
      );

      await waitFor(() => {
        expect(screen.getByTestId('visual-configurator')).toBeInTheDocument();
      });
      expect(fetchConfiguratorProjectDetail).toHaveBeenCalledWith('p1');
      expect(rememberConfiguratorProjectInSession).toHaveBeenCalledWith('p1', 'Project 1');
      expect(mockSetHeader).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Untitled Configuration',
          breadcrumbs: expect.arrayContaining([{ label: 'Project 1', href: '/configurator/project/p1' }]),
        })
      );
    });

    it('uses fetched project detail when serverProjectName is null', async () => {
      (fetchConfiguratorProjectDetail as jest.Mock).mockResolvedValueOnce({
        project: { projectId: 'p1', name: 'Fetched Project', logoId: 'logo-1' },
      });
      (fetchIpAccess as jest.Mock).mockResolvedValueOnce({
        allowedIpTypesByLogo: {
          'logo-1': {
            logoId: 'logo-1',
            logoName: 'Logo One',
            allowedIpTypes: [{ ipId: 'ip8527', displayName: 'I8500' }],
          },
        },
        entraGroupDisplayNames: [],
      });

      render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName={null}
          ipId="ip8527"
        />
      );

      await waitFor(() => {
        expect(rememberConfiguratorProjectInSession).toHaveBeenCalledWith('p1', 'Fetched Project');
        expect(screen.getByTestId('form-renderer')).toBeInTheDocument();
      });
    });

    it('calls notFound when fetching project detail fails', async () => {
      (readConfiguratorProjectTitleFromSession as jest.Mock).mockReturnValueOnce(null);
      (fetchConfiguratorProjectDetail as jest.Mock).mockRejectedValueOnce(new Error('404'));
      (fetchIpAccess as jest.Mock).mockResolvedValueOnce({ allowedIpTypes: [] });

      render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName={null}
          ipId="ip8527"
        />
      );

      await waitFor(() => {
        expect(notFound).toHaveBeenCalled();
      });
    });

    it('calls notFound when fetchIpAccess rejects', async () => {
      (fetchIpAccess as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

      render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          ipId="ip8527"
        />
      );

      await waitFor(() => {
        expect(notFound).toHaveBeenCalled();
      });
    });

    it('does not continue loading the project after unmount', async () => {
      let resolveProject!: (v: any) => void;
      (fetchConfiguratorProjectDetail as jest.Mock).mockReturnValueOnce(
        new Promise((r) => { resolveProject = r; })
      );

      const { unmount } = render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName={null}
          ipId="ip8527"
        />
      );

      unmount();
      await act(async () => {
        resolveProject({ project: { projectId: 'p1', name: 'Late Project', logoId: 'logo-1' } });
        await Promise.resolve();
      });
      expect(rememberConfiguratorProjectInSession).not.toHaveBeenCalled();
      expect(fetchIpAccess).not.toHaveBeenCalled();
    });

    it('ignores project detail errors after unmount', async () => {
      let rejectProject!: (e: any) => void;
      (fetchConfiguratorProjectDetail as jest.Mock).mockReturnValueOnce(
        new Promise((_, r) => { rejectProject = r; })
      );

      const { unmount } = render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName={null}
          ipId="ip8527"
        />
      );

      await waitFor(() => expect(fetchConfiguratorProjectDetail).toHaveBeenCalled());
      unmount();
      await act(async () => {
        rejectProject(new Error('Project error after unmount'));
        await Promise.resolve();
      });
      expect(notFound).not.toHaveBeenCalled();
    });

    it('ignores IP access errors after unmount', async () => {
      let rejectIp!: (e: any) => void;
      (fetchConfiguratorProjectDetail as jest.Mock).mockResolvedValueOnce({
        project: { projectId: 'p1', name: 'Project 1', logoId: 'logo-1' },
      });
      (fetchIpAccess as jest.Mock).mockReturnValueOnce(
        new Promise((_, r) => { rejectIp = r; })
      );

      const { unmount } = render(
        <ConfiguratorNewConfigPageClient
          projectId="p1"
          serverProjectName="Project 1"
          ipId="ip8527"
        />
      );

      await waitFor(() => expect(fetchIpAccess).toHaveBeenCalled());
      unmount();
      await act(async () => {
        rejectIp(new Error('IP access error after unmount'));
        await Promise.resolve();
      });
      expect(notFound).not.toHaveBeenCalled();
    });
  });
});
