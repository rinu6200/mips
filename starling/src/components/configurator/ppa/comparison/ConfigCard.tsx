'use client';

import { Badge } from '@/components/ui/Badge/Badge';
import { Checkbox } from '@/components/ui/Checkbox/Checkbox';
import { ConfigQuantityStepper } from '@/components/configurator/ppa/comparison/ConfigQuantityStepper';
import { formatConfiguratorShortDate } from '@/utils/configurator/format';
import { getIpSocBadgeFromIpId } from '@/utils/configurator/ipSocLookup';
import type { MyConfigRow } from '@/types/configurator/configStudio/myConfigsTypes';

type ConfigCardProps = {
  config: MyConfigRow;
  quantity: number;
  onQuantityChange: (quantity: number) => void;
  isBase?: boolean;
};

export function ConfigCard({ config, quantity, onQuantityChange, isBase = false }: ConfigCardProps) {
  const selected = quantity > 0 || isBase;
  const savedLine =
    config.lastSaved && !Number.isNaN(new Date(config.lastSaved).getTime())
      ? `Last saved ${formatConfiguratorShortDate(config.lastSaved)}`
      : 'Not saved yet';
  const nameId = `compare-config-name-${config.id}`;
  const ipId = config.ipId?.trim() ?? '';
  const ipBadge = ipId
    ? getIpSocBadgeFromIpId(ipId)
    : { label: config.ipDisplayName || '—', variant: 'neutral' as const };

  return (
    <div
      className={[
        'flex h-full w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
        selected
          ? isBase
            ? 'border-brand-primary bg-neutral-20'
            : 'border-neutral-300 bg-neutral-20'
          : 'border-border bg-card hover:border-neutral-200',
      ].join(' ')}
    >
      <div className="mt-0.5 shrink-0">
        {selected ? (
          <ConfigQuantityStepper
            value={Math.max(isBase ? 1 : 0, quantity)}
            onChange={onQuantityChange}
            labelledBy={nameId}
            min={isBase ? 1 : 0}
            className="bg-neutral-10"
          />
        ) : (
          <Checkbox
            id={`compare-select-${config.id}`}
            checked={false}
            onChange={(checked) => {
              if (checked) onQuantityChange(1);
            }}
            aria-labelledby={nameId}
            containerClassName="!gap-0"
            className="!bg-neutral-10"
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p id={nameId} className="min-w-0 truncate text-sm font-semibold text-foreground">
            {config.configName}
          </p>
          <Badge variant={ipBadge.variant} size="sm" className="max-w-[9.5rem] shrink-0 truncate">
            {ipBadge.label}
          </Badge>
        </div>
        <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
          <span className="text-foreground">{config.author}</span>
          <span className="mx-1.5 text-border" aria-hidden>
            ·
          </span>
          <span>{savedLine}</span>
        </p>
      </div>
    </div>
  );
}
