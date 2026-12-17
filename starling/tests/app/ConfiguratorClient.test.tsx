import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import ConfiguratorClient from '@/app/configurator/ConfiguratorClient';
import {
  fetchConfiguratorConfigurations,
  fetchConfiguratorProjects,
  fetchIpAccess,
} from '@/utils/configurator/api';

const mockRouterReplace = jest.fn();
const mockPathname = '/configurator';
const mockSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockRouterReplace }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}));

jest.mock('@/utils/configurator/api', () => ({
  fetchConfiguratorConfigurations: jest.fn(),
  fetchConfiguratorProjects: jest.fn(),
  fetchIpAccess: jest.fn(),
}));

const mockSetHeader = jest.fn();
jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  useConfiguratorHeader: () => ({
    setHeader: mockSetHeader,
    config: {
      title: 'Configurator Studio',
      isTitleEditable: false,
    },
  }),
}));

jest.mock('@/components/configurator/landingPage/MyProjectsSection', () => ({
  MyProjectsSection: ({ projects, loading, onProjectCreated }: any) => (
    <div data-testid="my-projects-section">
      <span>Projects: {projects.length}</span>
      {loading && <span>Loading Projects</span>}
      <button
        type="button"
        onClick={() => onProjectCreated?.({ id: 'p-new', title: 'New Proj' })}
      >
        Create Proj
      </button>
    </div>
  ),
}));

jest.mock('@/components/configurator/landingPage/MyConfigsSection', () => ({
  MyConfigsSection: ({
    configs,
    loading,
    onConfigurationDeleted,
    onConfigurationRenamed,
    onConfigurationMoved,
  }: any) => (
    <div data-testid="my-configs-section">
      <span>Configs: {configs.length}</span>
      {loading && <span>Loading Configs</span>}
      <button type="button" onClick={() => onConfigurationRenamed?.('c1', 'Renamed Config')}>
        Rename C1
      </button>
      <button
        type="button"
        onClick={() =>
          onConfigurationMoved?.('c1', {
            configurationId: 'c1',
            name: 'Moved Config',
            projectId: 'p2',
            projectNameSnapshot: 'Proj Two',
            ipDisplayName: 'I8500',
            status: 'SAVED',
            updatedAt: '2026-11-11T00:00:00Z',
          })
        }
      >
        Move C1
      </button>
      <button type="button" onClick={() => onConfigurationDeleted?.('c1')}>
        Delete C1
      </button>
    </div>
  ),
}));

jest.mock('@/components/configurator/landingPage/IPDeliverablesSection', () => ({
  IPDeliverablesSection: () => <div data-testid="ip-deliverables-section">Deliverables</div>,
}));

describe('ConfiguratorClient Component', () => {
  const mockedFetchProjects = fetchConfiguratorProjects as jest.MockedFunction<
    typeof fetchConfiguratorProjects
  >;
  const mockedFetchConfigurations = fetchConfiguratorConfigurations as jest.MockedFunction<
    typeof fetchConfiguratorConfigurations
  >;
  const mockedFetchIpAccess = fetchIpAccess as jest.MockedFunction<typeof fetchIpAccess>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedFetchIpAccess.mockResolvedValue({
      allowedIpTypesByLogo: {},
      entraGroupDisplayNames: [],
    });
  });

  it('renders landing sections and loads projects and configurations', async () => {
    mockedFetchProjects.mockResolvedValue([
      {
        projectId: 'p1',
        name: 'Project Alpha',
        description: 'First project',
        updatedAt: '2026-11-10T00:00:00Z',
      } as any,
    ]);
    mockedFetchConfigurations.mockResolvedValue([
      {
        configurationId: 'c1',
        name: 'Config 1',
        projectId: 'p1',
        ipId: 'I8500',
        ipDisplayName: 'I8500',
        status: 'SAVED',
        updatedAt: '2026-11-10T00:00:00Z',
      } as any,
    ]);

    render(<ConfiguratorClient />);

    expect(screen.getByTestId('my-projects-section')).toBeInTheDocument();
    expect(screen.getByTestId('my-configs-section')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Projects: 1')).toBeInTheDocument();
      expect(screen.getByText('Configs: 1')).toBeInTheDocument();
    });

    expect(mockSetHeader).toHaveBeenCalled();
  });

  it('handles project and config load failures gracefully', async () => {
    mockedFetchProjects.mockRejectedValue(new Error('Network error'));
    mockedFetchConfigurations.mockRejectedValue(new Error('Network error'));

    render(<ConfiguratorClient />);

    await waitFor(() => {
      expect(screen.getByText('Projects: 0')).toBeInTheDocument();
      expect(screen.getByText('Configs: 0')).toBeInTheDocument();
    });
  });

  it('handles rename, move, delete, project creation, orphan configs, and non-ok responses', async () => {
    mockedFetchProjects.mockResolvedValue([
      {
        projectId: 'p1',
        name: 'Project Alpha',
        color: 'blue',
        configurationCount: 2,
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-10T00:00:00Z',
        ownerDisplayName: 'Alice',
      } as any,
    ]);
    mockedFetchConfigurations.mockResolvedValue([
      { configurationId: 'c1', name: 'Config 1', projectId: 'p1', ipId: 'M8500', ipDisplayName: 'M8500', status: 'SAVED', updatedAt: '2026-11-10T00:00:00Z' },
      { configurationId: 'c2', name: 'Config 2', projectId: 'p1', ipId: 'I8500', ipDisplayName: 'I8500', status: 'SAVED', updatedAt: '2026-11-09T00:00:00Z' },
      { configurationId: 'c3', name: 'Orphan 1', projectId: 'orphan-p', ipId: 'M8500', ipDisplayName: 'M8500', status: 'SAVED', updatedAt: '2026-11-08T00:00:00Z' },
      { configurationId: 'c4', name: 'Orphan 2', projectId: 'orphan-p', ipId: 'I8500', ipDisplayName: 'I8500', status: 'SAVED', updatedAt: '2026-11-07T00:00:00Z' },
      { configurationId: 'c5', name: 'No Activity Config', projectId: 'p-no-activity', ipId: 'P8700', ipDisplayName: 'P8700', status: 'DRAFT', updatedAt: '' },
    ] as any);

    render(<ConfiguratorClient />);

    await waitFor(() => {
      expect(screen.getByText('Configs: 5')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Rename C1'));
    fireEvent.click(screen.getByText('Move C1'));
    fireEvent.click(screen.getByText('Create Proj'));
    expect(screen.getByText('Projects: 2')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Delete C1'));
    expect(screen.getByText('Configs: 4')).toBeInTheDocument();

    // Non-ok responses
    mockedFetchProjects.mockRejectedValue(new Error('Server err'));
    mockedFetchConfigurations.mockRejectedValue(new Error('Server err'));
    render(<ConfiguratorClient />);
    expect(await screen.findByText(/Server err/i)).toBeInTheDocument();
  });
});
