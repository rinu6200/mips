'use client';

import { Button } from '@/components/ui/Button/Button';
import { ConfiguratorFormDialog } from './ConfiguratorFormDialog';
import { formatConfiguratorDateTime } from '@/utils/configurator/format';

type ConfigurationDetailsDialogProps = {
  open: boolean;
  onClose: () => void;
  configurationName: string;
  projectName?: string | null;
  logoId?: string | null;
  /** Product IP label from API (`ipDisplayName`), e.g. `I8500`. */
  ipDisplayName?: string | null;
  ownerDisplayName?: string | null;
  ownerEmail?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-1 gap-1 border-b border-border py-3 last:border-b-0 sm:grid-cols-[minmax(0,11rem)_1fr] sm:gap-4">
      <dt className="text-sm font-semibold text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium text-foreground break-words">{value}</dd>
    </div>
  );
}

export function ConfigurationDetailsDialog({
  open,
  onClose,
  configurationName,
  projectName,
  logoId,
  ipDisplayName,
  ownerDisplayName,
  ownerEmail,
  createdAt,
  updatedAt,
}: ConfigurationDetailsDialogProps) {
  if (!open) return null;

  const name = configurationName.trim() || 'Untitled Config';
  const project = projectName?.trim() || '—';
  const logo = logoId?.trim() || '—';
  const ip = ipDisplayName?.trim() || '—';
  const ownerName = ownerDisplayName?.trim() || '—';
  const email = ownerEmail?.trim() || '—';

  return (
    <ConfiguratorFormDialog
      open={open}
      onClose={onClose}
      title="Configuration details"
      asForm={false}
      footer={
        <Button type="button" variant="primary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="rounded-lg border border-border bg-muted/80 px-4">
        <DetailRow label="Name" value={name} />
        <DetailRow label="Customer" value={logo} />
        <DetailRow label="Project" value={project} />
        <DetailRow label="IP type" value={ip} />
        <DetailRow label="Owner" value={ownerName} />
        <DetailRow label="Owner email" value={email} />
        <DetailRow label="Created" value={formatConfiguratorDateTime(createdAt)} />
        <DetailRow label="Last modified" value={formatConfiguratorDateTime(updatedAt)} />
      </div>
    </ConfiguratorFormDialog>
  );
}
