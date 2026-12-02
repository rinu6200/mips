import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IPDeliverablesSection } from '@/components/configurator/landingPage/IPDeliverablesSection';
import { MyConfigsSection } from '@/components/configurator/landingPage/MyConfigsSection';
import { MyProjectsSection } from '@/components/configurator/landingPage/MyProjectsSection';
import { ConfiguratorHeaderProvider } from '@/components/configurator/header/ConfiguratorHeaderContext';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
  usePathname: () => '/configurator',
  useSearchParams: () => new URLSearchParams(),
}));

const mockShowToast = jest.fn();
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock('@/lib/http', () => ({
  http: {
    get: jest.fn().mockImplementation(() => new Promise(() => {})),
    post: jest.fn(),
  },
}));

function renderWithProviders(ui: React.ReactElement) {
  return render(<ConfiguratorHeaderProvider>{ui}</ConfiguratorHeaderProvider>);
}

describe('Configurator Landing Page Sections', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('IPDeliverablesSection', () => {
    const mockDeliverables = [
      {
        id: 'del-1',
        configName: 'Core Deliverable Package',
        project: 'Project Alpha',
        projectId: 'p-1',
        ipSoc: 'MIPS I8500',
        author: 'Alice',
        status: 'Ready' as const,
        submittedAt: '2026-02-01T00:00:00Z',
        deliverableName: 'mips_i8500_v1.tar.gz',
      },
      {
        id: 'del-2',
        configName: 'ASIP Firmware Deliverable',
        project: 'Project Beta',
        projectId: 'p-2',
        ipSoc: 'MetaWare ASIP',
        author: 'Bob',
        status: 'Pending' as const,
        submittedAt: '2026-02-02T00:00:00Z',
        deliverableName: 'asip_fw_v2.zip',
      },
    ];

    it('renders deliverables table with filter search and items', async () => {
      renderWithProviders(<IPDeliverablesSection deliverables={mockDeliverables} />);

      expect(screen.getByText('Core Deliverable Package')).toBeInTheDocument();
      expect(screen.getByText('ASIP Firmware Deliverable')).toBeInTheDocument();

      // Search filtering
      const searchInput = screen.getByPlaceholderText(/Search deliverables/i);
      await userEvent.type(searchInput, 'Firmware');

      expect(screen.getByText('ASIP Firmware Deliverable')).toBeInTheDocument();
      expect(screen.queryByText('Core Deliverable Package')).toBeNull();

      // Clear search
      const clearBtn = screen.getByRole('button', { name: 'Clear filters' });
      await userEvent.click(clearBtn);

      expect(screen.getByText('Core Deliverable Package')).toBeInTheDocument();
    });

    it('triggers download all toast when download all button is clicked', async () => {
      renderWithProviders(<IPDeliverablesSection deliverables={mockDeliverables} />);

      const downloadAllBtn = screen.getByRole('button', { name: 'Download all' });
      await userEvent.click(downloadAllBtn);

      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Download all started'),
        'success'
      );
    });
  });

  describe('MyConfigsSection', () => {
    const mockConfigs = [
      {
        id: 'cfg-1',
        configName: 'Alpha High Performance',
        project: 'Project Alpha',
        projectId: 'p-1',
        ipDisplayName: 'MIPS I8500',
        author: 'Alice Engineer',
        status: 'Complete' as const,
        lastSaved: '2026-02-01T00:00:00Z',
      },
      {
        id: 'cfg-2',
        configName: 'Beta Low Power',
        project: 'Project Beta',
        projectId: 'p-2',
        ipDisplayName: 'MIPS P8700',
        author: 'Bob Developer',
        status: 'Draft' as const,
        lastSaved: '2026-02-02T00:00:00Z',
      },
    ];

    it('renders skeleton when loading is true', () => {
      const { container } = renderWithProviders(<MyConfigsSection configs={[]} loading={true} />);
      expect(container.getElementsByClassName('animate-pulse').length).toBeGreaterThan(0);
    });

    it('renders error banner when error prop is provided', () => {
      renderWithProviders(<MyConfigsSection configs={[]} error="Failed to fetch configurations" />);
      expect(screen.getByText('Failed to fetch configurations')).toBeInTheDocument();
    });

    it('renders configurations table and supports searching', async () => {
      renderWithProviders(<MyConfigsSection configs={mockConfigs} loading={false} />);

      expect(screen.getByText('Alpha High Performance')).toBeInTheDocument();
      expect(screen.getByText('Beta Low Power')).toBeInTheDocument();

      const searchInput = screen.getByPlaceholderText('Search configs');
      await userEvent.type(searchInput, 'Low Power');

      expect(screen.getByText('Beta Low Power')).toBeInTheDocument();
      expect(screen.queryByText('Alpha High Performance')).toBeNull();
    });
  });

  describe('MyProjectsSection', () => {
    const mockProjects = [
      {
        id: 'p-1',
        title: 'Project Apollo',
        description: 'First generation SoC',
        colorTag: 'blue' as const,
        configurationCount: 4,
        updatedAt: '2026-02-01T00:00:00Z',
        ownerDisplayName: 'Lead Architect',
      },
      {
        id: 'p-2',
        title: 'Project Zeus',
        description: 'Server grade core',
        colorTag: 'teal' as const,
        configurationCount: 0,
        updatedAt: '2026-02-02T00:00:00Z',
      },
    ];

    it('renders empty state when projects prop is not provided or empty', () => {
      renderWithProviders(<MyProjectsSection projects={[]} />);
      expect(screen.getByText('No projects yet')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create your first project' })).toBeInTheDocument();
    });

    it('renders project cards with initials and config counts', () => {
      renderWithProviders(<MyProjectsSection projects={mockProjects} />);

      expect(screen.getByText('Project Apollo')).toBeInTheDocument();
      expect(screen.getByText('PA')).toBeInTheDocument();
      expect(screen.getByText('4 configs')).toBeInTheDocument();

      expect(screen.getByText('Project Zeus')).toBeInTheDocument();
      expect(screen.getByText('PZ')).toBeInTheDocument();
      expect(screen.getByText('0 configs')).toBeInTheDocument();
    });

    it('opens create project modal when New Project card is clicked', async () => {
      renderWithProviders(<MyProjectsSection projects={mockProjects} />);

      const newProjectBtn = screen.getByRole('button', { name: /New Project/i });
      await userEvent.click(newProjectBtn);

      expect(screen.getByRole('heading', { name: 'Create New Project' })).toBeInTheDocument();
    });
  });
});
