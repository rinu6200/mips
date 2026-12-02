'use client';

import type { FormEventHandler, ReactNode } from 'react';
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react';
import { X } from 'lucide-react';

type ConfiguratorFormDialogBase = {
  open: boolean;
  onClose: () => void;
  title: string;
  footer: ReactNode;
  children: ReactNode;
  /** When false, Escape, backdrop click, and the close button do not dismiss the dialog. */
  dismissible?: boolean;
  /** Stacking class for the dialog root. Nested dialogs should sit above `z-[100]`. */
  zClassName?: string;
};

export type ConfiguratorFormDialogProps = ConfiguratorFormDialogBase &
  (
    | {
        /** Default: modal body is a `<form>` with `onSubmit`. */
        asForm?: true;
        onSubmit: FormEventHandler<HTMLFormElement>;
      }
    | {
        /** Read-only / confirm-only: no `<form>` wrapper. */
        asForm: false;
        onSubmit?: undefined;
      }
  );

export function ConfiguratorFormDialog(props: ConfiguratorFormDialogProps) {
  const { open, onClose, title, footer, children, dismissible = true, zClassName = 'z-[100]' } = props;
  const asForm = props.asForm !== false;

  const body = (
    <>
      {children}
      <div className="flex justify-end gap-3 border-t border-border pt-5">{footer}</div>
    </>
  );

  return (
    <Dialog open={open} onClose={dismissible ? onClose : () => {}} className={`relative ${zClassName}`}>
      <DialogBackdrop className="fixed inset-0 bg-black/40 transition-opacity" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <DialogPanel className="relative w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl">
          {dismissible ? (
            <button
              type="button"
              onClick={onClose}
              className="absolute right-4 top-4 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-200"
              aria-label="Close"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          ) : null}

          <DialogTitle className={`${dismissible ? 'pr-10' : ''} text-xl font-bold leading-7 text-foreground`}>
            {title}
          </DialogTitle>

          {asForm ? (
            <form onSubmit={props.onSubmit} className="mt-6 space-y-5">
              {body}
            </form>
          ) : (
            <div className="mt-6 space-y-5">{body}</div>
          )}
        </DialogPanel>
      </div>
    </Dialog>
  );
}
