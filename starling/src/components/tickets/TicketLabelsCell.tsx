'use client';

import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useId,
} from 'react';
import { Badge } from '@/components/ui/Badge/Badge';
import { parseCustomLabels } from '@/utils/jiraAdapter';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface TicketLabelsCellProps {
  labels?: string[] | string | null;
}

const GAP = 4; // px between chips

// ─── Chip ────────────────────────────────────────────────────────────────────
// Uses project CSS theme variables so both light and dark modes are covered
// automatically without needing separate dark: overrides on each class.
export const CHIP_BASE_CLS =
  'inline-flex items-center shrink-0 h-[22px] px-2 text-xs font-medium leading-none ' +
  'rounded-[6px] border border-border bg-muted text-foreground ' +
  'overflow-hidden whitespace-nowrap select-none ' +
  'transition-colors duration-150';

const CHIP_OVERFLOW_CLS =
  'inline-flex items-center shrink-0 h-[22px] px-2 text-xs font-semibold leading-none ' +
  'rounded-[6px] border border-border bg-muted text-brand-primary ' +
  'cursor-pointer transition-all duration-150 ' +
  'hover:bg-accent hover:border-border ' +
  'select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// ─── Tooltip ─────────────────────────────────────────────────────────────────
interface TooltipProps {
  content: string;
  children: React.ReactElement<React.HTMLAttributes<HTMLElement>>;
  placement?: 'top' | 'bottom';
}

const Tooltip: React.FC<TooltipProps> = ({ content, children, placement = 'top' }) => {
  const [show, setShow] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleEnter = () => {
    timerRef.current = setTimeout(() => setShow(true), 300);
  };
  const handleLeave = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setShow(false);
  };

  return (
    <span
      className="relative inline-flex shrink-0 min-w-0"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      onFocus={handleEnter}
      onBlur={handleLeave}
    >
      {children}
      {show && content && (
        <span
          role="tooltip"
          className={
            'pointer-events-none absolute z-50 whitespace-nowrap rounded px-2 py-1 text-xs font-medium ' +
            'bg-neutral-800 text-white dark:bg-neutral-700 dark:text-neutral-100 shadow-md ' +
            'left-1/2 -translate-x-1/2 ' +
            (placement === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5')
          }
        >
          {content}
          <span
            className={
              'absolute left-1/2 -translate-x-1/2 border-4 border-transparent ' +
              (placement === 'top'
                ? 'top-full border-t-neutral-800 dark:border-t-neutral-700'
                : 'bottom-full border-b-neutral-800 dark:border-b-neutral-700')
            }
          />
        </span>
      )}
    </span>
  );
};

// ─── Popover ─────────────────────────────────────────────────────────────────
interface PopoverState {
  anchorEl: HTMLElement | null;
}

// ─── normalizeLabels ──────────────────────────────────────────────────────────
/**
 * Normalizes raw labels input using the unified parseCustomLabels helper:
 * - Trims strings
 * - Discards empty values
 * - Removes case-insensitive duplicates while preserving first display casing
 * - Handles strings, string arrays, Jira object arrays, and single objects
 */
export function normalizeLabels(raw: unknown): string[] {
  return parseCustomLabels(raw);
}

// ─── TicketLabelsCell ─────────────────────────────────────────────────────────
export const TicketLabelsCell: React.FC<TicketLabelsCellProps> = ({
  labels: rawLabels,
}) => {
  const labels = normalizeLabels(rawLabels);
  const total = labels.length;
  const uid = useId();

  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties>({});
  const [visibleCount, setVisibleCount] = useState<number>(total);

  // ── width calculation ──────────────────────────────────────────────────────
  const calculateVisible = useCallback(
    (containerWidth: number) => {
      if (!measureRef.current || containerWidth <= 0 || total === 0) return;

      const children = Array.from(measureRef.current.children) as HTMLElement[];
      if (children.length === 0) return;

      // last child = overflow chip placeholder
      const overflowEl = children[children.length - 1];
      const overflowWidth = overflowEl.getBoundingClientRect().width || 36;

      const labelWidths = children.slice(0, children.length - 1).map((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 ? rect.width : el.offsetWidth || 50;
      });

      // Can all chips fit without overflow indicator?
      let totalAllWidth = 0;
      for (let i = 0; i < total; i++) {
        totalAllWidth += labelWidths[i] + (i > 0 ? GAP : 0);
      }
      if (totalAllWidth <= containerWidth) {
        setVisibleCount(total);
        return;
      }

      // Find max m chips that fit alongside +N
      let currentWidth = 0;
      let maxFit = 0;
      for (let i = 0; i < total; i++) {
        const chipW = labelWidths[i];
        const widthNeeded =
          currentWidth + (i > 0 ? GAP : 0) + chipW + GAP + overflowWidth;
        if (widthNeeded <= containerWidth) {
          currentWidth += (i > 0 ? GAP : 0) + chipW;
          maxFit = i + 1;
        } else {
          break;
        }
      }

      setVisibleCount((prev) => (prev !== maxFit ? maxFit : prev));
    },
    [total],
  );

  useIsomorphicLayoutEffect(() => {
    if (total === 0) return;
    const container = containerRef.current;
    if (!container) return;

    const initialWidth = container.clientWidth;
    if (initialWidth > 0) calculateVisible(initialWidth);

    const observer = new ResizeObserver((entries) => {
      if (!entries.length) return;
      calculateVisible(entries[0].contentRect.width);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [calculateVisible, total]);

  // ── popover positioning ───────────────────────────────────────────────────
  useEffect(() => {
    if (!anchorEl) return;

    const updatePosition = () => {
      const rect = anchorEl.getBoundingClientRect();
      setPopoverStyle({
        position: 'fixed',
        top: rect.bottom + 6,
        left: rect.left,
        zIndex: 9999,
      });
    };

    updatePosition();

    // Close on outside click / Escape
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAnchorEl(null);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        anchorEl &&
        !anchorEl.contains(e.target as Node)
      ) {
        setAnchorEl(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [anchorEl]);

  // ── empty state ───────────────────────────────────────────────────────────
  if (total === 0) {
    return (
      <span className="text-neutral-400 dark:text-neutral-500 select-none">—</span>
    );
  }

  const hiddenCount = Math.max(0, total - visibleCount);
  const visibleLabels = labels.slice(0, visibleCount);
  const popoverOpen = Boolean(anchorEl);

  const handleOverflowClick = (e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget;
    setAnchorEl((prev) => (prev ? null : target));
  };

  return (
    <>
      {/* ── Visible chips row ─────────────────────────────────── */}
      <div
        ref={containerRef}
        data-testid="ticket-labels-container"
        className="flex items-center gap-1 w-full min-w-0 overflow-hidden flex-nowrap"
        style={{ maxWidth: '100%' }}
      >
        {visibleLabels.map((lbl, idx) => (
          <span
            key={`${uid}-${lbl}-${idx}`}
            data-testid="ticket-label-chip"
            className={CHIP_BASE_CLS}
            style={{ textOverflow: 'ellipsis' }}
          >
            {lbl}
          </span>
        ))}

        {hiddenCount > 0 && (
          <Tooltip
            content={`${hiddenCount} more label${hiddenCount !== 1 ? 's' : ''} — Click to view all`}
            placement="top"
          >
            <button
              type="button"
              data-testid="ticket-labels-overflow-chip"
              aria-label={`Show ${hiddenCount} more labels`}
              aria-expanded={popoverOpen}
              aria-controls={popoverOpen ? `${uid}-popover` : undefined}
              title={`${hiddenCount} more label${hiddenCount !== 1 ? 's' : ''} — Click to view all`}
              onClick={handleOverflowClick}
              className={CHIP_OVERFLOW_CLS}
            >
              +{hiddenCount}
            </button>
          </Tooltip>
        )}
      </div>

      {/* ── Popover (portal-like via fixed positioning) ───────── */}
      {popoverOpen && (
        <div
          ref={popoverRef}
          id={`${uid}-popover`}
          role="dialog"
          aria-label="All Labels"
          data-testid="ticket-labels-popover"
          style={popoverStyle}
          onClick={(e) => e.stopPropagation()}
          className={
            'min-w-[200px] max-w-[340px] rounded-lg p-3 ' +
            'border border-border bg-popover text-popover-foreground ' +
            'shadow-lg'
          }
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-4 pb-2 mb-2 border-b border-border select-none">
            <span className="text-[0.8125rem] font-semibold leading-none text-popover-foreground">
              All Labels
            </span>
            <Badge variant="success-light" size="sm" noBorder={false}>
              {total} {total === 1 ? 'label' : 'labels'}
            </Badge>
          </div>

          {/* All chips */}
          <div className="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto p-0.5">
            {labels.map((lbl, idx) => (
              <span
                key={`popover-${uid}-${lbl}-${idx}`}
                data-testid="popover-label-chip"
                className={`${CHIP_BASE_CLS} max-w-[280px]`}
                style={{ textOverflow: 'ellipsis' }}
              >
                {lbl}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ── Hidden mirror container for measuring chip widths ─── */}
      <div
        ref={measureRef}
        data-testid="ticket-labels-measure"
        style={{
          position: 'absolute',
          visibility: 'hidden',
          top: -9999,
          left: -9999,
          display: 'flex',
          gap: `${GAP}px`,
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
          zIndex: -1,
        }}
        aria-hidden="true"
      >
        {labels.map((lbl, idx) => (
          <span
            key={`measure-${uid}-${lbl}-${idx}`}
            className={CHIP_BASE_CLS}
          >
            {lbl}
          </span>
        ))}
        {/* Overflow chip placeholder */}
        <span key="measure-overflow" className={CHIP_OVERFLOW_CLS}>
          +{total}
        </span>
      </div>
    </>
  );
};

export default TicketLabelsCell;
