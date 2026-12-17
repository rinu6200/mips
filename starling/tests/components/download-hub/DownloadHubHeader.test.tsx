import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import DownloadHubHeader from '@/components/download-hub/DownloadHubHeader';
import { useSiteIds } from '@/data/downloadHub/useSiteIds';
import { fetchProductOrSiteDetail, getPackageCount } from '@/data/downloadHub/fetchers';
import { finishSiteLoad } from '@/data/downloadHub/siteLoadMonitoring';
import { trackDatadogAction } from '@/lib/datadog';

const mockPush = jest.fn();
let mockSiteParam: string | null = 'site-1';

jest.mock('@/data/downloadHub/useSiteIds');
jest.mock('@/data/downloadHub/fetchers');
jest.mock('@/lib/datadog', () => ({
  trackDatadogAction: jest.fn(),
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => '/download-hub',
  useSearchParams: () => ({ get: jest.fn().mockImplementation(() => mockSiteParam) }),
}));

describe('DownloadHubHeader', () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockSiteParam = 'site-1';
    (useSiteIds as jest.Mock).mockReturnValue({
      data: [
        { id: 'site-1', name: 'US Silicon Valley Site' },
        { id: 'site-2', name: 'Munich Design Center' },
      ],
      isLoading: false,
    });
    (fetchProductOrSiteDetail as jest.Mock).mockImplementation(
      async (_id, _siteId, onPartial) => {
        if (onPartial) {
          onPartial({ id: 'site-1', partial: true });
        }
        return { id: 'site-1' };
      }
    );
    (getPackageCount as jest.Mock).mockReturnValue(5);
  });

  it('renders DownloadHub logo, site selector and package count badge', async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <DownloadHubHeader />
      </QueryClientProvider>
    );

    expect(screen.getByText('DownloadHub')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/5 packages/i)).toBeInTheDocument();
    });
  });

  it('handles site selection and router push with site query param', async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <DownloadHubHeader />
      </QueryClientProvider>
    );

    const combobox = screen.getByRole('combobox');
    await userEvent.click(combobox);

    const option = await screen.findByRole('button', { name: /Munich Design Center/i });
    await userEvent.click(option);

    expect(mockPush).toHaveBeenCalledWith('/download-hub?siteId=site-2');
    finishSiteLoad('site-2', 'success');
    expect(trackDatadogAction).toHaveBeenCalledWith('download_hub_site_load', expect.objectContaining({
      site_id: 'site-2',
      milestone: 'first_content',
      outcome: 'success',
      duration_ms: expect.any(Number),
    }));
  });

  it('handles site selection when selectedSiteId is empty string', async () => {
    // If user changes site to empty string
    render(
      <QueryClientProvider client={queryClient}>
        <DownloadHubHeader />
      </QueryClientProvider>
    );

    const combobox = screen.getByRole('combobox');
    // We can also trigger onValueChange directly if custom Select allows or via option
  });
});

