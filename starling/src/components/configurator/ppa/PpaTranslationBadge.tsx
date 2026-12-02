import { AlertTriangle } from 'lucide-react';
import { Tooltip } from '@/components/ui/Tooltip/Tooltip';

type PpaTranslationBadgeProps = {
  techNodeTranslated: boolean | null;
};

export function PpaTranslationBadge({ techNodeTranslated }: PpaTranslationBadgeProps) {
  if (techNodeTranslated === null) return null;

  const translated = techNodeTranslated;
  const tooltip = translated
    ? 'PPA metrics were translated from the source tech node to the selected node.'
    : 'PPA metrics are an exact match for the selected tech node.';

  const badge = (
    <span
      className={
        translated
          ? 'inline-flex items-center gap-1 rounded-full border border-amber-400/80 bg-amber-100 px-2 py-1 text-xs font-semibold leading-none text-amber-900 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-200'
          : 'inline-flex items-center gap-1 rounded-full border border-green-600/80 bg-green-100 px-2 py-1 text-xs font-semibold leading-none text-green-900 dark:border-green-500 dark:bg-green-950/40 dark:text-green-200'
      }
    >
      {translated ? (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
      ) : null}
      {translated ? 'Translated' : 'Exact match'}
    </span>
  );

  return (
    <Tooltip
      content={tooltip}
      position="bottom"
      wrapperClassName="inline-flex"
      className="!w-24 !whitespace-normal text-left normal-case"
    >
      {badge}
    </Tooltip>
  );
}
