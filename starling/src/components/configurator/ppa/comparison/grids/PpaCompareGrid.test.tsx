import { render, screen } from '@testing-library/react';
import { PpaCompareGrid } from '@/components/configurator/ppa/comparison/grids/PpaCompareGrid';
import type { UsePpaColumnResult } from '@/hooks/configurator/usePpaColumn';
import type { PpaCompareColumn } from '@/utils/configurator/ppa/compareColumns';

const column: PpaCompareColumn = {
  columnKey: 'base:0',
  configId: 'base',
  name: 'Baseline',
  isBase: true,
  source: 'studio',
};

const analytics = {
  status: 'ready',
  metricsError: null,
  refetchMetrics: () => {},
  authorizePpa: () => {},
  displayedMetrics: null,
  showNoPpaData: true,
  techNodeTranslated: null,
  configName: 'Baseline',
  moduleOptions: [],
  selectedModuleId: '',
  setSelectedModuleId: () => {},
  hierarchyError: null,
  retryHierarchy: () => {},
  nodesError: null,
  nodeOptions: [],
  techNode: null,
  setTechNodeFromOption: () => {},
  retryNodes: () => {},
} as UsePpaColumnResult;

describe('PpaCompareGrid rows', () => {
  it('puts each label and its value cell in the same row', () => {
    render(
      <PpaCompareGrid
        columns={[column]}
        baseAnalytics={analytics}
        studio={{ ipId: 'ip8527', configurationId: 'base' }}
        isActive={false}
        compareToBaseline={false}
        showDifferences={false}
      />
    );

    const table = screen.getByRole('table', { name: 'PPA analytics comparison' });
    const rows = screen.getAllByRole('row');
    expect(rows.length).toBeGreaterThan(0);

    const configName = screen.getByRole('rowheader', { name: 'Config name' });
    const row = configName.closest('tr');
    expect(row).not.toBeNull();
    expect(row).toContainElement(configName);
    expect(row?.querySelectorAll('td').length).toBeGreaterThan(0);
    expect(table).toContainElement(row);
  });
});
