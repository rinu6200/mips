import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm, FormProvider } from 'react-hook-form';

jest.mock('@/utils/formConfigurator/exporter', () => ({
  BaseConfigExporter: class MockExporter {
    export = jest.fn();
  },
  downloadFile: jest.fn(),
}));

import Collapsible from '@/components/visualConfigurator/Collapsible';
import IpDetailsPanel from '@/components/visualConfigurator/IpDetailPanel';
import SocCanvas, { SocCanvasHandle } from '@/components/visualConfigurator/SocCanvas';
import VisualConfiguratorPage from '@/components/visualConfigurator/SocConfigurator';
import SuccessDialog from '@/components/formConfigurator/SuccessDialog';
import DownloadDropdown from '@/components/formConfigurator/DownloadDropdown';
import FormSection from '@/components/formConfigurator/FormSection';
import type { UiSubsystem } from '@/components/visualConfigurator/adapter';

describe('Visual & Form Configurator Components', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Collapsible', () => {
    it('applies grid-rows-[1fr] when open and grid-rows-[0fr] when closed', () => {
      const { container, rerender } = render(
        <Collapsible open={true}>
          <div>Collapsible Content</div>
        </Collapsible>
      );

      expect(container.firstChild).toHaveClass('grid-rows-[1fr]');
      expect(screen.getByText('Collapsible Content')).toBeInTheDocument();

      rerender(
        <Collapsible open={false}>
          <div>Collapsible Content</div>
        </Collapsible>
      );

      expect(container.firstChild).toHaveClass('grid-rows-[0fr]');
    });
  });

  describe('IpDetailsPanel', () => {
    const mockSubsystems: UiSubsystem[] = [
      {
        id: 'sub-1',
        name: 'Compute Subsystem',
        ips: [
          {
            id: 'ip-1',
            name: 'MIPS I8500 Dual Core',
            category: 'Processor',
            disabled: false,
          },
        ],
      },
    ];

    it('returns null when open is false', () => {
      const { container } = render(
        <IpDetailsPanel
          open={false}
          onClose={jest.fn()}
          subsystems={mockSubsystems}
          selected={{ subsystemId: 'sub-1', ipId: 'ip-1' }}
        />
      );

      expect(container.firstChild).toBeNull();
    });

    it('renders panel with subsystem and IP details, and handles close', async () => {
      const handleClose = jest.fn();

      render(
        <IpDetailsPanel
          open={true}
          onClose={handleClose}
          subsystems={mockSubsystems}
          selected={{ subsystemId: 'sub-1', ipId: 'ip-1' }}
        />
      );

      expect(screen.getAllByText('Compute Subsystem')[0]).toBeInTheDocument();
      expect(screen.getByText('MIPS I8500 Dual Core')).toBeInTheDocument();

      const closeBtn = screen.getByRole('button', { name: 'Close' });
      await userEvent.click(closeBtn);

      expect(handleClose).toHaveBeenCalled();
    });
  });

  describe('SocCanvas', () => {
    const mockSubsystems: UiSubsystem[] = [
      {
        id: 'sub-1',
        name: 'CPU Cluster',
        ips: [
          { id: 'ip-1', name: 'Core 0', category: 'Core', disabled: false },
          { id: 'ip-2', name: 'Core 1', category: 'Core', disabled: true },
        ],
      },
    ];

    it('renders subsystems and handles IP toggle and imperative scrollToSubsystem', async () => {
      const handleToggle = jest.fn();
      const ref = React.createRef<SocCanvasHandle>();

      render(
        <SocCanvas
          ref={ref}
          subsystems={mockSubsystems}
          onToggleIpDisabled={handleToggle}
        />
      );

      expect(screen.getByText('CPU Cluster')).toBeInTheDocument();
      expect(screen.getByText('Core 0')).toBeInTheDocument();

      await userEvent.click(screen.getByText('Core 0'));
      expect(handleToggle).toHaveBeenCalledWith({ subsystemId: 'sub-1', ipId: 'ip-1' });

      // Test ref handle
      expect(ref.current?.scrollToSubsystem).toBeDefined();
    });
  });

  describe('VisualConfiguratorPage', () => {
    it('renders complete visual configurator with left panel, canvas, and template subsystems', () => {
      render(<VisualConfiguratorPage />);

      expect(screen.getByText('RavenDrive Configurator')).toBeInTheDocument();
      expect(screen.getAllByText(/Subsystem/i).length).toBeGreaterThan(0);
    });
  });

  describe('SuccessDialog', () => {
    it('renders confirmation modal when open and handles close action', async () => {
      const handleClose = jest.fn();

      render(
        <SuccessDialog open={true} formName="MIPS Core" onClose={handleClose} />
      );

      expect(screen.getByText('Configuration Submitted!')).toBeInTheDocument();
      expect(screen.getByText(/Your MIPS Core package will be available/i)).toBeInTheDocument();

      const closeBtn = screen.getByRole('button', { name: 'Close' });
      await userEvent.click(closeBtn);

      expect(handleClose).toHaveBeenCalled();
    });

    it('uses the default form name when omitted', () => {
      render(<SuccessDialog open={true} onClose={jest.fn()} />);

      expect(screen.getByText(/Your configuration package will be available/i)).toBeInTheDocument();
    });
  });

  describe('DownloadDropdown', () => {
    const mockExporter = {
      export: jest.fn().mockReturnValue('mock-exported-content'),
    };
    const mockExportContext = {
      userDeliveryInfo: {
        Customer: 'Acme',
        Project: 'Apollo',
        IPBlock: 'CPU',
        IP: 'I8500',
        ConfigDescriptor: 'v1',
      },
    };

    it('renders download button and handles format options', async () => {
      // Mock window.URL.createObjectURL and click
      window.URL.createObjectURL = jest.fn().mockReturnValue('blob:mock');
      window.URL.revokeObjectURL = jest.fn();

      render(
        <DownloadDropdown
          formData={{ cores: 4 }}
          exportContext={mockExportContext as any}
          exporter={mockExporter as any}
        />
      );

      const downloadTrigger = screen.getByRole('button', { name: /Download Configuration/i });
      await userEvent.click(downloadTrigger);

      expect(screen.getByRole('menuitem', { name: /YAML/i })).toBeInTheDocument();
    });
  });

  describe('FormSection & QuestionRenderer', () => {
    function FormWrapper({ children, defaultValues = {} }: any) {
      const methods = useForm({ defaultValues });
      return <FormProvider {...methods}>{children}</FormProvider>;
    }

    it('renders text, select, and conditional questions accurately', () => {
      const mockSection = {
        id: 'sec-1',
        title: 'Cache Settings',
        questions: [
          {
            id: 'cache_type',
            label: 'Cache Architecture',
            type: 'select' as const,
            options: ['Direct Mapped', '2-Way Set Associative', '4-Way Set Associative'],
            defaultValue: '2-Way Set Associative',
          },
          {
            id: 'l1_size',
            label: 'L1 Cache Size',
            type: 'text' as const,
            placeholder: 'e.g. 32KB',
          },
          {
            id: 'l2_enabled',
            label: 'Enable L2 Cache',
            type: 'boolean' as const,
            defaultValue: false,
          },
          {
            id: 'l2_size',
            label: 'L2 Cache Size',
            type: 'text' as const,
            showIf: [{ field: 'l2_enabled', condition: '=', value: true }],
          },
        ],
      };

      const { unmount } = render(
        <FormWrapper defaultValues={{ cache_type: '2-Way Set Associative', l2_enabled: false }}>
          <FormSection section={mockSection as any} />
        </FormWrapper>
      );

      expect(screen.getByText('Cache Architecture')).toBeInTheDocument();
      expect(screen.getByText('L1 Cache Size')).toBeInTheDocument();
      expect(screen.getByText('Enable L2 Cache')).toBeInTheDocument();
      // Conditional field should not be visible when l2_enabled is false
      expect(screen.queryByText('L2 Cache Size')).toBeNull();

      unmount();

      // Render fresh form with l2_enabled: true
      render(
        <FormWrapper defaultValues={{ cache_type: '2-Way Set Associative', l2_enabled: true }}>
          <FormSection section={mockSection as any} />
        </FormWrapper>
      );

      expect(screen.getByText('L2 Cache Size')).toBeInTheDocument();
    });
  });
});
