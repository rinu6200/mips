import { formatCompareDelta, formatVsBaseline, toComparableNumber, valuesDiffer } from '@/utils/configurator/ppa/compareDelta';

describe('compareDelta', () => {
  describe('toComparableNumber', () => {
    it('parses numbers and numeric strings', () => {
      expect(toComparableNumber(4)).toBe(4);
      expect(toComparableNumber('4')).toBe(4);
      expect(toComparableNumber('12.5')).toBe(12.5);
      expect(toComparableNumber('Yes')).toBeNull();
      expect(toComparableNumber(null)).toBeNull();
    });
  });

  describe('formatCompareDelta', () => {
    it('returns signed amount and percent', () => {
      expect(formatCompareDelta(12, 10)).toEqual({
        amount: '+2',
        percent: '+20%',
        direction: 'up',
      });
      expect(formatCompareDelta(8, 10)).toEqual({
        amount: '-2',
        percent: '-20%',
        direction: 'down',
      });
    });

    it('hides identical values and skips non-numeric pairs', () => {
      expect(formatCompareDelta(10, 10)).toBeNull();
      expect(formatCompareDelta(null, 10)).toBeNull();
    });

    it('omits percent when the baseline is zero', () => {
      expect(formatCompareDelta(4, 0)).toEqual({
        amount: '+4',
        percent: null,
        direction: 'up',
      });
    });
  });

  describe('formatVsBaseline', () => {
    it('shows vs {baseline} for non-numeric differences', () => {
      expect(formatVsBaseline('Yes', 'No', 'No')).toBe('vs No');
      expect(formatVsBaseline('Yes', null, 'N/A')).toBe('vs N/A');
    });

    it('hides matching values and numeric pairs', () => {
      expect(formatVsBaseline('Yes', 'Yes', 'Yes')).toBeNull();
      expect(formatVsBaseline(8, 4, '4')).toBeNull();
      expect(formatVsBaseline(null, '', 'N/A')).toBeNull();
    });
  });

  describe('valuesDiffer', () => {
    it('compares numbers and strings', () => {
      expect(valuesDiffer(4, 4)).toBe(false);
      expect(valuesDiffer('4', 4)).toBe(false);
      expect(valuesDiffer(8, 4)).toBe(true);
      expect(valuesDiffer('Yes', 'No')).toBe(true);
      expect(valuesDiffer('Yes', 'Yes')).toBe(false);
      expect(valuesDiffer(null, 4)).toBe(true);
      expect(valuesDiffer(null, '')).toBe(false);
    });
  });
});
