import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EmbedConfiguratorClient } from './EmbedConfiguratorClient';
import { getConfiguration } from '@/utils/configurator/api';
import { setConfiguratorAccessToken } from '@/utils/configurator/embedAuth';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => {
  const setHeader = jest.fn();
  return {
    useConfiguratorHeader: () => ({
      setHeader,
      invokeSave: jest.fn(),
      formHasUnsavedChanges: false,
    }),
  };
});

jest.mock('@/components/configurator/ConfiguratorViewerContext', () => ({
  useConfiguratorViewerEmail: () => 'viewer@example.com',
}));

jest.mock('@/components/formConfigurator/FormRenderer', () => ({
  __esModule: true,
  default: () => <input aria-label="config field" defaultValue="" />,
}));

jest.mock('@/components/configurator/ConfiguratorStudioWorkspace', () => ({
  ConfiguratorStudioWorkspace: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock('@/components/configurator/ConfiguratorConfigActions', () => ({
  ConfiguratorConfigActions: () => null,
}));

jest.mock('@/components/ui', () => ({
  Badge: () => null,
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('@/utils/configurator/api', () => ({
  getConfiguration: jest.fn(),
}));

const getConfigurationMock = getConfiguration as jest.MockedFunction<typeof getConfiguration>;

const configuration = {
  configurationId: 'cfg-1',
  logoId: 'logo',
  projectId: 'proj',
  name: 'Saved config',
  ipId: 'ip8527',
  status: 'draft',
  authorUserId: 'user',
  authorEmail: 'viewer@example.com',
  authorDisplayName: 'Viewer',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  updatedByUserId: 'user',
} as ConfigurationRead;

describe('EmbedConfiguratorClient auth retry', () => {
  afterEach(() => {
    setConfiguratorAccessToken(null);
    getConfigurationMock.mockReset();
  });

  it('retries a 401 after a new token and then leaves a loaded form alone', async () => {
    getConfigurationMock
      .mockRejectedValueOnce(new Error('Not authorized (401)'))
      .mockResolvedValueOnce(configuration);

    render(<EmbedConfiguratorClient configId="cfg-1" />);

    expect(await screen.findByText('Not authorized to view this configuration.')).toBeInTheDocument();
    expect(getConfigurationMock).toHaveBeenCalledTimes(1);

    act(() => {
      setConfiguratorAccessToken('fresh-token');
    });

    const field = await screen.findByLabelText('config field');
    expect(getConfigurationMock).toHaveBeenCalledTimes(2);
    fireEvent.change(field, { target: { value: 'keep me' } });

    act(() => {
      setConfiguratorAccessToken('newer-token');
    });

    await waitFor(() => {
      expect(getConfigurationMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByLabelText('config field')).toBe(field);
    expect((screen.getByLabelText('config field') as HTMLInputElement).value).toBe('keep me');
  });
});
