import { compareRowBg } from '@/components/configurator/ppa/comparison/grids/ppaCompareRows';
import { cn } from '@/lib/utils';

/** Empty trailing column so zebra rows continue across leftover width. */
export function CompareGridRowFill({ rowCount }: { rowCount: number }) {
  return (
    <div className="contents" aria-hidden>
      {Array.from({ length: rowCount }, (_, rowIndex) => (
        <div
          key={rowIndex}
          className={cn(
            compareRowBg(rowIndex),
            rowIndex < rowCount - 1 && 'border-b border-b-border'
          )}
        />
      ))}
    </div>
  );
}
