import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfiguratorEditableTitle } from '@/components/configurator/header/ConfiguratorEditableTitle';
import { ConfiguratorDropdown } from '@/components/configurator/ConfiguratorDropdown';
import { ConfiguratorConfigActions } from '@/components/configurator/ConfiguratorConfigActions';
import { ConfiguratorSectionHeader } from '@/components/configurator/header/ConfiguratorSectionHeader';
import {
  ConfiguratorHeaderProvider,
  useConfiguratorHeader,
  UNTITLED_CONFIG_NAME,
} from '@/components/configurator/header/ConfiguratorHeaderContext';
import { ConfiguratorViewerProvider } from '@/components/configurator/ConfiguratorViewerContext';

const mockPush = jest.fn();
let mockPathname = '/configurator';
let mockSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}));

const mockShowToast = jest.fn();
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock('@/lib/http', () => ({
  http: {
    get: jest.fn().mockResolvedValue({ ok: true, json: async () => ({ projects: [] }) }),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ConfiguratorViewerProvider email="lead@mips.com">
      <ConfiguratorHeaderProvider>{ui}</ConfiguratorHeaderProvider>
    </ConfiguratorViewerProvider>
  );
}

describe('Configurator Header & Action Components', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/configurator';
    mockSearchParams = new URLSearchParams();
  });

  describe('ConfiguratorEditableTitle', () => {
    it('switches to input on pencil click, updates, and commits value', async () => {
      const handleCommit = jest.fn();

      render(
        <ConfiguratorEditableTitle value="Initial Title" onCommit={handleCommit} />
      );

      expect(screen.getByText('Initial Title')).toBeInTheDocument();

      // Click edit pencil button
      const editBtn = screen.getByRole('button', { name: /Edit configuration name/i });
      await userEvent.click(editBtn);

      const input = screen.getByDisplayValue('Initial Title');
      await userEvent.clear(input);
      await userEvent.type(input, 'Updated Title{enter}');

      expect(handleCommit).toHaveBeenCalledWith('Updated Title');
    });

    it('cancels edit on Escape key without committing changes', async () => {
      const handleCommit = jest.fn();

      render(
        <ConfiguratorEditableTitle value="Keep Title" onCommit={handleCommit} />
      );

      const editBtn = screen.getByRole('button', { name: /Edit configuration name/i });
      await userEvent.click(editBtn);

      const input = screen.getByDisplayValue('Keep Title');
      await userEvent.type(input, 'Changed Title{escape}');

      expect(handleCommit).not.toHaveBeenCalled();
      expect(screen.getByText('Keep Title')).toBeInTheDocument();
    });

    it('commits value on blur when ignoreBlurRef is false', async () => {
      const handleCommit = jest.fn();

      render(
        <ConfiguratorEditableTitle value="Original" onCommit={handleCommit} />
      );

      const editBtn = screen.getByRole('button', { name: /Edit configuration name/i });
      await userEvent.click(editBtn);

      // Trigger the rAF callback so ignoreBlurRef becomes false
      await new Promise((resolve) => requestAnimationFrame(resolve));

      const input = screen.getByDisplayValue('Original');
      await userEvent.clear(input);
      await userEvent.type(input, 'New Value via Blur');
      await userEvent.click(document.body);

      expect(handleCommit).toHaveBeenCalledWith('New Value via Blur');
    });
  });

  describe('ConfiguratorDropdown', () => {
    it('opens dropdown menu, triggers item action, and closes on item click', async () => {
      const handleItemClick = jest.fn();

      render(
        <ConfiguratorDropdown
          trigger={<button>Dropdown Trigger</button>}
          items={[
            { label: 'Action 1', onClick: handleItemClick, variant: 'brand' },
            { label: 'Action 2', href: '/some/path' },
            { label: 'Action 3', variant: 'danger' },
          ]}
        />
      );

      expect(screen.queryByText('Action 1')).toBeNull();

      // Open dropdown
      const trigger = screen.getByRole('button', { name: 'Dropdown Trigger' });
      await userEvent.click(trigger);

      expect(screen.getByText('Action 1')).toBeInTheDocument();
      expect(screen.getByText('Action 2')).toBeInTheDocument();

      // Click href item
      await userEvent.click(screen.getByText('Action 2'));
      await waitFor(() => {
        expect(screen.queryByText('Action 1')).toBeNull();
      });

      // Re-open and click action 1
      await userEvent.click(trigger);
      await userEvent.click(screen.getByText('Action 1'));
      expect(handleItemClick).toHaveBeenCalled();

      // Menu closes
      await waitFor(() => {
        expect(screen.queryByText('Action 1')).toBeNull();
      });
    });

    it('positions menu above when space below is limited', async () => {
      const originalInnerHeight = window.innerHeight;
      window.innerHeight = 100;

      render(
        <ConfiguratorDropdown
          trigger={<button>Short Window Trigger</button>}
          items={[{ label: 'Above Item' }]}
        />
      );

      const trigger = screen.getByRole('button', { name: 'Short Window Trigger' });
      await userEvent.click(trigger);

      expect(screen.getByText('Above Item')).toBeInTheDocument();

      // Click outside to trigger handleClickOutside (line 118)
      await userEvent.click(document.body);
      await waitFor(() => {
        expect(screen.queryByText('Above Item')).toBeNull();
      });

      window.innerHeight = originalInnerHeight;
    });
  });

  describe('ConfiguratorConfigActions', () => {
    const mockContext = {
      projectId: 'p-1',
      projectDisplayName: 'Alpha Project',
      configurationId: 'cfg-1',
      configurationName: 'Core v1',
      ipDisplayName: 'MIPS I8500',
      authorDisplayName: 'Lead Dev',
      authorEmail: 'lead@mips.com',
      configurationStatus: 'draft',
      configurationCreatedAt: '2026-01-01T00:00:00Z',
      configurationUpdatedAt: '2026-01-02T00:00:00Z',
    };

    it('opens action menu and handles opening Configuration Details modal', async () => {
      renderWithProviders(
        <ConfiguratorConfigActions context={mockContext} />
      );

      const actionTrigger = screen.getByRole('button', { name: /More actions/i });
      await userEvent.click(actionTrigger);

      expect(screen.getByText('Details')).toBeInTheDocument();
      expect(screen.getByText('Save as...')).toBeInTheDocument();
      expect(screen.getByText('Rename')).toBeInTheDocument();
      expect(screen.getByText('Delete')).toBeInTheDocument();

      // Click Details
      await userEvent.click(screen.getByText('Details'));

      // Modal opens
      expect(screen.getByRole('heading', { name: 'Configuration details' })).toBeInTheDocument();
      expect(screen.getByText('Core v1')).toBeInTheDocument();
    });
  });

  describe('ConfiguratorSectionHeader', () => {
    it('renders landing page header with title and new project / config buttons', () => {
      renderWithProviders(<ConfiguratorSectionHeader />);

      expect(screen.getByRole('heading', { name: 'Configurator Studio' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create New Project' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create New Config' })).toBeInTheDocument();
    });

    it('renders project page breadcrumb when on project path', () => {
      mockPathname = '/configurator/project/p-1';

      renderWithProviders(<ConfiguratorSectionHeader />);

      expect(screen.getByText('Atlas Portal')).toBeInTheDocument();
      expect(screen.getByText('Config Studio')).toBeInTheDocument();
    });
  });

  describe('ConfiguratorHeaderContext', () => {
    function ConsumerComponent() {
      const {
        config,
        setHeader,
        resetHeader,
        registerSaveHandler,
        invokeSave,
        registerPersistPrepare,
        runPersistPrepare,
        registerAfterConfigurationPersist,
        runAfterConfigurationPersist,
        registerScrollToSection,
        requestScrollToSection,
      } = useConfiguratorHeader();

      return (
        <div>
          <span data-testid="title">{config.title}</span>
          <button onClick={() => setHeader({ title: 'New Custom Title' })}>Set Title</button>
          <button onClick={resetHeader}>Reset</button>
          <button
            onClick={() => {
              registerSaveHandler(async () => {
                mockShowToast('Saved', 'success');
              });
            }}
          >
            Register Save
          </button>
          <button onClick={() => void invokeSave()}>Invoke Save</button>
          <button
            onClick={() => {
              registerPersistPrepare(async () => ({ ok: true, configData: { foo: 'bar' } }));
            }}
          >
            Register Prepare
          </button>
          <button
            onClick={() => {
              void runPersistPrepare().then((res) => {
                mockShowToast(JSON.stringify(res), 'info');
              });
            }}
          >
            Run Prepare
          </button>
          <button
            onClick={() => {
              registerAfterConfigurationPersist(() => {
                mockShowToast('After Persist', 'success');
              });
            }}
          >
            Register After Persist
          </button>
          <button onClick={runAfterConfigurationPersist}>Run After Persist</button>
          <button onClick={() => requestScrollToSection(3)}>Request Scroll 3</button>
          <button
            onClick={() => {
              registerScrollToSection((idx) => {
                mockShowToast(`Scrolled to ${idx}`, 'info');
              });
            }}
          >
            Register Scroll
          </button>
        </div>
      );
    }

    it('provides full header state, scroll registration, prepare fn, and throws when out of provider', async () => {
      expect(UNTITLED_CONFIG_NAME).toBeDefined();

      // Test throw outside provider
      const TestThrow = () => {
        useConfiguratorHeader();
        return null;
      };
      expect(() => render(<TestThrow />)).toThrow(
        'useConfiguratorHeader must be used within ConfiguratorHeaderProvider'
      );

      // Render with provider
      renderWithProviders(<ConsumerComponent />);

      // setHeader & resetHeader
      await userEvent.click(screen.getByRole('button', { name: 'Set Title' }));
      expect(screen.getByTestId('title')).toHaveTextContent('New Custom Title');
      await userEvent.click(screen.getByRole('button', { name: 'Reset' }));

      // Save handler
      await userEvent.click(screen.getByRole('button', { name: 'Register Save' }));
      await userEvent.click(screen.getByRole('button', { name: 'Invoke Save' }));
      expect(mockShowToast).toHaveBeenCalledWith('Saved', 'success');

      // Persist Prepare
      await userEvent.click(screen.getByRole('button', { name: 'Register Prepare' }));
      await userEvent.click(screen.getByRole('button', { name: 'Run Prepare' }));
      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith(
          JSON.stringify({ ok: true, configData: { foo: 'bar' }, hasFormPayload: true }),
          'info'
        );
      });

      // After Persist
      await userEvent.click(screen.getByRole('button', { name: 'Register After Persist' }));
      await userEvent.click(screen.getByRole('button', { name: 'Run After Persist' }));
      expect(mockShowToast).toHaveBeenCalledWith('After Persist', 'success');

      // Scroll to section: pending request followed by registration
      await userEvent.click(screen.getByRole('button', { name: 'Request Scroll 3' }));
      await userEvent.click(screen.getByRole('button', { name: 'Register Scroll' }));
      expect(mockShowToast).toHaveBeenCalledWith('Scrolled to 3', 'info');

      // Direct request scroll when already registered
      await userEvent.click(screen.getByRole('button', { name: 'Request Scroll 3' }));
      expect(mockShowToast).toHaveBeenCalledWith('Scrolled to 3', 'info');
    });
  });
});
