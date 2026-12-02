import { bofDb } from '@/lib/bofDatabase';

describe('bofDatabase', () => {
  it('instantiates bofDb database with stores', () => {
    expect(bofDb).toBeDefined();
    expect(bofDb.name).toBe('bof-catalogue');
  });
});

