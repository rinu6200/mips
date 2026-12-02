import {
    formatConfiguratorShortDate,
    formatConfiguratorDateTime,
} from '@/utils/configurator/format';

describe('formatConfigurator utilities', () => {
    describe('formatConfiguratorShortDate', () => {
        it('formats ISO string to short date', () => {
            const formatted = formatConfiguratorShortDate('2026-01-15T12:00:00Z');
            expect(formatted).toMatch(/15 Jan 2026/);
        });
    });

    describe('formatConfiguratorDateTime', () => {
        it('returns em dash for null, undefined, or empty/whitespace string', () => {
            expect(formatConfiguratorDateTime(null)).toBe('—');
            expect(formatConfiguratorDateTime(undefined)).toBe('—');
            expect(formatConfiguratorDateTime('')).toBe('—');
            expect(formatConfiguratorDateTime('   ')).toBe('—');
        });

        it('returns em dash for invalid date strings', () => {
            expect(formatConfiguratorDateTime('invalid-date')).toBe('—');
        });

        it('formats valid date with date and time', () => {
            const formatted = formatConfiguratorDateTime('2026-01-15T12:30:00Z');
            expect(formatted).toContain('15 Jan 2026');
        });
    });
});

