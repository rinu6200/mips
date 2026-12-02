import { findProductById, normalize, normalizePathname } from '@/components/download-hub/Utils';
import { http } from '@/lib/http';

jest.mock('@/lib/http');
const mockedHttp = http as jest.Mocked<typeof http>;

describe('download-hub Utils', () => {
  it('findProductById succeeds with product payload', async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ product: { productId: 'p1', name: 'Product 1' } }),
    } as any);

    const res = await findProductById('p1');
    expect(res.productId).toBe('p1');
    expect(res.name).toBe('Product 1');
  });

  it('findProductById throws on HTTP error', async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: false,
      status: 404,
    } as any);

    await expect(findProductById('unknown')).rejects.toThrow('HTTP 404');
  });

  it('normalizes strings and pathnames', () => {
    expect(normalize(' Hello World ')).toBe('hello world');
    expect(normalize('')).toBe('');
    expect(normalizePathname('/a/b/c///')).toBe('/a/b/c');
  });
});
