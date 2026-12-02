'use client';

import type { ComponentProps } from 'react';
import React, { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import { Download, Search, X } from 'lucide-react';
import { DataTable } from '@/components/ui/DataTable/DataTable';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { MultiSelect, type MultiSelectOption } from '@/components/ui/MultiSelect/MultiSelect';
import { useToast } from '@/components/ui';
import type { IpDeliverableRow, IpDeliverableStatus } from '@/types/configurator/configStudio/ipDeliverablesTypes';
import { IP_DELIVERABLES_SAMPLE_DATA } from '@/data/configurator/ipDeliverablesSampleData';
import { configuratorFormPath, configuratorProjectPath } from '@/utils/configurator/urls';
import { formatConfiguratorShortDate } from '@/utils/configurator/format';
import { ConfiguratorConfigActions } from '@/components/configurator/ConfiguratorConfigActions';
import { IP_DELIVERABLES_DATA_TABLE_SHELL_CLASS_NAME } from '@/components/configurator/configuratorDataTableShell';

const linkCellClass =
  'font-medium text-brand-primary hover:underline truncate block min-w-0 text-left';

const DELIVERABLE_STATUSES: IpDeliverableStatus[] = ['Ready', 'Pending', 'Failed', 'Archived'];

const IP_DELIVERABLE_STATUS_VARIANT: Record<
  IpDeliverableStatus,
  NonNullable<ComponentProps<typeof Badge>['variant']>
> = {
  Ready: 'success',
  Pending: 'warning',
  Failed: 'danger',
  Archived: 'neutral',
};

interface IPDeliverablesSectionProps {
  deliverables?: IpDeliverableRow[];
  /** When true, project filter is hidden (e.g. project hub page) */
  hideProjectFilter?: boolean;
  /** Override empty table copy */
  emptyState?: { heading: string; message: string };
  /** `aria-labelledby` id for the heading */
  sectionHeadingId?: string;
}

export function IPDeliverablesSection({
  deliverables = IP_DELIVERABLES_SAMPLE_DATA,
  hideProjectFilter = false,
  emptyState: emptyStateProp,
  sectionHeadingId = 'configurator-ip-deliverables-heading',
}: IPDeliverablesSectionProps) {
  const { showToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [selectedIpSocs, setSelectedIpSocs] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [selectedAuthors, setSelectedAuthors] = useState<string[]>([]);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>({
    key: 'submittedAt',
    direction: 'desc',
  });

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const projects = useMemo(() => {
    const s = new Set<string>();
    deliverables.forEach((r) => s.add(r.project));
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [deliverables]);

  const ipSocs = useMemo(() => {
    const s = new Set<string>();
    deliverables.forEach((r) => s.add(r.ipSoc));
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [deliverables]);

  const authors = useMemo(() => {
    const s = new Set<string>();
    deliverables.forEach((r) => s.add(r.author));
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [deliverables]);

  const projectOptions = useMemo(() => projects.map((p) => ({ value: p, label: p })), [projects]);
  const ipSocOptions = useMemo(() => ipSocs.map((p) => ({ value: p, label: p })), [ipSocs]);
  const statusOptions = useMemo(() => DELIVERABLE_STATUSES.map((s) => ({ value: s, label: s })), []);
  const authorOptions = useMemo(() => authors.map((a) => ({ value: a, label: a })), [authors]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedProjects, selectedIpSocs, selectedStatuses, selectedAuthors]);

  const filtered = useMemo(() => {
    let rows = [...deliverables];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      rows = rows.filter(
        (r) =>
          r.project.toLowerCase().includes(q) ||
          r.ipSoc.toLowerCase().includes(q) ||
          r.configName.toLowerCase().includes(q) ||
          r.deliverableName.toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q) ||
          r.author.toLowerCase().includes(q) ||
          formatConfiguratorShortDate(r.submittedAt).toLowerCase().includes(q)
      );
    }

    if (!hideProjectFilter && selectedProjects.length > 0) {
      rows = rows.filter((r) => selectedProjects.includes(r.project));
    }
    if (selectedIpSocs.length > 0) {
      rows = rows.filter((r) => selectedIpSocs.includes(r.ipSoc));
    }
    if (selectedStatuses.length > 0) {
      rows = rows.filter((r) => selectedStatuses.includes(r.status));
    }
    if (selectedAuthors.length > 0) {
      rows = rows.filter((r) => selectedAuthors.includes(r.author));
    }

    if (sortConfig) {
      const { key, direction } = sortConfig;
      const mult = direction === 'asc' ? 1 : -1;
      rows.sort((a, b) => {
        if (key === 'submittedAt') {
          const ta = new Date(a.submittedAt).getTime();
          const tb = new Date(b.submittedAt).getTime();
          return ta < tb ? -mult : ta > tb ? mult : 0;
        }
        const va = String(a[key as keyof IpDeliverableRow] ?? '');
        const vb = String(b[key as keyof IpDeliverableRow] ?? '');
        return va.localeCompare(vb) * mult;
      });
    }

    return rows;
  }, [
    deliverables,
    searchQuery,
    selectedProjects,
    selectedIpSocs,
    selectedStatuses,
    selectedAuthors,
    sortConfig,
    hideProjectFilter,
  ]);

  const paginated = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filtered.slice(start, start + itemsPerPage);
  }, [filtered, currentPage, itemsPerPage]);

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => filtered.some((r) => r.id === id)));
  }, [filtered]);

  const handleSort = (key: string) => {
    setSortConfig((prev) =>
      prev?.key === key
        ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' }
    );
  };

  const hasFilters =
    Boolean(searchQuery.trim()) ||
    (!hideProjectFilter && selectedProjects.length > 0) ||
    selectedIpSocs.length > 0 ||
    selectedStatuses.length > 0 ||
    selectedAuthors.length > 0;

  const clearFilters = () => {
    setSearchQuery('');
    if (!hideProjectFilter) {
      setSelectedProjects([]);
    }
    setSelectedIpSocs([]);
    setSelectedStatuses([]);
    setSelectedAuthors([]);
  };

  const filterGridClass = hideProjectFilter
    ? 'grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 xl:flex-1'
    : 'grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 xl:flex-1';

  const filterMultiSelects = useMemo(() => {
    const rows: {
      key: string;
      placeholder: string;
      options: MultiSelectOption[];
      value: string[];
      onChange: (v: string[]) => void;
    }[] = [];
    if (!hideProjectFilter) {
      rows.push({
        key: 'project',
        placeholder: 'All projects',
        options: projectOptions,
        value: selectedProjects,
        onChange: setSelectedProjects,
      });
    }
    rows.push(
      {
        key: 'ipSoc',
        placeholder: 'All IP/SoC',
        options: ipSocOptions,
        value: selectedIpSocs,
        onChange: setSelectedIpSocs,
      },
      {
        key: 'status',
        placeholder: 'All statuses',
        options: statusOptions,
        value: selectedStatuses,
        onChange: setSelectedStatuses,
      },
      {
        key: 'author',
        placeholder: 'All authors',
        options: authorOptions,
        value: selectedAuthors,
        onChange: setSelectedAuthors,
      }
    );
    return rows;
  }, [
    hideProjectFilter,
    projectOptions,
    selectedProjects,
    ipSocOptions,
    selectedIpSocs,
    statusOptions,
    selectedStatuses,
    authorOptions,
    selectedAuthors,
  ]);

  const downloadLabel = (count: number) =>
    count === 1 ? '1 deliverable' : `${count} deliverables`;

  const handleDownloadSelected = () => {
    if (selectedIds.length === 0) return;
    showToast(`Download started (${downloadLabel(selectedIds.length)})`, 'success');
  };

  const handleDownloadAll = () => {
    if (filtered.length === 0) {
      showToast('Nothing to download', 'info');
      return;
    }
    showToast(`Download all started (${downloadLabel(filtered.length)})`, 'success');
  };

  const handleDownloadOne = (row: IpDeliverableRow) => {
    showToast(`Download started: ${row.deliverableName}`, 'success');
  };

  const columns = [
    {
      label: 'Project',
      key: 'project',
      sortable: true,
      render: (r: IpDeliverableRow) => (
        <Link
          href={configuratorProjectPath(r.projectId)}
          onClick={(e) => e.stopPropagation()}
          className={linkCellClass}
        >
          {r.project}
        </Link>
      ),
    },
    {
      label: 'IP/SoC',
      key: 'ipSoc',
      sortable: true,
      render: (r: IpDeliverableRow) => (
        <Link
          href={configuratorFormPath(r.ipSoc)}
          onClick={(e) => e.stopPropagation()}
          className={linkCellClass}
        >
          {r.ipSoc}
        </Link>
      ),
    },
    {
      label: 'Config name',
      key: 'configName',
      sortable: true,
      render: (r: IpDeliverableRow) => (
        <Link
          href={configuratorFormPath(r.ipSoc)}
          onClick={(e) => e.stopPropagation()}
          className={linkCellClass}
        >
          {r.configName}
        </Link>
      ),
    },
    { label: 'Author', key: 'author', sortable: true },
    {
      label: 'Date submitted',
      key: 'submittedAt',
      sortable: true,
      render: (r: IpDeliverableRow) => formatConfiguratorShortDate(r.submittedAt),
    },
    {
      label: 'Status',
      key: 'status',
      sortable: true,
      render: (r: IpDeliverableRow) => (
        <Badge variant={IP_DELIVERABLE_STATUS_VARIANT[r.status]} size="sm">
          {r.status}
        </Badge>
      ),
    },
    { label: 'Deliverable', key: 'deliverableName', sortable: true },
  ];

  return (
    <section
      className="mb-10 rounded-2xl border border-border bg-card p-6 shadow-sm"
      aria-labelledby={sectionHeadingId}
    >
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h2 id={sectionHeadingId} className="text-lg font-bold leading-7 text-foreground">
          IP Deliverables
        </h2>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={Download}
            disabled={selectedIds.length === 0}
            onClick={handleDownloadSelected}
            className="shrink-0 border-[1.5px] border-brand-primary font-semibold text-brand-primary hover:bg-brand-primary/5 disabled:!border-border disabled:!bg-muted disabled:!text-muted-foreground disabled:hover:!bg-muted disabled:!opacity-100"
          >
            Download selected
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={Download}
            onClick={handleDownloadAll}
            className="shrink-0 border-[1.5px] border-brand-primary font-semibold text-brand-primary hover:bg-brand-primary/5"
          >
            Download all
          </Button>
        </div>
      </div>

      <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="w-full min-w-0 lg:max-w-sm lg:shrink-0">
          <Input
            icon={Search}
            placeholder="Search deliverables"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            containerClassName="w-full"
            className="focus:ring-brand-primary"
          />
        </div>

        <div className="flex w-full min-w-0 flex-col gap-3 xl:flex-row xl:items-end xl:justify-end xl:gap-3 lg:flex-1">
          <div className={filterGridClass}>
            {filterMultiSelects.map(({ key: filterKey, placeholder, options, value, onChange }) => (
              <div key={filterKey} className="min-w-0">
                <MultiSelect
                  placeholder={placeholder}
                  options={options}
                  value={value}
                  onChange={onChange}
                  variant="compact"
                />
              </div>
            ))}
          </div>
          {hasFilters ? (
            <Button
              variant="ghost"
              icon={X}
              onClick={clearFilters}
              className="shrink-0 self-start xl:self-auto"
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      </div>

      <div className={IP_DELIVERABLES_DATA_TABLE_SHELL_CLASS_NAME}>
        <DataTable<IpDeliverableRow>
          shadow={false}
          noBorder
          data={paginated}
          columns={columns}
          onSort={handleSort}
          sortConfig={sortConfig}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          actions={(row) => (
            <ConfiguratorConfigActions
              align="left"
              context={{
                projectId: row.projectId,
                projectDisplayName: row.project,
                configurationId: row.configurationId ?? null,
                configurationName: row.configName,
                ipDisplayName: row.ipSoc,
                authorDisplayName: row.author?.trim() ? row.author : null,
                authorEmail: row.authorEmail ?? null,
                configurationCreatedAt: row.configurationCreatedAt ?? null,
                configurationUpdatedAt: row.configurationUpdatedAt ?? row.submittedAt ?? null,
              }}
              trailingDropdownItems={[
                {
                  label: 'Download',
                  onClick: () => handleDownloadOne(row),
                },
              ]}
              triggerAriaLabel="Row actions"
            />
          )}
          pagination={{
            currentPage,
            totalPages: Math.max(1, Math.ceil(filtered.length / itemsPerPage)),
            totalItems: filtered.length,
            itemsPerPage,
            setPage: setCurrentPage,
            setItemsPerPage: (n) => {
              setItemsPerPage(n);
              setCurrentPage(1);
            },
          }}
          emptyState={
            emptyStateProp ?? {
              heading: 'No deliverables match',
              message: 'Try adjusting search or filters.',
            }
          }
        />
      </div>
    </section>
  );
}
