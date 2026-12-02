import {
  UNTITLED_CONFIG_NAME,
  FORM_PREVIEW_ONLY_TOOLTIP,
  formPreviewTitle,
  defaultsForPath,
  mergeConfig,
} from '@/components/configurator/header/configuratorHeaderDefaults';
import { readConfiguratorProjectTitleFromSession } from '@/utils/configurator/projectSession';

jest.mock('@/utils/configurator/projectSession', () => ({
  readConfiguratorProjectTitleFromSession: jest.fn(),
}));

const mockReadTitle = jest.mocked(readConfiguratorProjectTitleFromSession);

describe('configuratorHeaderDefaults', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReadTitle.mockReturnValue(null);
  });

  it('formPreviewTitle formats display label with Form Preview suffix', () => {
    expect(formPreviewTitle('I8500')).toContain('Form Preview');
    expect(formPreviewTitle('RavenDrive')).toContain('Form Preview');
  });

  describe('defaultsForPath', () => {
    it('returns hub defaults for /configurator', () => {
      const cfg = defaultsForPath('/configurator', null);
      expect(cfg.title).toBe('Configurator Studio');
      expect(cfg.showSaveAction).toBe(false);
      expect(cfg.createConfigHref).toBe('/configurator/I8500');
      expect(cfg.breadcrumbs).toEqual([
        { label: 'Dev Tools', href: '/customerportal' },
        { label: 'Config Studio', href: '/configurator' },
      ]);
    });

    it('returns form preview defaults for legacyRavenDrive', () => {
      const cfg = defaultsForPath('/configurator/ravenDrive', null);
      expect(cfg.title).toBe(formPreviewTitle('RavenDrive'));
      expect(cfg.showPreviewOnlyBadge).toBe(true);
      expect(cfg.previewOnlyTooltip).toBe(FORM_PREVIEW_ONLY_TOOLTIP);
      expect(cfg.createConfigHref).toBeNull();
      expect(cfg.showSaveAction).toBe(false);
    });

    it('returns form preview defaults for legacyForm', () => {
      const cfg = defaultsForPath('/configurator/I8500', null);
      expect(cfg.title).toBe(formPreviewTitle('I8500'));
      expect(cfg.showPreviewOnlyBadge).toBe(true);
      expect(cfg.breadcrumbs).toHaveLength(3);
    });

    it('returns studio defaults for projectNew with session title and fallback', () => {
      mockReadTitle.mockReturnValueOnce('Alpha Project');
      const withSession = defaultsForPath('/configurator/project/proj-1/new', null);
      expect(withSession.title).toBe(UNTITLED_CONFIG_NAME);
      expect(withSession.titleEditable).toBe(true);
      expect(withSession.showSaveAction).toBe(true);
      expect(withSession.saveActionLabel).toBe('Save');
      expect(withSession.breadcrumbs[2]).toEqual({
        label: 'Alpha Project',
        href: '/configurator/project/proj-1',
      });

      mockReadTitle.mockReturnValueOnce(null);
      const withoutSession = defaultsForPath('/configurator/project/proj-1/new', null);
      expect(withoutSession.breadcrumbs[2].label).toBe('Project');
    });

    it('returns studio defaults for projectSaved', () => {
      mockReadTitle.mockReturnValueOnce('Beta Project');
      const cfg = defaultsForPath(
        '/configurator/project/proj-2/12345678-1234-4234-8234-123456789abc',
        null
      );
      expect(cfg.title).toBe(UNTITLED_CONFIG_NAME);
      expect(cfg.showSaveAction).toBe(true);
      expect(cfg.breadcrumbs[2].label).toBe('Beta Project');
    });

    it('returns projectHub defaults with session title and Loading... fallback', () => {
      mockReadTitle.mockReturnValueOnce('Gamma Project');
      const withSession = defaultsForPath('/configurator/project/proj-3', null);
      expect(withSession.title).toBe('Gamma Project');
      expect(withSession.breadcrumbs[2]).toEqual({ label: 'Gamma Project' });

      mockReadTitle.mockReturnValueOnce(null);
      const withoutSession = defaultsForPath('/configurator/project/proj-3', null);
      expect(withoutSession.title).toBe('Loading...');
      expect(withoutSession.breadcrumbs[2]).toEqual({ label: 'Loading...' });
    });

    it('returns default Configurator Studio header for unknown routes', () => {
      const cfg = defaultsForPath('/some/unknown/route', null);
      expect(cfg.title).toBe('Configurator Studio');
      expect(cfg.showSaveAction).toBe(false);
    });
  });

  describe('mergeConfig', () => {
    it('returns defaults when override is null', () => {
      const cfg = mergeConfig('/configurator', null, null);
      expect(cfg.title).toBe('Configurator Studio');
    });

    it('merges override while preserving default breadcrumbs when override.breadcrumbs is omitted', () => {
      const cfg = mergeConfig('/configurator', null, { title: 'Custom Title' });
      expect(cfg.title).toBe('Custom Title');
      expect(cfg.breadcrumbs).toHaveLength(2);
    });

    it('replaces breadcrumbs when override.breadcrumbs is provided', () => {
      const customCrumbs = [{ label: 'Home', href: '/' }];
      const cfg = mergeConfig('/configurator', null, {
        title: 'Custom',
        breadcrumbs: customCrumbs,
      });
      expect(cfg.breadcrumbs).toEqual(customCrumbs);
    });
  });
});
