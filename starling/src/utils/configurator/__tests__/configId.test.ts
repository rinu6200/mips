import { isConfiguratorConfigIdSegment } from '@/utils/configurator/configId';

describe('isConfiguratorConfigIdSegment', () => {
    it('returns true for valid v4 UUIDs', () => {
        expect(isConfiguratorConfigIdSegment('123e4567-e89b-12d3-a456-426614174000')).toBe(true);
        expect(isConfiguratorConfigIdSegment('c9bf9e57-1685-4c89-bafb-ff5af830be8a')).toBe(true);
        expect(isConfiguratorConfigIdSegment('C9BF9E57-1685-4C89-BAFB-FF5AF830BE8A')).toBe(true);
    });

    it('returns false for invalid UUID strings', () => {
        expect(isConfiguratorConfigIdSegment('not-a-uuid')).toBe(false);
        expect(isConfiguratorConfigIdSegment('123')).toBe(false);
        expect(isConfiguratorConfigIdSegment('')).toBe(false);
        expect(isConfiguratorConfigIdSegment('123e4567-e89b-92d3-a456-426614174000')).toBe(false); // invalid version 9
    });
});

