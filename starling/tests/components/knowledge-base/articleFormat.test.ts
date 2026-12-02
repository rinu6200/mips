import { getArticleTypeVariant, formatPublishedDate } from '@/components/knowledge-base/articleFormat';

describe('articleFormat', () => {
  it('maps all article types to their badge variants', () => {
    expect(getArticleTypeVariant('How To')).toBe('success-light');
    expect(getArticleTypeVariant('Example/Script')).toBe('info-light');
    expect(getArticleTypeVariant('Training')).toBe('amber-light');
    expect(getArticleTypeVariant('Known Issues & Troubleshooting')).toBe('danger-light');
    expect(getArticleTypeVariant('Other')).toBe('violet-light');
  });

  it('formats published dates properly', () => {
    expect(formatPublishedDate(null)).toBe('—');
    expect(formatPublishedDate(undefined)).toBe('—');
    expect(formatPublishedDate('invalid-date')).toBe('—');
    expect(formatPublishedDate('2026-05-15T12:00:00Z')).toContain('2026');
  });
});

