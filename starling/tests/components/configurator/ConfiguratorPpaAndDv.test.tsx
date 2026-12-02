import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';

import { DvConfigReviewPanel } from '@/components/configurator/dv/DvConfigReviewPanel';
import { DvSubmissionTab } from '@/components/configurator/dv/DvSubmissionTab';
import { ConfiguratorHeaderProvider } from '@/components/configurator/header/ConfiguratorHeaderContext';
import { PpaTranslationBadge } from '@/components/configurator/ppa/PpaTranslationBadge';
import { PvtCornerDisplay } from '@/components/configurator/ppa/PvtCornerDisplay';

jest.mock('next/navigation', () => ({
  usePathname: () => '/configurator',
  useSearchParams: () => new URLSearchParams(),
}));

describe('Current configurator PPA and DV components', () => {
  it('renders exact-match and translated PPA badges', () => {
    const { rerender } = render(<PpaTranslationBadge techNodeTranslated={false} />);
    expect(screen.getByText('Exact match')).toBeInTheDocument();

    rerender(<PpaTranslationBadge techNodeTranslated />);
    expect(screen.getByText('Translated')).toBeInTheDocument();
  });

  it('shows readable PVT corner values and a fallback for unknown encodings', () => {
    const { rerender } = render(<PvtCornerDisplay value="TT0P75V85C" />);
    expect(screen.getByText('0.75 V')).toBeInTheDocument();
    expect(screen.getByText('85 °C')).toBeInTheDocument();

    rerender(<PvtCornerDisplay value="custom-corner" />);
    expect(screen.getByText('custom-corner')).toBeInTheDocument();
  });

  it('renders the review form for registered IPs', () => {
    const onSubmit = jest.fn();
    render(
      <DvConfigReviewPanel
        formId="I8500"
        configValues={{}}
        onSubmit={onSubmit}
      />
    );
    expect(screen.getByText('Cluster Options')).toBeInTheDocument();
  });

  it('renders the DV submission header and shows when no form payload is registered', async () => {
    render(
      <ConfiguratorHeaderProvider>
        <DvSubmissionTab
          ipId="ip2401"
          formId="M8500"
          studioConfiguration={{
            configurationId: 'cfg-1',
            name: 'Core v1',
            projectId: 'project-1',
            ipId: 'ip2401',
            configData: { num_harts: 2 },
          } as any}
          isActive
        />
      </ConfiguratorHeaderProvider>
    );

    expect(screen.getAllByRole('heading', { name: 'DV Submission' })).toHaveLength(2);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'No configuration data is available'
      );
    });
  });
});
