import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { EvaluationAgreementModal } from '@/components/tickets/EvaluationAgreementModal';
import { GFEvalRequestDetails } from '@/components/tickets/GFEvalRequestDetails';
import { TicketAttachments } from '@/components/tickets/TicketAttachments';
import { TicketDiscussion } from '@/components/tickets/TicketDiscussion';
import { http } from '@/lib/http';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { useUserSession } from '@/hooks/useUserSession';
import { useTicketService } from '@/hooks/useTicketService';
import type { TicketData } from '@/components/tickets/types';

jest.setTimeout(25000);

jest.mock('@/lib/http');
jest.mock('@/hooks/useTicketOptions');
jest.mock('@/hooks/useUserSession');
jest.mock('@/hooks/useTicketService');
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

const mockTicket: TicketData = {
  id: 'ticket-101',
  key: 'STAR-101',
  summary: 'Evaluation license request for MIPS Core',
  description: 'Requesting access for team evaluation',
  status: 'In Progress',
  created: '2026-01-10T10:00:00Z',
  updated: '2026-01-12T12:00:00Z',
  reporter: { displayName: 'John Doe', emailAddress: 'john@example.com' },
  assignee: { displayName: 'Jane Support', emailAddress: 'jane@example.com' },
  priority: { name: 'High' },
  issueType: { name: 'Evaluation Request', id: 'eval-type-1' },
  requestTypeId: 'req-type-1',
  attachments: [
    {
      id: 'att-1',
      name: 'spec.pdf',
      size: '1024 B',
      mimeType: 'application/pdf',
      url: 'https://example.com/spec.pdf',
      createdAt: '2026-01-10T10:00:00Z',
    },
  ],
  messages: [
    {
      id: 'msg-1',
      author: {
        initials: 'JD',
        name: 'John Doe',
        email: 'john@example.com',
        backgroundColor: '#3b82f6',
      },
      content: 'Initial request comment',
      timestamp: '2026-01-10T10:30:00Z',
      isInternal: false,
    },
  ],
};

describe('Tickets - Details, Discussion & Attachments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useUserSession as jest.Mock).mockReturnValue({
      user: { id: 'u1', name: 'John Doe', email: 'john@example.com', accountType: 'Internal' },
      loading: false,
    });
    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchEvalFormDesign: jest.fn().mockResolvedValue({
        layout: [{ content: [] }],
        questions: {},
      }),
    });
    (useTicketService as jest.Mock).mockReturnValue({
      downloadAttachment: jest.fn().mockResolvedValue(new Blob(['test'])),
      deleteAttachment: jest.fn().mockResolvedValue({ ok: true }),
      addComment: jest.fn().mockResolvedValue({ ok: true }),
    });
  });

  describe('EvaluationAgreementModal', () => {
    it('fetches agreement and displays content when open', async () => {
      (http.get as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({
          content: '<p>Evaluation Agreement Terms & Conditions</p>',
          version: '2.1',
        }),
      });

      render(
        <EvaluationAgreementModal
          isOpen={true}
          onClose={jest.fn()}
          onAccept={jest.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText(/Evaluation Agreement Terms & Conditions/i)).toBeInTheDocument();
      });
    });

    it('returns null or does not display when isOpen is false', () => {
      const { container } = render(
        <EvaluationAgreementModal
          isOpen={false}
          onClose={jest.fn()}
        />
      );
      expect(screen.queryByText(/Terms & Conditions/i)).not.toBeInTheDocument();
    });
  });

  describe('GFEvalRequestDetails', () => {
    it('renders ticket details with summary and layout', () => {
      render(<GFEvalRequestDetails ticket={mockTicket} />);
      expect(
        screen.getByText('GF-initiated Evaluation License Request Details')
      ).toBeInTheDocument();
      expect(screen.getByText('License Request')).toBeInTheDocument();
    });
  });

  describe('TicketAttachments', () => {
    it('renders attachment list and displays filename', () => {
      render(<TicketAttachments ticket={mockTicket} />);

      expect(screen.getByText('spec.pdf')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Add Attachment/i })).toBeInTheDocument();
    });
  });

  describe('TicketDiscussion', () => {
    it('renders comments and discussion thread', () => {
      render(<TicketDiscussion ticket={mockTicket} />);

      expect(screen.getByText('Initial request comment')).toBeInTheDocument();
      expect(screen.getByText('Requesting access for team evaluation')).toBeInTheDocument();
    });

    it('allows editing and canceling description for atlassian agent', async () => {
      (useUserSession as jest.Mock).mockReturnValue({
        user: { id: 'u1', name: 'Agent', email: 'agent@mips.com', accountType: 'atlassian' },
        loading: false,
      });

      render(<TicketDiscussion ticket={mockTicket} />);

      const editBtn = screen.getByTitle('Edit Request');
      await userEvent.click(editBtn);

      const cancelBtn = screen.getAllByRole('button', { name: /Cancel/i })[0];
      const saveBtn = screen.getAllByRole('button', { name: /Save/i })[0];

      expect(cancelBtn).toBeInTheDocument();
      expect(saveBtn).toBeInTheDocument();

      await userEvent.click(cancelBtn);

      expect(screen.queryByRole('button', { name: /Save/i })).not.toBeInTheDocument();
    });

    it('saves updated description successfully', async () => {
      const mockUpdateTicket = jest.fn().mockResolvedValue({ success: true });
      (useUserSession as jest.Mock).mockReturnValue({
        user: { id: 'u1', name: 'Agent', email: 'agent@mips.com', accountType: 'atlassian' },
        loading: false,
      });
      (useTicketService as jest.Mock).mockReturnValue({
        updateTicket: mockUpdateTicket,
        uploadAttachments: jest.fn(),
      });

      render(<TicketDiscussion ticket={mockTicket} />);

      const editBtn = screen.getByTitle('Edit Request');
      await userEvent.click(editBtn);

      const saveBtn = screen.getAllByRole('button', { name: /Save/i })[0];
      await userEvent.click(saveBtn);

      await waitFor(() => {
        expect(mockUpdateTicket).toHaveBeenCalled();
      });
    });
  });
});
