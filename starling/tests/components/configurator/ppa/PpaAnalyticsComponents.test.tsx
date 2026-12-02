import React from 'react';
import { render, screen } from '@testing-library/react';

import { PpaAnalyticsTab } from '@/components/configurator/ppa/PpaAnalyticsTab';
import { PpaTranslationBadge } from '@/components/configurator/ppa/PpaTranslationBadge';
import { PvtCornerDisplay } from '@/components/configurator/ppa/PvtCornerDisplay';
import { usePpaColumn } from '@/hooks/configurator/usePpaColumn';
import { PPA_QUERY_NOT_FOUND_MESSAGE } from '@/utils/configurator/ppa/api';

jest.mock('@/hooks/configurator/usePpaColumn', () => ({
  usePpaColumn: jest.fn(),
}));

const mockUsePpaColumn = usePpaColumn as jest.Mock;

describe('Current PPA analytics UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUsePpaColumn.mockReturnValue({
      configName: 'Config 1',
      status: 'ready',
    });
  });

  it('renders empty, parsed, and fallback PVT values', () => {
    const { rerender } = render(<PvtCornerDisplay value={null} />);
    expect(screen.getByText('n/a')).toBeInTheDocument();

    rerender(<PvtCornerDisplay value="TT0P75V85C" />);
    expect(screen.getByText('TT')).toBeInTheDocument();
    expect(screen.getByText('0.75 V')).toBeInTheDocument();
    expect(screen.getByText('85 °C')).toBeInTheDocument();

    rerender(<PvtCornerDisplay value="custom_corner_raw" />);
    expect(screen.getByText('custom_corner_raw')).toBeInTheDocument();
  });

  it('shows translation badges only when translation status is known', () => {
    const { rerender } = render(<PpaTranslationBadge techNodeTranslated={null} />);
    expect(screen.queryByText('Exact match')).not.toBeInTheDocument();

    rerender(<PpaTranslationBadge techNodeTranslated={false} />);
    expect(screen.getByText('Exact match')).toBeInTheDocument();

    rerender(<PpaTranslationBadge techNodeTranslated />);
    expect(screen.getByText('Translated')).toBeInTheDocument();
  });

  it('renders nothing when the PPA tab is inactive', () => {
    const { container } = render(
      <PpaAnalyticsTab ipId="ip8527" studioConfigId="cfg-1" isActive={false} />
    );

    expect(container.firstChild).toBeNull();
    expect(mockUsePpaColumn).toHaveBeenCalledWith(
      expect.objectContaining({ ipId: 'ip8527', studioConfigId: 'cfg-1', isActive: false })
    );
  });

  it('shows the current no-PPA state when a query has no result', () => {
    mockUsePpaColumn.mockReturnValue({
      configName: 'Config 1',
      status: 'not_found',
    });

    render(<PpaAnalyticsTab ipId="ip8527" studioConfigId="cfg-1" isActive />);

    expect(screen.getByRole('status')).toHaveTextContent(PPA_QUERY_NOT_FOUND_MESSAGE);
  });

  it('shows the loading state while the current config is being queried', () => {
    mockUsePpaColumn.mockReturnValue({
      configName: 'Config 1',
      status: 'loading',
    });

    render(<PpaAnalyticsTab ipId="ip8527" studioConfigId="cfg-1" isActive />);

    expect(
      screen.getAllByRole('status', { name: 'Loading PPA analytics' }).length
    ).toBeGreaterThan(0);
  });
});
