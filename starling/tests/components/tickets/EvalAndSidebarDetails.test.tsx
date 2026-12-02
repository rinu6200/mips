import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { EvalRequestDetails } from '@/components/tickets/EvalRequestDetails';
import { TicketDetailsSidebar } from '@/components/tickets/TicketDetailsSidebar';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { useUserSession } from '@/hooks/useUserSession';
import { useTicketService } from '@/hooks/useTicketService';
import type { TicketData } from '@/components/tickets/types';

jest.mock('@/hooks/useTicketOptions');
jest.mock('@/hooks/useUserSession');
jest.mock('@/hooks/useTicketService');
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

const mockTicket: TicketData = {
  id: 'ticket-101',
  key: 'STAR-101',
  summary: 'MIPS Eval License Request',
  description: 'Detailed description of eval license',
  status: 'In Progress',
  created: '2026-01-10T10:00:00Z',
  updated: '2026-01-12T12:00:00Z',
  reporter: { displayName: 'John Doe', emailAddress: 'john@example.com' },
  assignee: { name: 'Jane Support', displayName: 'Jane Support', emailAddress: 'jane@example.com' } as any,
  priority: 'High' as any,
  issueType: { name: 'Evaluation Request', id: 'eval-type-1' },
  requestTypeId: 'req-type-1',
  evalLicenseProduct: 'MIPS ASIP Designer',
  licenseType: 'Node Locked',
  duration: '30',
  hostId: '00:1A:2B:3C:4D:5E',
  company: 'Tech Solutions Inc',
  watchers: [],
  internalCc: [],
  tags: [],
  messages: [],
  attachments: [],
};

describe('EvalRequestDetails & TicketDetailsSidebar', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useUserSession as jest.Mock).mockReturnValue({
      user: {
        id: 'u1',
        name: 'John Doe',
        email: 'john@mips.com',
        accountType: 'atlassian',
        groups: ['mips'],
      },
      loading: false,
    });
    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchJiraConfig: jest.fn().mockResolvedValue({
        service_desk_id: '1',
      }),
      fetchServiceDeskAgents: jest.fn().mockResolvedValue([]),
      fetchEvalFormDesign: jest.fn().mockResolvedValue({
        layout: [{ content: [] }],
        questions: {},
      }),
      fetchEvalProductOptions: jest.fn().mockResolvedValue([]),
      fetchBulkOptions: jest.fn().mockResolvedValue({
        priorities: [{ id: '1', name: 'High' }],
        products: [],
      }),
      fetchColleagues: jest.fn().mockResolvedValue([]),
      fetchAllServiceDeskUsers: jest.fn().mockResolvedValue([]),
    });
    (useTicketService as jest.Mock).mockReturnValue({
      updateTicket: jest.fn().mockResolvedValue({ ok: true }),
      fetchAvailableLabels: jest.fn().mockResolvedValue([]),
      updateTicketLabels: jest.fn().mockResolvedValue([]),
    });
  });

  describe('EvalRequestDetails', () => {
    it('renders evaluation request card and license details', () => {
      render(<EvalRequestDetails ticket={mockTicket} />);

      expect(
        screen.getByText('Eval License Request Details')
      ).toBeInTheDocument();
      expect(screen.getByText('License Request')).toBeInTheDocument();
    });
  });

  describe('TicketDetailsSidebar', () => {
    it('renders ticket sidebar with assignee, reporter, and details', () => {
      render(
        <TicketDetailsSidebar
          ticket={mockTicket}
          onUpdateTicket={jest.fn()}
          accountInfo={{ accountType: 'Internal' }}
        />
      );

      expect(screen.getByText('Assignee')).toBeInTheDocument();
      expect(screen.getByText('Jane Support')).toBeInTheDocument();
    });
  });
});
