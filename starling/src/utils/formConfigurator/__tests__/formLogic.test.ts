import { evaluateShowIf } from '@/utils/formConfigurator/formLogic';

describe('evaluateShowIf', () => {
    it('returns true when conditions is undefined, null, or empty array', () => {
        expect(evaluateShowIf(undefined, {})).toBe(true);
        expect(evaluateShowIf([], {})).toBe(true);
        expect(evaluateShowIf(null as any, {})).toBe(true);
    });

    it('evaluates ">" condition correctly', () => {
        expect(evaluateShowIf([{ field: 'count', condition: '>', value: 5 } as any], { count: 10 })).toBe(true);
        expect(evaluateShowIf([{ field: 'count', condition: '>', value: 5 } as any], { count: 3 })).toBe(false);
    });

    it('evaluates "<" condition correctly', () => {
        expect(evaluateShowIf([{ field: 'count', condition: '<', value: 5 } as any], { count: 3 })).toBe(true);
        expect(evaluateShowIf([{ field: 'count', condition: '<', value: 5 } as any], { count: 10 })).toBe(false);
    });

    it('evaluates "=" and "!=" conditions correctly', () => {
        expect(evaluateShowIf([{ field: 'status', condition: '=', value: 'active' } as any], { status: 'active' })).toBe(true);
        expect(evaluateShowIf([{ field: 'status', condition: '=', value: 'active' } as any], { status: 'inactive' })).toBe(false);

        expect(evaluateShowIf([{ field: 'status', condition: '!=', value: 'inactive' } as any], { status: 'active' })).toBe(true);
        expect(evaluateShowIf([{ field: 'status', condition: '!=', value: 'inactive' } as any], { status: 'inactive' })).toBe(false);
    });

    it('evaluates "in" condition correctly', () => {
        expect(evaluateShowIf([{ field: 'type', condition: 'in', value: ['A', 'B'] } as any], { type: 'A' })).toBe(true);
        expect(evaluateShowIf([{ field: 'type', condition: 'in', value: ['A', 'B'] } as any], { type: 'C' })).toBe(false);
        expect(evaluateShowIf([{ field: 'type', condition: 'in', value: 'not-an-array' } as any], { type: 'A' })).toBe(false);
    });

    it('evaluates "notIn" condition correctly', () => {
        expect(evaluateShowIf([{ field: 'type', condition: 'notIn', value: ['A', 'B'] } as any], { type: 'C' })).toBe(true);
        expect(evaluateShowIf([{ field: 'type', condition: 'notIn', value: ['A', 'B'] } as any], { type: 'A' })).toBe(false);
        expect(evaluateShowIf([{ field: 'type', condition: 'notIn', value: 'not-an-array' } as any], { type: 'A' })).toBe(true);
    });

    it('evaluates "exists" condition and defaults to "exists" when condition is not provided', () => {
        expect(evaluateShowIf([{ field: 'val', condition: 'exists' } as any], { val: 'something' })).toBe(true);
        expect(evaluateShowIf([{ field: 'val', condition: 'exists' } as any], { val: '' })).toBe(false);
        expect(evaluateShowIf([{ field: 'val', condition: 'exists' } as any], { val: null })).toBe(false);
        expect(evaluateShowIf([{ field: 'val', condition: 'exists' } as any], {})).toBe(false);

        // default condition
        expect(evaluateShowIf([{ field: 'val' } as any], { val: 'defined' })).toBe(true);
        expect(evaluateShowIf([{ field: 'val' } as any], { val: '' })).toBe(false);
    });

    it('handles unknown condition with console.warn and returns false', () => {
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        expect(evaluateShowIf([{ field: 'val', condition: 'unknownOp' } as any], { val: 'test' })).toBe(false);
        expect(warnSpy).toHaveBeenCalled();
        warnSpy.mockRestore();
    });
});

