import {
  getConfiguratorAccessToken,
  getConfiguratorAuthRevision,
  setConfiguratorAccessToken,
  subscribeConfiguratorAuthRevision,
} from '@/utils/configurator/embedAuth';

describe('embed auth revision', () => {
  afterEach(() => {
    setConfiguratorAccessToken(null);
  });

  it('publishes a revision only when the token string changes', () => {
    const start = getConfiguratorAuthRevision();
    const seen: number[] = [];
    const unsubscribe = subscribeConfiguratorAuthRevision(() => {
      seen.push(getConfiguratorAuthRevision());
    });

    setConfiguratorAccessToken('token-a');
    setConfiguratorAccessToken('token-a');
    setConfiguratorAccessToken('token-b');
    setConfiguratorAccessToken(null);

    expect(getConfiguratorAccessToken()).toBeNull();
    expect(getConfiguratorAuthRevision()).toBe(start + 2);
    expect(seen).toEqual([start + 1, start + 2]);
    unsubscribe();
  });
});
