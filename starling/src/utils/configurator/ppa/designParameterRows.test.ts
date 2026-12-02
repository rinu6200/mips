import {
  buildDesignParamRows,
  filterDesignParamDifferenceRows,
  flattenParams,
  formatParamValue,
  prettyParamLabel,
  unionParamKeys,
  unwrapParams,
} from '@/utils/configurator/ppa/designParameterRows';

describe('designParameterRows', () => {
  describe('unwrapParams', () => {
    it('returns a wrapped params object', () => {
      expect(unwrapParams({ config_id: 'abc', params: { num_cores: 4 } })).toEqual({
        num_cores: 4,
      });
    });

    it('returns a wrapped configData object when the rest is metadata', () => {
      expect(
        unwrapParams({ display_name: 'Base', configData: { ace: 'Yes' } })
      ).toEqual({ ace: 'Yes' });
    });

    it('returns the object as-is when it is already the param map', () => {
      expect(unwrapParams({ num_cores: 4, ace: 'Yes' })).toEqual({
        num_cores: 4,
        ace: 'Yes',
      });
    });

    it('does not unwrap a nested configData field that is one of many param keys', () => {
      const raw = { num_cores: 4, configData: { leftover: true } };
      expect(unwrapParams(raw)).toEqual(raw);
    });
  });

  describe('flattenParams', () => {
    it('keeps flat keys', () => {
      expect(flattenParams({ num_cores: 4, ace: 'Yes' })).toEqual({
        num_cores: 4,
        ace: 'Yes',
      });
    });

    it('flattens nested objects with dotted paths', () => {
      expect(
        flattenParams({
          CoreOptions: { num_cores: 4, L1: { icache_size: 32 } },
          ace: 'Yes',
        })
      ).toEqual({
        'CoreOptions.num_cores': 4,
        'CoreOptions.L1.icache_size': 32,
        ace: 'Yes',
      });
    });

    it('treats arrays as leaves', () => {
      expect(flattenParams({ ports: [1, 2] })).toEqual({ ports: [1, 2] });
    });
  });

  describe('unionParamKeys', () => {
    it('keeps base key order then appends extras', () => {
      expect(
        unionParamKeys({ b: 1, a: 2 }, [{ a: 3, c: 4 }, { d: 5, b: 6 }])
      ).toEqual(['b', 'a', 'c', 'd']);
    });
  });

  describe('buildDesignParamRows', () => {
    it('puts flat keys first and groups dotted keys by the first segment', () => {
      const rows = buildDesignParamRows([
        'ace',
        'CoreOptions.num_cores',
        'CoreOptions.L1.icache_size',
        'IOCU.size',
      ]);

      expect(rows).toEqual([
        { type: 'name', label: 'Config name' },
        { type: 'field', key: 'ace', label: 'Ace' },
        { type: 'group', id: 'CoreOptions', label: 'Core Options' },
        { type: 'field', key: 'CoreOptions.num_cores', label: 'Num cores' },
        { type: 'field', key: 'CoreOptions.L1.icache_size', label: 'L1 icache size' },
        { type: 'group', id: 'IOCU', label: 'IOCU' },
        { type: 'field', key: 'IOCU.size', label: 'Size' },
      ]);
    });
  });

  describe('formatParamValue', () => {
    it('formats primitives and skips empty values', () => {
      expect(formatParamValue(true)).toBe('Yes');
      expect(formatParamValue(false)).toBe('No');
      expect(formatParamValue(4)).toBe('4');
      expect(formatParamValue('Yes')).toBe('Yes');
      expect(formatParamValue('')).toBeNull();
      expect(formatParamValue(null)).toBeNull();
      expect(formatParamValue([1, 2])).toBe('[1,2]');
    });
  });

  describe('filterDesignParamDifferenceRows', () => {
    const rows = buildDesignParamRows([
      'ace',
      'CoreOptions.num_cores',
      'CoreOptions.size',
      'IOCU.size',
    ]);

    it('keeps config name and rows that differ from baseline', () => {
      expect(
        filterDesignParamDifferenceRows(
          rows,
          {
            ace: 'Yes',
            'CoreOptions.num_cores': 4,
            'CoreOptions.size': 8,
            'IOCU.size': 1,
          },
          [
            {
              ace: 'Yes',
              'CoreOptions.num_cores': 8,
              'CoreOptions.size': 8,
              'IOCU.size': 1,
            },
          ]
        )
      ).toEqual([
        { type: 'name', label: 'Config name' },
        { type: 'group', id: 'CoreOptions', label: 'Core Options' },
        { type: 'field', key: 'CoreOptions.num_cores', label: 'Num cores' },
      ]);
    });

    it('hides rows that are n/a on every column and drops empty groups', () => {
      expect(
        filterDesignParamDifferenceRows(rows, { ace: 'Yes' }, [{ ace: 'Yes' }])
      ).toEqual([{ type: 'name', label: 'Config name' }]);
    });

    it('returns all rows when there are no compared columns', () => {
      expect(filterDesignParamDifferenceRows(rows, { ace: 'Yes' }, [])).toEqual(rows);
    });
  });

  describe('prettyParamLabel', () => {
    it('prettifies snake and camel case', () => {
      expect(prettyParamLabel('num_cores')).toBe('Num cores');
      expect(prettyParamLabel('CoreOptions')).toBe('Core Options');
    });
  });
});
