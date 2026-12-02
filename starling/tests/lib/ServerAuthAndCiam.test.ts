import {
  getDomainMappings,
  getGroupsForEmail,
  findGroupForEmail,
  INTERNAL_DOMAINS,
  EMAIL_MAPPINGS,
} from '@/config/groupMapping';
import {
  getCiamConfig,
  buildCiamAuthorizeUrl,
  buildCiamLogoutUrl,
} from '@/lib/ciam';
import {
  initDatadog,
  setDatadogUser,
  clearDatadogUser,
  trackDatadogAction,
  resetLoginTracking,
} from '@/lib/datadog';
import { sendMentionNotifications } from '@/lib/mentionNotifications';
import { datadogRum } from '@datadog/browser-rum';
import { http } from '@/lib/http';

jest.mock('@datadog/browser-rum', () => ({
  datadogRum: {
    init: jest.fn(),
    startSessionReplayRecording: jest.fn(),
    setUser: jest.fn(),
    clearUser: jest.fn(),
    addAction: jest.fn(),
  },
}));

jest.mock('@/lib/http', () => ({
  http: {
    post: jest.fn(),
  },
}));

describe('Server Auth, CIAM & Infrastructure Services', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('groupMapping', () => {
    it('returns internal domains containing mips.com', () => {
      expect(INTERNAL_DOMAINS).toContain('mips.com');
    });

    it('returns domain mappings based on environment variable', () => {
      process.env.GROUP_MIPS_COM = 'group-mips-123';
      const mappings = getDomainMappings();
      expect(mappings['mips.com']).toEqual(['group-mips-123']);
    });

    it('validates email and extracts groups for mips email', () => {
      process.env.GROUP_MIPS_COM = 'group-mips-123';
      const groups = getGroupsForEmail('user@mips.com');
      expect(groups).toEqual(['group-mips-123']);

      // Invalid emails
      expect(getGroupsForEmail('')).toEqual([]);
      expect(getGroupsForEmail('invalid-email')).toEqual([]);
      expect(getGroupsForEmail('user@bad..domain')).toEqual([]);
      expect(getGroupsForEmail('user@-domain.com')).toEqual([]);
      expect(getGroupsForEmail('user@external.org')).toEqual([]);
    });

    it('handles exact email mapping match', () => {
      EMAIL_MAPPINGS['special@mips.com'] = ['special-group-id'];
      const groups = getGroupsForEmail('special@mips.com');
      expect(groups).toContain('special-group-id');
      delete EMAIL_MAPPINGS['special@mips.com'];
    });

    it('findGroupForEmail returns groupIds and descriptive groupNames', () => {
      process.env.GROUP_MIPS_COM = 'group-mips-123';
      process.env.GROUP_SIEMENS_COM = 'group-siemens-123';
      process.env.GROUP_MICROSOFT_COM = 'group-ms-123';
      process.env.ADMIN_GROUP_ID = 'admin-grp';
      process.env.CONTRACTOR_GROUP_ID = 'contractor-grp';
      process.env.GROUP_DEFAULT = 'default-grp';
      process.env.BASE_GROUP_ID = 'base-grp';

      const res = findGroupForEmail('engineer@mips.com');
      expect(res.groupIds).toEqual(['group-mips-123']);
      expect(res.groupNames).toEqual(['mips-users']);

      // Test all named group branches in findGroupForEmail
      EMAIL_MAPPINGS['multi@custom.com'] = [
        'group-siemens-123',
        'group-ms-123',
        'admin-grp',
        'contractor-grp',
        'default-grp',
        'base-grp',
        'dynamic-grp'
      ];
      const multiRes = findGroupForEmail('multi@custom.com');
      expect(multiRes.groupNames).toEqual([
        'siemens-users',
        'microsoft-users',
        'admin-users',
        'contractors',
        'default-users',
        'general-users',
        'custom.com-users'
      ]);
      delete EMAIL_MAPPINGS['multi@custom.com'];
    });
  });

  describe('ciam', () => {
    it('returns null if environment variables are missing', () => {
      delete process.env.NEXT_PUBLIC_CIAM_TENANT_NAME;
      delete process.env.NEXT_PUBLIC_CIAM_TENANT_ID;
      expect(getCiamConfig()).toBeNull();
      expect(buildCiamAuthorizeUrl('/dashboard')).toBeNull();
      expect(buildCiamLogoutUrl('/login')).toBeNull();
    });

    it('builds authorize and logout URLs when configured', () => {
      process.env.NEXT_PUBLIC_CIAM_TENANT_NAME = 'mipstenant';
      process.env.NEXT_PUBLIC_CIAM_TENANT_ID = 'tenant-id-123';
      process.env.NEXT_PUBLIC_CIAM_CLIENT_ID = 'client-id-456';
      process.env.NEXT_PUBLIC_CIAM_POLICY = 'B2C_1A_SIGNUP_SIGNIN';

      const authUrl = buildCiamAuthorizeUrl('/tickets');
      expect(authUrl).toContain('mipstenant.ciamlogin.com');
      expect(authUrl).toContain('client_id=client-id-456');
      expect(authUrl).toContain('state=%2Ftickets');

      const logoutUrl = buildCiamLogoutUrl('/login', 'user@example.com');
      expect(logoutUrl).toContain('mipstenant.ciamlogin.com');
      expect(logoutUrl).toContain('logout_hint=user%40example.com');
    });
  });

  describe('datadog', () => {
    it('initializes Datadog RUM and registers user actions', () => {
      process.env.NEXT_PUBLIC_DATADOG_APPLICATION_ID = 'datadog-app-id';
      process.env.NEXT_PUBLIC_DATADOG_CLIENT_TOKEN = 'datadog-token';
      process.env.NEXT_PUBLIC_DATADOG_ENABLE_SESSION_REPLAY = 'true';
      process.env.NEXT_PUBLIC_DATADOG_SESSION_REPLAY_SAMPLE_RATE = '100';

      initDatadog();
      expect(datadogRum.init).toHaveBeenCalled();

      setDatadogUser({ id: 'u-1', name: 'Dev', email: 'dev@mips.com' });
      expect(datadogRum.setUser).toHaveBeenCalledWith({
        id: 'u-1',
        name: 'Dev',
        email: 'dev@mips.com',
      });

      trackDatadogAction('button_click', { button: 'save' });
      expect(datadogRum.addAction).toHaveBeenCalledWith('button_click', { button: 'save' });

      clearDatadogUser();
      expect(datadogRum.clearUser).toHaveBeenCalled();

      resetLoginTracking();
    });
  });

  describe('mentionNotifications', () => {
    it('sends notification request for mentioned users', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          sentTo: ['user-1'],
          failed: [],
          message: 'Notifications sent',
        }),
      });

      const response = await sendMentionNotifications({
        mentionedUserIds: ['user-1'],
        mentionedBy: 'admin',
        contextType: 'ticket',
        contextId: 'STAR-101',
        contextTitle: 'Urgent Issue',
        preview: 'Hey @user-1 take a look',
        htmlContent: '<p>Hey @user-1 take a look</p>',
        contextUrl: 'https://starling.mips.com/tickets/STAR-101',
      });

      expect(response.success).toBe(true);
      expect(response.sentTo).toEqual(['user-1']);
    });
  });
});
