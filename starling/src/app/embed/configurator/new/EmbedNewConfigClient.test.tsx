import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EmbedNewConfigClient } from './EmbedNewConfigClient';
import { fetchConfiguratorProjectDetail, fetchIpAccess } from '@/utils/configurator/api';
import { setConfiguratorAccessToken } from '@/utils/configurator/embedAuth';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  useConfiguratorHeader: () => ({
    setHeader: jest.fn(),
    invokeSave: jest.fn(),
    formHasUnsavedChanges: false,
  }),
  UNTITLED_CONFIG_NAME: 'Untitled Config',
}));

jest.mock('@/components/formConfigurator/FormRenderer', () => ({
  __esModule: true,
  default: () => <input aria-label="draft field" />,
}));

jest.mock('@/components/configurator/ConfiguratorStudioWorkspace', () => ({
  ConfiguratorStudioWorkspace: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock('@/components/ui', () => ({
  Badge: () => null,
}));

jest.mock('@/utils/configurator/api', () => ({
  fetchIpAccess: jest.fn(),
  fetchConfiguratorProjectDetail: jest.fn(),
}));

const fetchIpAccessMock = fetchIpAccess as jest.MockedFunction<typeof fetchIpAccess>;
const fetchProjectMock = fetchConfiguratorProjectDetail as jest.MockedFunction<
  typeof fetchConfiguratorProjectDetail
>;

const access = {
  allowedIpTypesByLogo: {
    logo: {
      logoId: 'logo',
      logoName: 'logo',
      allowedIpTypes: [{ ipId: 'ip8527', displayName: 'I8500' }],
    },
  },
  entraGroupDisplayNames: [],
};

const project = {
  project: {
    projectId: 'proj',
    logoId: 'logo',
    name: 'EyeQ',
    ownerUserId: 'user',
    ownerEmail: 'viewer@example.com',
    ownerDisplayName: 'Viewer',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    createdByUserId: 'user',
    updatedByUserId: 'user',
  },
  configurations: [],
};

describe('EmbedNewConfigClient auth retry', () => {
  afterEach(() => {
    setConfiguratorAccessToken(null);
    fetchIpAccessMock.mockReset();
    fetchProjectMock.mockReset();
  });

  it('retries a 403 after a new token and keeps a loaded draft mounted', async () => {
    fetchIpAccessMock
      .mockRejectedValueOnce(new Error('Forbidden (403)'))
      .mockResolvedValueOnce(access);
    fetchProjectMock.mockResolvedValue(project);

    render(
      <EmbedNewConfigClient projectId="proj" ipId="ip8527" initialConfigName="Draft" />
    );

    expect(await screen.findByText('Forbidden (403)')).toBeInTheDocument();
    expect(fetchIpAccessMock).toHaveBeenCalledTimes(1);

    act(() => {
      setConfiguratorAccessToken('fresh-token');
    });

    const field = await screen.findByLabelText('draft field');
    fireEvent.change(field, { target: { value: 'keep me' } });

    act(() => {
      setConfiguratorAccessToken('newer-token');
    });

    await waitFor(() => {
      expect(fetchIpAccessMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByLabelText('draft field')).toBe(field);
    expect((field as HTMLInputElement).value).toBe('keep me');
  });
});
