'use client';

import type { ReactNode } from 'react';

/** Shared error callout for configurator dialogs (matches existing red banner styling). */
export function ConfiguratorDialogInlineError({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
      {children}
    </div>
  );
}
