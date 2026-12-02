import {
  PPA_COMPARE_META_LABELS,
  PPA_COMPARE_ROW_LABELS,
  visiblePpaRowLabels,
} from '@/components/configurator/ppa/comparison/grids/ppaCompareRows';

describe('visiblePpaRowLabels', () => {
  it('returns all labels when showDifferences is off', () => {
    expect(visiblePpaRowLabels(false, { fmax: 1 }, [{ fmax: 2 }])).toEqual(PPA_COMPARE_ROW_LABELS);
  });

  it('returns all labels when there are no compared columns', () => {
    expect(visiblePpaRowLabels(true, { fmax: 1 }, [])).toEqual(PPA_COMPARE_ROW_LABELS);
  });

  it('keeps meta rows and only metric rows that differ from baseline', () => {
    const labels = visiblePpaRowLabels(true, { fmax: 1, logic_area: 10, benchmark: 'A' }, [
      { fmax: 2, logic_area: 10, benchmark: 'A' },
    ]);
    expect(labels.slice(0, PPA_COMPARE_META_LABELS.length)).toEqual([...PPA_COMPARE_META_LABELS]);
    expect(labels).toContain('Fmax');
    expect(labels).not.toContain('Logic area');
    expect(labels).not.toContain('Benchmark');
  });

  it('hides rows that match baseline or are n/a on every column', () => {
    const labels = visiblePpaRowLabels(true, { fmax: 1 }, [{ fmax: 1 }]);
    expect(labels).not.toContain('Fmax');
    expect(labels).not.toContain('Logic area');
  });

  it('treats n/a vs a value as a difference', () => {
    const labels = visiblePpaRowLabels(true, { fmax: 1 }, [null]);
    expect(labels).toContain('Fmax');
  });
});
