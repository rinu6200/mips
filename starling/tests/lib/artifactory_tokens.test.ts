import { getArtifactoryTokens } from '@/lib/artifactory_tokens';
import { http } from '@/lib/http';

jest.mock('@/lib/http', () => ({
  http: {
    get: jest.fn(),
  },
}));

describe('getArtifactoryTokens', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns tokens json when response is ok', async () => {
    const mockData = { tokens: [{ id: '1', name: 'Token 1' }] };
    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => mockData,
    });

    const res = await getArtifactoryTokens();
    expect(res).toEqual(mockData);
  });

  it('throws error when response is not ok', async () => {
    (http.get as jest.Mock).mockResolvedValue({
      ok: false,
      status: 500,
    });

    await expect(getArtifactoryTokens()).rejects.toThrow('Failed to fetch tokens');
  });
});

