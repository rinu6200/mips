import React from 'react';
import { render, screen } from '@testing-library/react';
import ConfiguratorPage from '@/app/configurator/page';
import ConfiguratorLayout from '@/app/configurator/layout';
import RavenDrivePage from '@/app/configurator/ravenDrive/page';
import ConfigFormPage, { generateStaticParams } from '@/app/configurator/[configFormName]/page';
import ConfiguratorProjectPage from '@/app/configurator/project/[projectId]/page';
import ConfiguratorSavedConfigPage from '@/app/configurator/project/[projectId]/[configId]/page';
import ConfiguratorNewConfigPage from '@/app/configurator/project/[projectId]/new/page';

const mockRedirect = jest.fn();
const mockNotFound = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => mockRedirect(url),
  notFound: () => mockNotFound(),
}));

jest.mock('@/lib/auth-server', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('@/components/layout/DashboardLayout', () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));

jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  ConfiguratorHeaderProvider: ({ children }: any) => <div data-testid="header-provider">{children}</div>,
  useConfiguratorHeader: () => ({
    headerState: {},
    setHeader: jest.fn(),
    resetHeader: jest.fn(),
  }),
}));

jest.mock('@/components/configurator/header/ConfiguratorSectionHeader', () => ({
  ConfiguratorSectionHeader: () => <div data-testid="section-header">Section Header</div>,
}));

jest.mock('@/app/configurator/ConfiguratorClient', () => ({
  __esModule: true,
  default: () => <div data-testid="configurator-client">Config Client</div>,
}));

jest.mock('@/components/visualConfigurator/SocConfigurator', () => ({
  __esModule: true,
  default: () => <div data-testid="visual-configurator">Visual Configurator Page</div>,
}));

jest.mock('@/app/configurator/[configFormName]/ConfigFormClient', () => ({
  __esModule: true,
  default: ({ formId, session }: any) => (
    <div data-testid="config-form-client">
      Form: {formId}, User: {session.email}
    </div>
  ),
}));

jest.mock('@/app/configurator/project/[projectId]/ConfiguratorProjectPageClient', () => ({
  ConfiguratorProjectPageClient: ({ projectId }: any) => (
    <div data-testid="project-page-client">
      Project: {projectId}
    </div>
  ),
}));

jest.mock('@/app/configurator/project/[projectId]/[configId]/ConfiguratorSavedConfigPageClient', () => ({
  ConfiguratorSavedConfigPageClient: ({ projectId, configId }: any) => (
    <div data-testid="saved-config-client">
      Project: {projectId}, Config: {configId}
    </div>
  ),
}));

jest.mock('@/app/configurator/project/[projectId]/new/ConfiguratorNewConfigPageClient', () => ({
  ConfiguratorNewConfigPageClient: ({ projectId, ipId, initialConfigName }: any) => (
    <div data-testid="new-config-client">
      Project: {projectId}, IP: {ipId}, Name: {initialConfigName}
    </div>
  ),
}));

jest.mock('@/utils/configurator/configId', () => ({
  isConfiguratorConfigIdSegment: (id: string) => id.startsWith('cfg-'),
}));

jest.mock('@/utils/configurator/ipSocLookup', () => ({
  formRegistry: {
    'mips-core': { name: 'MIPS Core' },
    'metaware-asip': { name: 'MetaWare ASIP' },
  },
}));

describe('Configurator App Routes', () => {
  const { getServerSession } = require('@/lib/auth-server');

  beforeEach(() => {
    jest.clearAllMocks();
    getServerSession.mockResolvedValue({
      authenticated: true,
      email: 'engineer@mips.com',
      groups: ['76422c61-ee06-4fbe-a58d-6ac31f1d58a8'],
    });
  });

  describe('ConfiguratorPage & Layout', () => {
    it('renders main configurator landing page with server session', async () => {
      const page = await ConfiguratorPage();
      render(page);

      expect(getServerSession).toHaveBeenCalledWith('/configurator');
      expect(screen.getByTestId('configurator-client')).toHaveTextContent('Config Client');
    });

    it('renders ConfiguratorLayout with DashboardLayout and header provider', async () => {
      const layout = await ConfiguratorLayout({
        children: <div data-testid="child-page">Configurator Children</div>,
      });
      render(layout);

      expect(screen.getByTestId('dashboard-layout')).toBeInTheDocument();
      expect(screen.getByTestId('header-provider')).toBeInTheDocument();
      expect(screen.getByTestId('section-header')).toBeInTheDocument();
      expect(screen.getByTestId('child-page')).toBeInTheDocument();
    });
  });

  describe('RavenDrive Page', () => {
    it('renders VisualConfiguratorPage', () => {
      render(<RavenDrivePage />);
      expect(screen.getByTestId('visual-configurator')).toBeInTheDocument();
    });
  });

  describe('[configFormName] Page', () => {
    it('generates static params from formRegistry keys', () => {
      const params = generateStaticParams();
      expect(params).toEqual([
        { configFormName: 'mips-core' },
        { configFormName: 'metaware-asip' },
      ]);
    });

    it('redirects to /configurator if form is not found in registry', async () => {
      await ConfigFormPage({
        params: Promise.resolve({ configFormName: 'unknown-form' }),
      });

      expect(mockRedirect).toHaveBeenCalledWith('/configurator');
    });

    it('renders ConfigFormClient when form exists in registry', async () => {
      const page = await ConfigFormPage({
        params: Promise.resolve({ configFormName: 'mips-core' }),
      });
      render(page);

      expect(screen.getByTestId('config-form-client')).toHaveTextContent('Form: mips-core, User: engineer@mips.com');
    });
  });

  describe('project/[projectId] Page', () => {
    it('renders ConfiguratorProjectPageClient with project id and session email', async () => {
      const page = await ConfiguratorProjectPage({
        params: Promise.resolve({ projectId: 'proj-123' }),
      });
      render(page);

      expect(getServerSession).toHaveBeenCalledWith('/configurator/project/proj-123');
      expect(screen.getByTestId('project-page-client')).toHaveTextContent('Project: proj-123');
    });
  });

  describe('project/[projectId]/[configId] Page', () => {
    it('calls notFound when configId is invalid format', async () => {
      await ConfiguratorSavedConfigPage({
        params: Promise.resolve({ projectId: 'proj-123', configId: 'invalid-id' }),
      });

      expect(mockNotFound).toHaveBeenCalled();
    });

    it('renders ConfiguratorSavedConfigPageClient when configId is valid', async () => {
      const page = await ConfiguratorSavedConfigPage({
        params: Promise.resolve({ projectId: 'proj-123', configId: 'cfg-456' }),
      });
      render(page);

      expect(getServerSession).toHaveBeenCalledWith('/configurator/project/proj-123/cfg-456');
      expect(screen.getByTestId('saved-config-client')).toHaveTextContent('Project: proj-123, Config: cfg-456');
    });
  });

  describe('project/[projectId]/new Page', () => {
    it('handles query parameters string formats', async () => {
      const page = await ConfiguratorNewConfigPage({
        params: Promise.resolve({ projectId: 'proj-123' }),
        searchParams: Promise.resolve({ id: 'ip-789', name: 'My Core Config' }),
      });
      render(page);

      expect(getServerSession).toHaveBeenCalledWith('/configurator/project/proj-123/new');
      expect(screen.getByTestId('new-config-client')).toHaveTextContent(
        'Project: proj-123, IP: ip-789, Name: My Core Config'
      );
    });

    it('handles query parameters array formats', async () => {
      const page = await ConfiguratorNewConfigPage({
        params: Promise.resolve({ projectId: 'proj-123' }),
        searchParams: Promise.resolve({ id: ['ip-first', 'ip-second'], name: ['Name-1', 'Name-2'] }),
      });
      render(page);

      expect(screen.getByTestId('new-config-client')).toHaveTextContent(
        'Project: proj-123, IP: ip-first, Name: Name-1'
      );
    });

    it('handles query parameters when undefined or empty', async () => {
      const page = await ConfiguratorNewConfigPage({
        params: Promise.resolve({ projectId: 'proj-123' }),
        searchParams: Promise.resolve({}),
      });
      render(page);

      expect(screen.getByTestId('new-config-client')).toHaveTextContent(
        'Project: proj-123, IP: , Name:'
      );
    });
  });
});

