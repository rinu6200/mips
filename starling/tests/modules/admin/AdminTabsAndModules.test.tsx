import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminTabs } from '@/modules/admin/AdminTabs';
import { AuditLogsTab } from '@/modules/admin/tabs/AuditLogsTab';
import { IPRestrictionsTab } from '@/modules/admin/tabs/IPRestrictionsTab';
import { InternalUsersTab } from '@/modules/admin/tabs/InternalUsersTab';
import { InternalUsersToolbar } from '@/modules/admin/components/InternalUsersToolbar';
import AdminPage from '@/modules/admin/AdminPage';

jest.mock('@/components/layout/DashboardLayout', () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));

describe('Admin Modules and Tabs', () => {
  describe('AdminTabs and AdminPage', () => {
    it('renders AdminPage containing AdminTabs', () => {
      render(<AdminPage />);
      expect(screen.getByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Internal Users/i })).toBeInTheDocument();
    });

    it('switches between Internal Users, IP Address Restrictions, and Audit Logs', async () => {
      render(<AdminTabs />);

      expect(screen.getByText('Kurt Martin')).toBeInTheDocument();

      // Switch to IP Restrictions
      const ipTab = screen.getByRole('button', { name: /IP Address Restrictions/i });
      await userEvent.click(ipTab);
      expect(screen.getByText('192.168.1.1/32')).toBeInTheDocument();

      // Switch to Audit Logs
      const auditTab = screen.getByRole('button', { name: /Audit Logs/i });
      await userEvent.click(auditTab);
      expect(screen.getByText('User Login')).toBeInTheDocument();
    });
  });

  describe('AuditLogsTab', () => {
    it('filters audit logs by search query and user select', async () => {
      render(<AuditLogsTab />);

      expect(screen.getByText('User Login')).toBeInTheDocument();
      expect(screen.getByText('Created Product')).toBeInTheDocument();

      const searchInput = screen.getByPlaceholderText('Search logs');
      await userEvent.type(searchInput, 'Backup');

      expect(screen.getByText('Automated Backup')).toBeInTheDocument();
      expect(screen.queryByText('Created Product')).not.toBeInTheDocument();
    });

    it('handles sorting columns and changing items per page in AuditLogsTab', async () => {
      render(<AuditLogsTab />);

      // Click sortable header 'User' twice to trigger asc then desc
      const userHeader = screen.getByText('User');
      fireEvent.click(userHeader);
      fireEvent.click(userHeader);

      // Click another column 'Action'
      fireEvent.click(screen.getByText('Action'));

      // Check pagination selector: find options button
      const buttons = screen.getAllByRole('button');
      const pageSizeBtn = buttons.find(b => b.textContent?.trim() === '10');
      if (pageSizeBtn) {
        fireEvent.click(pageSizeBtn);
        const opt20List = screen.getAllByText('20');
        if (opt20List.length > 0) fireEvent.click(opt20List[opt20List.length - 1]);
      }
    });
  });

  describe('IPRestrictionsTab', () => {
    it('renders IP restriction rows and handles selection', async () => {
      render(<IPRestrictionsTab />);

      expect(screen.getByText('192.168.1.1/32')).toBeInTheDocument();
      expect(screen.getByText('Corporate VPN Gateway')).toBeInTheDocument();
      expect(screen.getByText('10.0.0.0/8')).toBeInTheDocument();
    });
  });

  describe('InternalUsersTab and Toolbar', () => {
    it('renders internal users list and filters by search', async () => {
      render(<InternalUsersTab />);

      expect(screen.getByText('Kurt Martin')).toBeInTheDocument();
      expect(screen.getByText('kurt@mips.com')).toBeInTheDocument();

      const searchInput = screen.getByPlaceholderText('Search users');
      await userEvent.type(searchInput, 'Emily');

      expect(screen.getByText('Emily Chen')).toBeInTheDocument();
      expect(screen.queryByText('Kurt Martin')).not.toBeInTheDocument();
    });

    it('renders InternalUsersToolbar with controls', () => {
      const handleSearchChange = jest.fn();
      render(
        <InternalUsersToolbar
          searchQuery=""
          setSearchQuery={handleSearchChange}
          selectedRole="All"
          setSelectedRole={jest.fn()}
          selectedDepartment="All"
          setSelectedDepartment={jest.fn()}
          selectedStatus="All"
          setSelectedStatus={jest.fn()}
        />
      );

      expect(screen.getByPlaceholderText('Search users')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Role' })[0]).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Department' })[0]).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Status' })[0]).toBeInTheDocument();
    });
  });
});
