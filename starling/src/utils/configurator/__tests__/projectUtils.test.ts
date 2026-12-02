import {
    projectColorMarkClass,
    getProjectInitials,
} from '@/utils/configurator/projectUtils';

describe('projectUtils', () => {
    describe('projectColorMarkClass', () => {
        it('returns appropriate color class for known tags', () => {
            expect(projectColorMarkClass('orange')).toBe('bg-brand-primary/10 text-brand-primary');
            expect(projectColorMarkClass('blue')).toBe('bg-sky-100 text-sky-800');
            expect(projectColorMarkClass('teal')).toBe('bg-teal-100 text-teal-800');
            expect(projectColorMarkClass('violet')).toBe('bg-accent-violet/15 text-accent-violet');
            expect(projectColorMarkClass('rose')).toBe('bg-rose-100 text-rose-800');
        });

        it('defaults to orange class for null, undefined, or unknown tag', () => {
            expect(projectColorMarkClass(null)).toBe('bg-brand-primary/10 text-brand-primary');
            expect(projectColorMarkClass(undefined)).toBe('bg-brand-primary/10 text-brand-primary');
            expect(projectColorMarkClass('unknown' as any)).toBe('bg-brand-primary/10 text-brand-primary');
        });
    });

    describe('getProjectInitials', () => {
        it('returns em dash for empty or whitespace title', () => {
            expect(getProjectInitials('')).toBe('—');
            expect(getProjectInitials('   ')).toBe('—');
        });

        it('returns two initials for multi-word titles', () => {
            expect(getProjectInitials('Starling Frontend')).toBe('SF');
            expect(getProjectInitials('Alpha Beta Gamma')).toBe('AG');
        });

        it('returns first two letters uppercase for single-word titles', () => {
            expect(getProjectInitials('Starling')).toBe('ST');
            expect(getProjectInitials('A')).toBe('A');
        });
    });
});

