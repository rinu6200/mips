'use client';

import { Fragment } from 'react';
import { Tooltip } from '@/components/ui/Tooltip/Tooltip';
import { parsePvtCorner } from '@/utils/configurator/ppa/formatPvtCorner';

const SEGMENTS = [
  { key: 'process', label: 'Process' },
  { key: 'voltage', label: 'Voltage' },
  { key: 'temperature', label: 'Temperature' },
] as const;

export function PvtCornerDisplay({ value }: { value: string | null | undefined }) {
  if (!value?.trim()) {
    return <span className="font-mono text-[11px] leading-none text-neutral-500">n/a</span>;
  }

  const parts = parsePvtCorner(value);
  if (!parts) {
    return <span className="font-mono text-[11px] leading-none text-neutral-800">{value.trim()}</span>;
  }

  return (
    <span className="font-mono text-[11px] leading-none text-neutral-800">
      {SEGMENTS.map((segment, index) => (
        <Fragment key={segment.key}>
          {index > 0 ? (
            <span className="mx-1 text-neutral-300" aria-hidden>
              ·
            </span>
          ) : null}
          <Tooltip content={segment.label} position="top" wrapperClassName="inline-flex">
            <span className="cursor-default" aria-label={`${segment.label}: ${parts[segment.key]}`}>
              {parts[segment.key]}
            </span>
          </Tooltip>
        </Fragment>
      ))}
    </span>
  );
}
