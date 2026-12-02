import {
    normalizeConfiguratorPathname,
    parseConfiguratorRoute,
    savedProjectConfigFromRoute,
    projectIdForStudioRoute,
    projectIdFromConfiguratorRoute,
    isStudioConfiguratorRoute,
    isFormPreviewRoute,
} from '@/utils/configurator/route';

describe('configurator route utilities', () => {
    describe('normalizeConfiguratorPathname', () => {
        it('strips trailing slashes and handles root', () => {
            expect(normalizeConfiguratorPathname('/configurator/')).toBe('/configurator');
            expect(normalizeConfiguratorPathname('/configurator/project/p1/')).toBe('/configurator/project/p1');
            expect(normalizeConfiguratorPathname('/')).toBe('/');
            expect(normalizeConfiguratorPathname('')).toBe('/');
        });
    });

    describe('parseConfiguratorRoute', () => {
        it('identifies /configurator as hub', () => {
            expect(parseConfiguratorRoute('/configurator')).toEqual({ kind: 'hub' });
            expect(parseConfiguratorRoute('/configurator/')).toEqual({ kind: 'hub' });
        });

        it('identifies legacyRavenDrive route', () => {
            expect(parseConfiguratorRoute('/configurator/ravenDrive')).toEqual({ kind: 'legacyRavenDrive' });
        });

        it('identifies projectNew route', () => {
            expect(parseConfiguratorRoute('/configurator/project/prj-123/new')).toEqual({
                kind: 'projectNew',
                projectId: 'prj-123',
            });
        });

        it('identifies projectSaved route when segment is valid config UUID', () => {
            const uuid = 'c9bf9e57-1685-4c89-bafb-ff5af830be8a';
            expect(parseConfiguratorRoute(`/configurator/project/prj-123/${uuid}`)).toEqual({
                kind: 'projectSaved',
                projectId: 'prj-123',
                configId: uuid,
            });
        });

        it('falls through to unknown or handles invalid segment under project', () => {
            expect(parseConfiguratorRoute('/configurator/project/prj-123/not-a-uuid')).toEqual({ kind: 'unknown' });
        });

        it('identifies projectHub route', () => {
            expect(parseConfiguratorRoute('/configurator/project/prj-123')).toEqual({
                kind: 'projectHub',
                projectId: 'prj-123',
            });
        });

        it('identifies legacyForm route', () => {
            expect(parseConfiguratorRoute('/configurator/hawk')).toEqual({
                kind: 'legacyForm',
                formSegment: 'hawk',
            });
        });

        it('identifies unknown paths', () => {
            expect(parseConfiguratorRoute('/unknown')).toEqual({ kind: 'unknown' });
        });
    });

    describe('savedProjectConfigFromRoute', () => {
        it('extracts config when route is projectSaved', () => {
            expect(savedProjectConfigFromRoute({ kind: 'projectSaved', projectId: 'p1', configId: 'c1' })).toEqual({
                projectId: 'p1',
                configId: 'c1',
            });
        });

        it('returns null for other routes', () => {
            expect(savedProjectConfigFromRoute({ kind: 'hub' })).toBeNull();
            expect(savedProjectConfigFromRoute({ kind: 'projectNew', projectId: 'p1' })).toBeNull();
        });
    });

    describe('projectIdForStudioRoute', () => {
        it('returns projectId for projectNew and projectSaved', () => {
            expect(projectIdForStudioRoute({ kind: 'projectNew', projectId: 'p1' })).toBe('p1');
            expect(projectIdForStudioRoute({ kind: 'projectSaved', projectId: 'p2', configId: 'c2' })).toBe('p2');
        });

        it('returns null for other routes', () => {
            expect(projectIdForStudioRoute({ kind: 'projectHub', projectId: 'p3' })).toBeNull();
            expect(projectIdForStudioRoute({ kind: 'hub' })).toBeNull();
        });
    });

    describe('projectIdFromConfiguratorRoute', () => {
        it('returns projectId for all project route kinds', () => {
            expect(projectIdFromConfiguratorRoute({ kind: 'projectHub', projectId: 'p1' })).toBe('p1');
            expect(projectIdFromConfiguratorRoute({ kind: 'projectNew', projectId: 'p2' })).toBe('p2');
            expect(projectIdFromConfiguratorRoute({ kind: 'projectSaved', projectId: 'p3', configId: 'c3' })).toBe('p3');
        });

        it('returns null for non-project routes', () => {
            expect(projectIdFromConfiguratorRoute({ kind: 'hub' })).toBeNull();
            expect(projectIdFromConfiguratorRoute({ kind: 'legacyRavenDrive' })).toBeNull();
            expect(projectIdFromConfiguratorRoute({ kind: 'unknown' })).toBeNull();
        });
    });

    describe('isStudioConfiguratorRoute', () => {
        it('returns true for projectNew and projectSaved only', () => {
            expect(isStudioConfiguratorRoute({ kind: 'projectNew', projectId: 'p1' })).toBe(true);
            expect(isStudioConfiguratorRoute({ kind: 'projectSaved', projectId: 'p1', configId: 'c1' })).toBe(true);
            expect(isStudioConfiguratorRoute({ kind: 'projectHub', projectId: 'p1' })).toBe(false);
            expect(isStudioConfiguratorRoute({ kind: 'hub' })).toBe(false);
        });
    });

    describe('isFormPreviewRoute', () => {
        it('returns true for legacyForm and legacyRavenDrive', () => {
            expect(isFormPreviewRoute({ kind: 'legacyForm', formSegment: 'test' })).toBe(true);
            expect(isFormPreviewRoute({ kind: 'legacyRavenDrive' })).toBe(true);
            expect(isFormPreviewRoute({ kind: 'hub' })).toBe(false);
            expect(isFormPreviewRoute({ kind: 'projectHub', projectId: 'p1' })).toBe(false);
        });
    });
});

