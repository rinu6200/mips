import {
    viewerOwnsConfiguration,
    isConfigurationStatusDraft,
} from '@/utils/configurator/ownership';

describe('configurator ownership utilities', () => {
    describe('viewerOwnsConfiguration', () => {
        it('returns false when viewer email is missing or empty', () => {
            expect(viewerOwnsConfiguration('author@mips.com', null)).toBe(false);
            expect(viewerOwnsConfiguration('author@mips.com', undefined)).toBe(false);
            expect(viewerOwnsConfiguration('author@mips.com', '')).toBe(false);
            expect(viewerOwnsConfiguration('author@mips.com', '   ')).toBe(false);
        });

        it('returns true when author email is missing or empty', () => {
            expect(viewerOwnsConfiguration(null, 'viewer@mips.com')).toBe(true);
            expect(viewerOwnsConfiguration(undefined, 'viewer@mips.com')).toBe(true);
            expect(viewerOwnsConfiguration('', 'viewer@mips.com')).toBe(true);
        });

        it('returns true when author matches viewer case-insensitively', () => {
            expect(viewerOwnsConfiguration('User@Mips.com', 'user@mips.com')).toBe(true);
        });

        it('returns false when author and viewer do not match', () => {
            expect(viewerOwnsConfiguration('author@mips.com', 'viewer@mips.com')).toBe(false);
        });
    });

    describe('isConfigurationStatusDraft', () => {
        it('returns true for draft status case-insensitively', () => {
            expect(isConfigurationStatusDraft('draft')).toBe(true);
            expect(isConfigurationStatusDraft('DRAFT')).toBe(true);
            expect(isConfigurationStatusDraft(' Draft ')).toBe(true);
        });

        it('returns false for other statuses or falsy values', () => {
            expect(isConfigurationStatusDraft('published')).toBe(false);
            expect(isConfigurationStatusDraft(null)).toBe(false);
            expect(isConfigurationStatusDraft(undefined)).toBe(false);
            expect(isConfigurationStatusDraft('')).toBe(false);
        });
    });

});

