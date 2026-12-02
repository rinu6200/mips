import { act, renderHook, waitFor } from '@testing-library/react';

import { usePpaColumn } from '@/hooks/configurator/usePpaColumn';
import { useConfiguratorHeader } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { usePpaApi } from '@/hooks/configurator/usePpaApi';
import { PpaQueryNotFoundError } from '@/utils/configurator/ppa/api';

jest.mock('@/components/configurator/header/ConfiguratorHeaderContext', () => ({
  useConfiguratorHeader: jest.fn(),
}));
jest.mock('@/hooks/configurator/usePpaApi', () => ({
  usePpaApi: jest.fn(),
}));

const mockUseHeader = useConfiguratorHeader as jest.Mock;
const mockUsePpaApi = usePpaApi as jest.Mock;
const mockPpaApi = {
  queryPpa: jest.fn(),
  getPpaConfig: jest.fn(),
  translatePpa: jest.fn(),
  getPpaConfigsByIp: jest.fn(),
  getPpaAvailableNodes: jest.fn(),
  getPpaHierarchy: jest.fn(),
  getIpdbConfigParams: jest.fn(),
  authorize: jest.fn(),
};

describe('usePpaColumn', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseHeader.mockReturnValue({ config: { title: 'Current configuration' } });
    mockUsePpaApi.mockReturnValue(mockPpaApi);
  });

  it('does not request metrics while inactive', () => {
    const configData = { num_harts: 2 };
    const { result } = renderHook(() =>
      usePpaColumn({
        ipId: 'ip2401',
        studioConfigId: 'cfg-1',
        isActive: false,
        configData,
      })
    );

    expect(result.current.status).toBe('loading');
    expect(mockPpaApi.queryPpa).not.toHaveBeenCalled();
  });

  it('reports an actionable error when there is no configuration payload', async () => {
    const configData = {};
    const { result } = renderHook(() =>
      usePpaColumn({
        ipId: 'ip2401',
        studioConfigId: 'cfg-1',
        isActive: true,
        configData,
      })
    );

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
    expect(result.current.metricsError).toContain('No configuration data is available');
    expect(mockPpaApi.queryPpa).not.toHaveBeenCalled();
  });

  it('loads metrics, source tech nodes, and hierarchy for an active studio config', async () => {
    const configData = { num_harts: 4 };
    mockPpaApi.queryPpa.mockResolvedValue({
      ipdb_config_id: 'ipdb-1',
      tech_node_translated: false,
    });
    mockPpaApi.getPpaAvailableNodes.mockResolvedValue({
      config_id: 'ipdb-1',
      source_node: 'N7',
      available_nodes: [{ name: 'N7', timing: 'TT', power: 'typ' }],
    });
    mockPpaApi.getPpaHierarchy.mockResolvedValue({
      config_id: 'ipdb-1',
      display_name: 'Top',
      children: [],
    });

    const { result } = renderHook(() =>
      usePpaColumn({
        ipId: 'ip2401',
        studioConfigId: 'cfg-1',
        isActive: true,
        configData,
        configUpdatedAt: '2026-11-01',
        configStatus: 'draft',
      })
    );

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(result.current.nodeOptions).toHaveLength(1);
      expect(result.current.moduleOptions).toHaveLength(1);
    });

    expect(mockPpaApi.queryPpa).toHaveBeenCalledWith(
      expect.objectContaining({
        ip: 'ip2401',
        config_id: 'cfg-1',
        config: configData,
        config_updated_at: '2026-11-01',
        config_status: 'DRAFT',
      })
    );
    expect(result.current.techNode).toEqual({ name: 'N7', timing: 'TT', power: 'typ' });
    expect(result.current.techNodeTranslated).toBe(false);

    act(() => result.current.setTechNodeFromOption({ name: 'N5', timing: 'SS' }));
    await waitFor(() => expect(mockPpaApi.translatePpa).toHaveBeenCalledWith('ipdb-1', 'N5'));
  });

  it('exposes the not-found state for a missing PPA query', async () => {
    const configData = { num_harts: 2 };
    mockPpaApi.queryPpa.mockRejectedValue(new PpaQueryNotFoundError());

    const { result } = renderHook(() =>
      usePpaColumn({
        ipId: 'ip2401',
        studioConfigId: 'cfg-1',
        isActive: true,
        configData,
      })
    );

    await waitFor(() => {
      expect(result.current.status).toBe('not_found');
    });
    expect(result.current.metricsError).toBe('No PPA data found for this configuration');
  });
});
