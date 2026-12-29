'use client';

import { Disclosure, DisclosureButton, DisclosurePanel } from '@headlessui/react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';

export type DvDeliveryInformationFields = {
  logoName: string;
  projectName: string;
  configName: string;
  requestDate: string;
  ip: string;
};

const ROWS: { key: keyof DvDeliveryInformationFields; label: string }[] = [
  { key: 'logoName', label: 'Logo Name' },
  { key: 'projectName', label: 'Project Name' },
  { key: 'configName', label: 'Config Name' },
  { key: 'requestDate', label: 'Request Date' },
  { key: 'ip', label: 'IP' },
];

function displayValue(value: string): string {
  const trimmed = value.trim();
  return trimmed || '—';
}

export function DvDeliveryInformation(fields: DvDeliveryInformationFields) {
  return (
    <Disclosure defaultOpen>
      {({ open }) => (
        <div className="bg-card border border-border rounded-2xl shadow-md hover:shadow-xl transition-all duration-300 ring-1 ring-black/5 dark:ring-white/10">
          <DisclosureButton className="flex w-full min-w-0 items-center justify-between gap-3 px-4 py-3 text-left">
            <h3 className="min-w-0 flex-1 truncate text-lg font-semibold text-foreground">
              Delivery Information
            </h3>
            <ChevronDownIcon
              className={`h-5 w-5 shrink-0 text-muted-foreground transform transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </DisclosureButton>

          <DisclosurePanel className="px-4 pb-4">
            {ROWS.map((row) => (
              <div
                key={row.key}
                className="flex justify-between gap-4 border-b border-border py-2 text-sm last:border-b-0"
              >
                <span className="shrink-0 font-medium text-foreground">{row.label}</span>
                <span className="min-w-0 text-right text-muted-foreground break-words">
                  {displayValue(fields[row.key])}
                </span>
              </div>
            ))}
          </DisclosurePanel>
        </div>
      )}
    </Disclosure>
  );
}

/** DV request dates use M-D-YYYY, matching delivery YAML samples. */
export function formatDvRequestDate(date: Date): string {
  return `${date.getMonth() + 1}-${date.getDate()}-${date.getFullYear()}`;
}
