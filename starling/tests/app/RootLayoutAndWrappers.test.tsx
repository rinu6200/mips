import React from 'react';
import { render, screen } from '@testing-library/react';

jest.mock('@/components/DatadogInit', () => ({
  DatadogInit: () => <div data-testid="datadog-init" />,
}));

jest.mock('@/components/Providers', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="providers">{children}</div>,
}));

jest.mock('@/lib/auth-server', () => ({
  getServerSession: jest.fn().mockResolvedValue({
    authenticated: true,
    email: 'user@mips.com',
    groups: ['mips-users'],
    displayName: 'Mips User',
  }),
}));

jest.mock('@/components/CustomerPortal', () => ({
  __esModule: true,
  default: ({ session }: any) => <div data-testid="customer-portal">{session?.email}</div>,
}));

jest.mock('@/components/formConfigurator/FormRenderer', () => ({
  __esModule: true,
  default: ({ formId }: { formId: string }) => <div data-testid="form-renderer">{formId}</div>,
}));

import RootLayout, { metadata } from '@/app/layout';
import DebugPage from '@/app/debug/page';
import CustomerPortalPage from '@/app/customerportal/page';
import CustomerPortalClient from '@/app/customerportal/CustomerPortalClient';
import ConfigFormClient from '@/app/configurator/[configFormName]/ConfigFormClient';

describe('RootLayout and App Client Wrappers', () => {
  it('exports valid metadata for RootLayout', () => {
    expect(metadata.title).toBe('Atlas Portal');
    expect(metadata.description).toBe('Customer Portal for MIPS');
  });

  it('renders RootLayout with child content, DatadogInit, and Providers', () => {
    const { container } = render(
      <RootLayout>
        <div data-testid="child-content">App Page Content</div>
      </RootLayout>
    );

    expect(screen.getByTestId('child-content')).toBeInTheDocument();
    expect(screen.getByTestId('datadog-init')).toBeInTheDocument();
    expect(screen.getByTestId('providers')).toBeInTheDocument();
    expect(screen.getByText('You need to enable JavaScript to run this app.')).toBeInTheDocument();
  });

  it('renders DebugPage', () => {
    render(<DebugPage />);
    expect(screen.getByText('DEBUG OK')).toBeInTheDocument();
  });

  it('renders CustomerPortalPage server component', async () => {
    const PageJsx = await CustomerPortalPage();
    render(PageJsx);

    expect(screen.getByTestId('customer-portal')).toBeInTheDocument();
    expect(screen.getByText('user@mips.com')).toBeInTheDocument();
  });

  it('renders CustomerPortalClient directly', () => {
    render(
      <CustomerPortalClient
        session={{
          authenticated: true,
          email: 'client@mips.com',
          groups: [],
        }}
      />
    );

    expect(screen.getByText('client@mips.com')).toBeInTheDocument();
  });

  it('renders ConfigFormClient with FormRenderer', () => {
    render(
      <ConfigFormClient
        formId="I8500"
        session={{
          authenticated: true,
          email: 'config@mips.com',
          groups: [],
        }}
      />
    );

    expect(screen.getByTestId('form-renderer')).toBeInTheDocument();
    expect(screen.getByText('I8500')).toBeInTheDocument();
  });
});

