import { act, renderHook } from '@testing-library/react';

import { usePpaApi } from '@/hooks/configurator/usePpaApi';
import { useUserSession } from '@/hooks/useUserSession';
import {
  acquireIpdbAccessToken,
  authorizeIpdbAccess,
  getIpdbMsalInstance,
} from '@/utils/configurator/ppa/acquireIpdbToken';
import { queryPpa as queryPpaRequest } from '@/utils/configurator/ppa/api';

jest.mock('@/hooks/useUserSession', () => ({
  useUserSession: jest.fn(),
}));
jest.mock('@/utils/configurator/ppa/acquireIpdbToken', () => ({
  acquireIpdbAccessToken: jest.fn(),
  authorizeIpdbAccess: jest.fn(),
  getIpdbMsalInstance: jest.fn(),
}));
jest.mock('@/utils/configurator/ppa/api', () => ({
  getPpaAvailableNodes: jest.fn(),
  getPpaConfig: jest.fn(),
  getPpaConfigsByIp: jest.fn(),
  getPpaHierarchy: jest.fn(),
  getIpdbConfigParams: jest.fn(),
  queryPpa: jest.fn(),
  translatePpa: jest.fn(),
}));

const mockUseUserSession = useUserSession as jest.Mock;
const mockAcquireToken = acquireIpdbAccessToken as jest.Mock;
const mockAuthorize = authorizeIpdbAccess as jest.Mock;
const mockGetMsalInstance = getIpdbMsalInstance as jest.Mock;
const mockQueryPpaRequest = queryPpaRequest as jest.Mock;

describe('usePpaApi', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseUserSession.mockReturnValue({ user: { email: 'engineer@mips.com' } });
    mockGetMsalInstance.mockResolvedValue({});
    mockAcquireToken.mockResolvedValue('ipdb-token');
    mockAuthorize.mockResolvedValue('authorized-token');
  });

  it('acquires a token using the signed-in email before querying PPA', async () => {
    const body = { ip: 'ip2401', config_id: 'cfg-1', config: { num_harts: 2 } };
    const response = { frequency_mhz: 1200 };
    mockQueryPpaRequest.mockResolvedValue(response);

    const { result } = renderHook(() => usePpaApi());
    let queryResult;
    await act(async () => {
      queryResult = await result.current.queryPpa(body);
    });

    expect(mockAcquireToken).toHaveBeenCalledWith('engineer@mips.com');
    expect(mockQueryPpaRequest).toHaveBeenCalledWith(body, 'ipdb-token');
    expect(queryResult).toBe(response);
  });

  it('omits the anonymous placeholder as the login hint and supports interactive authorization', async () => {
    mockUseUserSession.mockReturnValue({ user: { email: 'user@example.com' } });

    const { result } = renderHook(() => usePpaApi());
    await act(async () => {
      await result.current.authorize();
    });

    expect(mockAuthorize).toHaveBeenCalledWith(undefined);
  });
});
