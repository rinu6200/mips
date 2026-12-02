"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from "@headlessui/react";
import { XMarkIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui/Button/Button";

export default function SuccessDialog({
  open,
  formName,
  onClose,
}: {
  open: boolean;
  formName?: string;
  onClose: () => void;
}) {
  const displayName = formName ?? "configuration";

  return (
    <Dialog open={open} onClose={onClose} className="relative z-50">
      <DialogBackdrop className="fixed inset-0 bg-black/40 transition-opacity" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <DialogPanel className="relative w-full max-w-lg rounded-lg bg-card shadow-xl p-6">
          <button
            onClick={onClose}
            className="absolute right-4 top-4 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-200"
            type="button"
          >
            <XMarkIcon className="h-5 w-5" aria-hidden />
          </button>

          <DialogTitle className="text-xl font-semibold text-foreground mb-3">
            Configuration Submitted!
          </DialogTitle>

          <div className="space-y-3 text-muted-foreground">
            <p>Your design configuration has been submitted for delivery.</p>

            <p>
              Your {displayName} package will be available for download shortly.
              We&apos;ll notify you by email as soon as it&apos;s ready.
            </p>
          </div>

          <div className="mt-6 flex justify-end">
            <Button type="button" variant="primary" onClick={onClose}>
              Close
            </Button>
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}
