'use client';

import type { ComponentProps } from 'react';
import React, { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { DataTable } from '@/components/ui/DataTable/DataTable';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { MultiSelect, type MultiSelectOption } from '@/components/ui/MultiSelect/MultiSelect';
import { useToast } from '@/components/ui';
import type { MyConfigRow, MyConfigStatus } from '@/types/configurator/configStudio/myConfigsTypes';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';
import {
  configuratorProjectConfigUrl,
  configuratorProjectPath,
} from '@/utils/configurator/urls';
import { formatConfiguratorShortDate } from '@/utils/configurator/format';
import {
  getIpSocBadgeFromIpId,
  getIpSocDisplayNameFromIpId,
} from '@/utils/configurator/ipSocLookup';
import { ConfiguratorConfigActions } from '@/components/configurator/ConfiguratorConfigActions';
import { isConfiguratorConfigIdSegment } from '@/utils/configurator/configId';
import {
  MY_CONFIGS_DATA_TABLE_SHELL_CLASS_NAME,
  MY_CONFIGS_WITHOUT_PROJECT_DATA_TABLE_SHELL_CLASS_NAME,
} from '@/components/configurator/configuratorDataTableShell';
import { ConfiguratorConfigsSkeleton } from '@/components/configurator/ConfiguratorSkeleton';

const MY_CONFIG_STATUSES: MyConfigStatus[] = ['Draft', 'Requested', 'N/A', 'Complete'];

const MY_CONFIG_STATUS_VARIANT: Record<
  MyConfigStatus,
  NonNullable<ComponentProps<typeof Badge>['variant']>
> = {
  Draft: 'neutral',
  Requested: 'violet',
  'N/A': 'neutral',
  Complete: 'success',
};

/** Long labels (project, config name): wider cells + up to two lines. */
const tablePrimaryLinkMultilineClass =
  'font-medium text-brand-primary hover:underline line-clamp-2 break-words block min-w-0 text-left';

function savedConfigHref(row: MyConfigRow): string {
  return configuratorProjectConfigUrl(row.projectId, row.id);
}

interface MyConfigsSectionProps {
  /** API-backed rows when parent fetches GET /api/configurator/configurations. */
  configs?: MyConfigRow[];
  /** When true, render skeleton UI instead of table rows */
  loading?: boolean;
  /** Optional error message (rendered above table) */
  error?: string | null;
  /** Section heading (default: My Configs) */
  sectionTitle?: string;
  /** `aria-labelledby` id for the heading */
  sectionHeadingId?: string;
  /** When true, hide the project and logo filters and columns (e.g. project hub page). */
  hideProjectFilter?: boolean;
  /** Override empty table copy */
  emptyState?: { heading: string; message: string };
  /** After a configuration is deleted from the row menu. */
  onConfigurationDeleted?: (configurationId: string) => void;
  /** After a successful rename from the row menu (updates list when configs are API-backed). */
  onConfigurationRenamed?: (configurationId: string, name: string) => void;
  /** After a successful move: `oldConfigurationId` was removed; `updated` is the new configuration. */
  onConfigurationMoved?: (oldConfigurationId: string, updated: ConfigurationRead) => void;
}

export function MyConfigsSection({
  configs = [],
  loading = false,
  error = null,
  sectionTitle = 'My Configs',
  sectionHeadingId = 'configurator-my-configs-heading',
  hideProjectFilter = false,
  emptyState: emptyStateProp,
  onConfigurationDeleted,
  onConfigurationRenamed,
  onConfigurationMoved,
}: MyConfigsSectionProps) {
  const router = useRouter();
  const { showToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [selectedLogos, setSelectedLogos] = useState<string[]>([]);
  const [selectedIpIds, setSelectedIpIds] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [selectedAuthors, setSelectedAuthors] = useState<string[]>([]);

  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>({
    key: 'lastSaved',
    direction: 'desc',
  });

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const projects = useMemo(() => {
    const s = new Set<string>();
    configs.forEach((c) => s.add(c.project));
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [configs]);

  const projectOptions = useMemo(
    () => projects.map((p) => ({ value: p, label: p })),
    [projects]
  );

  const logos = useMemo(() => {
    const s = new Set<string>();
    configs.forEach((c) => {
      const logoId = c.logoId?.trim();
      if (logoId) s.add(logoId);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [configs]);

  const logoOptions = useMemo(
    () => logos.map((logo) => ({ value: logo, label: logo })),
    [logos]
  );

  const ipIds = useMemo(() => {
    const ids = new Set<string>();
    configs.forEach((c) => {
      const ipId = c.ipId?.trim();
      if (ipId) ids.add(ipId);
    });
    return Array.from(ids).sort((a, b) => a.localeCompare(b));
  }, [configs]);

  const ipFilterOptions = useMemo(
    () =>
      ipIds
        .map((ipId) => {
          const row = configs.find((c) => c.ipId?.trim() === ipId);
          return {
            value: ipId,
            label: getIpSocDisplayNameFromIpId(ipId),
          };
        })
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })),
    [ipIds, configs]
  );

  const statusOptions = useMemo(
    () => MY_CONFIG_STATUSES.map((s) => ({ value: s, label: s })),
    []
  );

  const authors = useMemo(() => {
    const s = new Set<string>();
    configs.forEach((c) => s.add(c.author));
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [configs]);

  const authorOptions = useMemo(() => authors.map((a) => ({ value: a, label: a })), [authors]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedProjects, selectedLogos, selectedIpIds, selectedStatuses, selectedAuthors]);

  const filtered = useMemo(() => {
    let rows = [...configs];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      rows = rows.filter(
        (r) =>
          r.project.toLowerCase().includes(q) ||
          (r.logoId?.toLowerCase().includes(q) ?? false) ||
          r.ipDisplayName.toLowerCase().includes(q) ||
          (r.ipId?.toLowerCase().includes(q) ?? false) ||
          r.configName.toLowerCase().includes(q) ||
          r.author.toLowerCase().includes(q) ||
          formatConfiguratorShortDate(r.lastSaved).toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q)
      );
    }

    if (!hideProjectFilter && selectedProjects.length > 0) {
      rows = rows.filter((r) => selectedProjects.includes(r.project));
    }
    if (!hideProjectFilter && selectedLogos.length > 0) {
      rows = rows.filter((r) => selectedLogos.includes(r.logoId ?? ''));
    }
    if (selectedIpIds.length > 0) {
      rows = rows.filter((r) => {
        const ipId = r.ipId?.trim();
        return ipId ? selectedIpIds.includes(ipId) : false;
      });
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
        if (key === 'lastSaved') {
          const ta = new Date(a.lastSaved).getTime();
          const tb = new Date(b.lastSaved).getTime();
          return ta < tb ? -mult : ta > tb ? mult : 0;
        }
        const va = String(a[key as keyof MyConfigRow] ?? '');
        const vb = String(b[key as keyof MyConfigRow] ?? '');
        return va.localeCompare(vb) * mult;
      });
    }

    return rows;
  }, [
    configs,
    searchQuery,
    selectedProjects,
    selectedLogos,
    selectedIpIds,
    selectedStatuses,
    selectedAuthors,
    sortConfig,
    hideProjectFilter,
  ]);

  const paginated = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filtered.slice(start, start + itemsPerPage);
  }, [filtered, currentPage, itemsPerPage]);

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
    (!hideProjectFilter && selectedLogos.length > 0) ||
    selectedIpIds.length > 0 ||
    selectedStatuses.length > 0 ||
    selectedAuthors.length > 0;

  const clearFilters = () => {
    setSearchQuery('');
    if (!hideProjectFilter) {
      setSelectedProjects([]);
      setSelectedLogos([]);
    }
    setSelectedIpIds([]);
    setSelectedStatuses([]);
    setSelectedAuthors([]);
  };

  const filterGridClass = hideProjectFilter
    ? 'grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 xl:flex-1'
    : 'grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5 xl:flex-1';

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
        key: 'logo',
        placeholder: 'All customers',
        options: logoOptions,
        value: selectedLogos,
        onChange: setSelectedLogos,
      });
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
        key: 'ipId',
        placeholder: 'All IP/SoC',
        options: ipFilterOptions,
        value: selectedIpIds,
        onChange: setSelectedIpIds,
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
    logoOptions,
    selectedLogos,
    ipFilterOptions,
    selectedIpIds,
    statusOptions,
    selectedStatuses,
    authorOptions,
    selectedAuthors,
  ]);

  if (loading) {
    return (
      <section
        className="mb-10 rounded-2xl border border-border bg-card p-6 shadow-sm"
        aria-labelledby={sectionHeadingId}
      >
        <h2 id={sectionHeadingId} className="mb-6 text-lg font-bold leading-7 text-foreground">
          {sectionTitle}
        </h2>
        <ConfiguratorConfigsSkeleton hideProjectFilter={hideProjectFilter} />
      </section>
    );
  }

  const columns = [
    ...(hideProjectFilter
      ? []
      : [
          {
            label: 'Customer',
            key: 'logoId',
            sortable: true,
            render: (r: MyConfigRow) => r.logoId?.trim() || '—',
          },
          {
            label: 'Project',
            key: 'project',
            sortable: true,
            render: (r: MyConfigRow) => (
              <Link
                href={configuratorProjectPath(r.projectId)}
                className={tablePrimaryLinkMultilineClass}
              >
                {r.project}
              </Link>
            ),
          },
        ]),
    {
      label: 'IP/SoC',
      key: 'ipDisplayName',
      sortable: true,
      render: (r: MyConfigRow) => {
        const ipId = r.ipId?.trim() ?? '';
        const { label, variant } = ipId
          ? getIpSocBadgeFromIpId(ipId)
          : { label: r.ipDisplayName || '—', variant: 'neutral' as const };
        return (
          <span className="inline-flex min-w-0 max-w-full">
            <Badge variant={variant} size="sm" className="max-w-full truncate">
              {label}
            </Badge>
          </span>
        );
      },
    },
    {
      label: 'Config Name',
      key: 'configName',
      sortable: true,
      render: (r: MyConfigRow) => (
        <Link
          href={savedConfigHref(r)}
          className={tablePrimaryLinkMultilineClass}
        >
          {r.configName}
        </Link>
      ),
    },
    { label: 'Author', key: 'author', sortable: true },
    {
      label: 'Last Saved',
      key: 'lastSaved',
      sortable: true,
      render: (r: MyConfigRow) => formatConfiguratorShortDate(r.lastSaved),
    },
    {
      label: 'Status',
      key: 'status',
      sortable: true,
      render: (r: MyConfigRow) => (
        <Badge variant={MY_CONFIG_STATUS_VARIANT[r.status]} size="sm">
          {r.status}
        </Badge>
      ),
    },
  ];

  return (
    <section
      className="mb-10 rounded-2xl border border-border bg-card p-6 shadow-sm"
      aria-labelledby={sectionHeadingId}
    >
      <h2 id={sectionHeadingId} className="mb-6 text-lg font-bold leading-7 text-foreground">
        {sectionTitle}
      </h2>

      {error ? (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      {/* Search sits on its own row above the filters until the row is wide enough for both. */}
      <div className="mb-4 flex flex-col gap-4 2xl:flex-row 2xl:items-end 2xl:justify-between">
        <div className="w-full min-w-0 2xl:max-w-sm 2xl:shrink-0">
          <Input
            icon={Search}
            placeholder="Search configs"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            containerClassName="w-full"
            className="focus:ring-brand-primary"
          />
        </div>

        <div className="flex w-full min-w-0 flex-col gap-3 xl:flex-row xl:items-end xl:justify-end xl:gap-3 2xl:flex-1">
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

      {/* Table shell: Figma-style single hairline border + rounded table block; DataTable props + wrapper only. */}
      <div
        className={
          hideProjectFilter
            ? MY_CONFIGS_WITHOUT_PROJECT_DATA_TABLE_SHELL_CLASS_NAME
            : MY_CONFIGS_DATA_TABLE_SHELL_CLASS_NAME
        }
      >
      <DataTable<MyConfigRow>
        shadow={false}
        noBorder
        data={paginated}
        columns={columns}
        onSort={handleSort}
        sortConfig={sortConfig}
        actions={(row) => (
          <ConfiguratorConfigActions
            align="left"
            context={{
              projectId: row.projectId,
              projectDisplayName: row.project,
              configurationId: isConfiguratorConfigIdSegment(row.id) ? row.id : null,
              configurationName: row.configName,
              logoId: row.logoId ?? null,
              ipDisplayName: row.ipDisplayName || null,
              configurationStatus: row.backendStatus ?? row.status,
              authorEmail: row.authorEmail ?? null,
              authorDisplayName: row.author?.trim() ? row.author : null,
              configurationCreatedAt: row.createdAt ?? null,
              configurationUpdatedAt: row.updatedAt ?? row.lastSaved ?? null,
            }}
            onConfigurationDeleted={onConfigurationDeleted}
            onConfigurationRenamed={onConfigurationRenamed}
            onConfigurationMoved={onConfigurationMoved}
            trailingDropdownItems={[
              {
                label: 'Open',
                onClick: () => router.push(savedConfigHref(row)),
              },
            ]}
            triggerAriaLabel="Configuration actions"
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
            heading: 'No configs match',
            message: 'Try adjusting search or column filters.',
          }
        }
      />
      </div>
    </section>
  );
}
