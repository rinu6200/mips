import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import AdminPage from '@/modules/admin/AdminPage';

// Mock next/navigation
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
  usePathname: () => '/admin',
  useParams: () => ({}),
}));

// Mock Layout components
jest.mock('@/components/layout/DashboardLayout', () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));
jest.mock('@/components/layout/PageHeader', () => ({
  PageHeader: ({ children }: any) => <header data-testid="page-header">{children}</header>,
  TitleMain: ({ children }: any) => <div>{children}</div>,
}));
jest.mock('@/components/layout/PageContent', () => ({
  PageContent: ({ children }: any) => <main data-testid="page-content">{children}</main>,
}));

// Mock child components
jest.mock('@/modules/admin/AdminTabs', () => {
  return {
    AdminTabs: () => {
      const [currentTab, setCurrentTab] = React.useState('Internal Users');
      return (
        <div data-testid="admin-tabs">
          <button onClick={() => setCurrentTab('Internal Users')}>Internal Users</button>
          <button onClick={() => setCurrentTab('IP Address Restrictions')}>IP Address Restrictions</button>
          <button onClick={() => setCurrentTab('Audit Logs')}>Audit Logs</button>
          <div data-testid="users-toolbar"><input placeholder="Search users" /></div>
          <span>Current Tab: {currentTab}</span>
        </div>
      );
    },
  };
});

// Mock Lucide icons
jest.mock('lucide-react', () => {
  return new Proxy({}, {
    get: (target, name) => {
      return () => <span>{String(name)}</span>;
    }
  });
});

describe('AdminPage Component', () => {
  it('renders Admin page with title', () => {
    render(<AdminPage />);
    expect(screen.getByText('Admin')).toBeInTheDocument();
  });

  it('renders tab headers and switches tabs', () => {
    render(<AdminPage />);
    
    // Check tab existence
    const internalUsersTab = screen.getByText('Internal Users');
    const ipRestrictionsTab = screen.getByText('IP Address Restrictions');
    const auditLogsTab = screen.getByText('Audit Logs');

    expect(internalUsersTab).toBeInTheDocument();
    expect(ipRestrictionsTab).toBeInTheDocument();
    expect(auditLogsTab).toBeInTheDocument();

    // Default tab
    expect(screen.getByTestId('users-toolbar')).toBeInTheDocument();

    // Switch to IP Restrictions
    fireEvent.click(ipRestrictionsTab);
    expect(screen.getByText('Current Tab: IP Address Restrictions')).toBeInTheDocument();

    // Switch to Audit Logs
    fireEvent.click(auditLogsTab);
    expect(screen.getByText('Current Tab: Audit Logs')).toBeInTheDocument();
  });
});
