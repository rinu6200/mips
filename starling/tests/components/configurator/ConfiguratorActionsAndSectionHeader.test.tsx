import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ConfiguratorConfigActions } from '@/components/configurator/ConfiguratorConfigActions';
import { ConfiguratorSectionHeader } from '@/components/configurator/header/ConfiguratorSectionHeader';
import { ConfiguratorHeaderProvider } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { ConfiguratorViewerProvider } from '@/components/configurator/ConfiguratorViewerContext';

jest.mock('next/navigation', () => ({
  usePathname: () => '/configurator/project/proj-1/cfg-1',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/utils/configurator/api', () => ({
  deleteConfiguration: jest.fn().mockResolvedValue(undefined),
  duplicateConfiguration: jest.fn().mockResolvedValue({ id: 'cfg-dup' }),
  updateConfiguration: jest.fn().mockResolvedValue({ id: 'cfg-1', name: 'Renamed' }),
}));

jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

describe('Configurator Config Actions & Section Header', () => {
  describe('ConfiguratorConfigActions', () => {
    const mockContext = {
      projectId: 'proj-1',
      configurationId: 'cfg-1',
      ipId: 'M8500',
      configurationName: 'Core Design 1',
      authorEmail: 'engineer@mips.com',
      configurationStatus: 'DRAFT',
    };

    it('renders actions trigger button and opens dropdown menu', async () => {
      render(
        <ConfiguratorViewerProvider email="engineer@mips.com">
          <ConfiguratorHeaderProvider>
            <ConfiguratorConfigActions context={mockContext} />
          </ConfiguratorHeaderProvider>
        </ConfiguratorViewerProvider>
      );

      const trigger = screen.getByRole('button', { name: /More actions/i });
      expect(trigger).toBeInTheDocument();
      await userEvent.click(trigger);

      // Dropdown items
      expect(screen.getByText('Rename')).toBeInTheDocument();
      expect(screen.getByText('Save as...')).toBeInTheDocument();
      expect(screen.getByText('Details')).toBeInTheDocument();
    });
  });

  describe('ConfiguratorSectionHeader', () => {
    it('renders header breadcrumbs and action buttons', () => {
      render(
        <ConfiguratorHeaderProvider>
          <ConfiguratorSectionHeader />
        </ConfiguratorHeaderProvider>
      );

      expect(screen.getByText('Configurator Studio')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Create New Config/i })).toBeInTheDocument();
    });
  });
});
