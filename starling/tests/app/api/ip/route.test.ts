/**
 * @jest-environment node
 */

import { GET } from '@/app/api/ip/route';

jest.mock('@/utils/security', () => ({
  getClientIP: jest.fn().mockReturnValue('203.0.113.10'),
}));

const env = process.env as Record<string, string | undefined>;
const originalNodeEnv = env.NODE_ENV;
const request = {} as any;

describe('GET /api/ip development geolocation override', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'success', city: 'Berlin', regionName: 'Berlin', country: 'Germany', countryCode: 'DE' }),
    });
    global.fetch = fetchMock as any;
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    env.NODE_ENV = originalNodeEnv;
    delete env.EVAL_DEV_GEOLOCATION_COUNTRY;
    jest.restoreAllMocks();
  });

  test('returns the US override in development without a real lookup', async () => {
    env.NODE_ENV = 'development';
    env.EVAL_DEV_GEOLOCATION_COUNTRY = 'us';

    const body = await (await GET(request)).json();

    expect(body).toEqual({
      countryCode: 'US',
      country: 'United States',
      location: 'Development test override',
      status: 'success',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('DEV ONLY'));
  });

  test.each(['production', 'test'])('ignores the override when NODE_ENV=%s', async (nodeEnv) => {
    env.NODE_ENV = nodeEnv;
    env.EVAL_DEV_GEOLOCATION_COUNTRY = 'US';

    const body = await (await GET(request)).json();

    expect(body).toEqual({ location: 'Berlin, Berlin, Germany', country: 'Germany', countryCode: 'DE' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('falls back to the real lookup for unsupported values', async () => {
    env.NODE_ENV = 'development';
    env.EVAL_DEV_GEOLOCATION_COUNTRY = 'DE-TEST';

    const body = await (await GET(request)).json();

    expect(body.countryCode).toBe('DE');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalled();
  });
});
