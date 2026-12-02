jest.mock('@datadog/browser-rum', () => ({
  datadogRum: {
    init: jest.fn(),
    startSessionReplayRecording: jest.fn(),
    setUser: jest.fn(),
    clearUser: jest.fn(),
    addAction: jest.fn(),
    addError: jest.fn(),
  },
}));

describe('datadog RUM helpers', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    sessionStorage.clear();
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('skips init when env vars are missing and guards other helpers before init', () => {
    delete process.env.NEXT_PUBLIC_DATADOG_APPLICATION_ID;
    delete process.env.NEXT_PUBLIC_DATADOG_CLIENT_TOKEN;
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const dd = require('@/lib/datadog');
    const { datadogRum } = require('@datadog/browser-rum');

    dd.initDatadog();
    expect(datadogRum.init).not.toHaveBeenCalled();

    dd.setDatadogUser({ id: 'u1' });
    dd.clearDatadogUser();
    dd.trackDatadogAction('act');
    dd.trackDatadogError(new Error('boom'));
    dd.trackLoginOncePerSession({ email: 'a@b.com' });
    dd.trackLoginOncePerSession({ email: '' });
    expect(datadogRum.setUser).not.toHaveBeenCalled();
    expect(datadogRum.clearUser).not.toHaveBeenCalled();
    expect(datadogRum.addAction).not.toHaveBeenCalled();
    expect(datadogRum.addError).not.toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  it('initializes RUM with session replay, tracks login once per session, actions, errors, and reset', () => {
    process.env.NEXT_PUBLIC_DATADOG_APPLICATION_ID = 'app-1';
    process.env.NEXT_PUBLIC_DATADOG_CLIENT_TOKEN = 'tok-1';
    process.env.NEXT_PUBLIC_API_URL = 'https://api.example.com';
    process.env.NEXT_PUBLIC_DATADOG_ALLOWED_TRACING_URLS = 'https://extra.example.com';
    process.env.NEXT_PUBLIC_DATADOG_ENABLE_SESSION_REPLAY = 'true';
    process.env.NEXT_PUBLIC_DATADOG_SESSION_REPLAY_SAMPLE_RATE = '50';

    const dd = require('@/lib/datadog');
    const { datadogRum } = require('@datadog/browser-rum');

    dd.initDatadog();
    dd.initDatadog(); // second call is idempotent no-op
    expect(datadogRum.init).toHaveBeenCalledTimes(1);
    expect(datadogRum.startSessionReplayRecording).toHaveBeenCalledTimes(1);

    dd.setDatadogUser({ name: 'Alice' });
    expect(datadogRum.setUser).toHaveBeenCalledWith({
      id: 'Alice',
      name: 'Alice',
      email: undefined,
    });

    dd.trackDatadogAction('btn_click', { page: 'home' });
    expect(datadogRum.addAction).toHaveBeenCalledWith('btn_click', { page: 'home' });

    dd.trackDatadogError(new Error('Oops'), { area: 'test' });
    dd.trackDatadogError('String error');
    expect(datadogRum.addError).toHaveBeenCalledTimes(2);

    dd.trackLoginOncePerSession({ id: 'U1', email: 'u1@mips.com' });
    dd.trackLoginOncePerSession({ id: 'U1', email: 'u1@mips.com' }); // guarded
    expect(datadogRum.addAction).toHaveBeenCalledWith(
      'login_user_authenticated',
      expect.objectContaining({ login_user_id: 'u1' })
    );

    dd.resetLoginTracking();
    dd.clearDatadogUser();
    expect(datadogRum.clearUser).toHaveBeenCalled();
  });

  it('handles invalid sample rate fallback', () => {
    process.env.NEXT_PUBLIC_DATADOG_APPLICATION_ID = 'app-2';
    process.env.NEXT_PUBLIC_DATADOG_CLIENT_TOKEN = 'tok-2';
    process.env.NEXT_PUBLIC_DATADOG_SESSION_REPLAY_SAMPLE_RATE = '200';
    process.env.NEXT_PUBLIC_DATADOG_ENABLE_SESSION_REPLAY = 'false';

    const dd = require('@/lib/datadog');
    const { datadogRum } = require('@datadog/browser-rum');

    dd.initDatadog();
    expect(datadogRum.init).toHaveBeenCalledWith(
      expect.objectContaining({ sessionReplaySampleRate: 0 })
    );
    expect(datadogRum.startSessionReplayRecording).not.toHaveBeenCalled();
  });
});

