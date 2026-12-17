import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TrainingNDARequestDetails } from '@/components/tickets/TrainingNDARequestDetails';
import { TicketData } from '@/components/tickets/types';

jest.mock('@/components/tickets/TrainingNDAModal', () => ({
  TrainingNDAModal: ({ isOpen, version }: { isOpen: boolean; version?: string }) =>
    isOpen ? <div data-testid="training-nda-modal">Modal Version: {version || 'latest'}</div> : null,
}));

const baseTicket: TicketData = {
  id: 'TEST-1001',
  title: 'ASIP Training Request',
  summary: 'ASIP Training Request',
  description: '',
  status: 'Open',
  priority: 'Medium',
  assignee: { initials: 'UN', name: 'Unassigned', backgroundColor: '#9CA3AF' },
  submitter: 'Jane Doe',
  requester: 'Jane Doe',
  requesterEmail: 'jane.doe@example.com',
  organization: 'Acme Org',
  watchers: [],
  tags: [],
  requestType: 'Training Request',
  requestTypeId: '999',
  timeline: { createdAt: '2026-12-09', updatedAt: '2026-12-09' },
  insights: { relatedTickets: 0, knowledgeBaseArticles: 0, attachmentsCount: 0 },
  attachments: [],
  messages: [
    {
      id: 'msg-1',
      author: {
        name: 'Jane Doe',
        email: 'jane.doe@example.com',
        initials: 'JD',
        backgroundColor: '#2563EB',
      },
      timestamp: '2026-12-09',
      content:
        'jane.doe@example.com accepted the Non-Disclosure Agreement on Dec 9, 2026, 10:00:00 AM GMT+5:30 (Agreement Version: Dec 7, 2026)',
    },
  ],
  formData: {
    'Full Legal Name for Company/Institution': 'Acme Corp',
    'Company/Institution Street Address': '123 Example St',
    'Company/Institution City': 'Metropolis',
    'Company/Institution State': 'CA',
    'Company/Institution Zip Code': '90001',
    'Company/Institution Country': 'USA',
    'Company/Institution Phone Number': '+1 555-0100',
    'Company/Institution Website': 'https://example.com',
    'Training Start Date': '2026-12-10',
    'Effective Date': '2026-12-10',
    'Expiration Date': '2033-12-09',
    Comments: 'Need training access for Q4.',
  },
};

describe('TrainingNDARequestDetails', () => {
  it('renders On-Line Training Request Details headings and submitted form fields without header NDA button', () => {
    render(<TrainingNDARequestDetails ticket={baseTicket} />);

    expect(screen.getByText('On-Line Training Request Details')).toBeInTheDocument();
    expect(screen.getByText('On-Line Training Request')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /View Non-Disclosure Agreement/i })).not.toBeInTheDocument();

    expect(screen.getByText('ASIP Designer Training')).toBeInTheDocument();
    expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    expect(screen.getByText('123 Example St')).toBeInTheDocument();
    expect(screen.getByText('Metropolis')).toBeInTheDocument();
    expect(screen.getByText('+1 555-0100')).toBeInTheDocument();
    expect(screen.getByText('https://example.com')).toBeInTheDocument();
    expect(screen.getByText('2033-12-09')).toBeInTheDocument();
    expect(screen.getByText('Need training access for Q4.')).toBeInTheDocument();
  });

  it('opens TrainingNDAModal with accepted version when clicking Non-Disclosure Agreement link', () => {
    render(<TrainingNDARequestDetails ticket={baseTicket} />);

    const ndaLink = screen.getByRole('button', { name: 'Non-Disclosure Agreement' });
    fireEvent.click(ndaLink);

    expect(screen.getByTestId('training-nda-modal')).toHaveTextContent('Modal Version: Dec 7, 2026');
  });

  it('sanitizes untrusted HTML in fallback agreement acceptance comments', () => {
    const ticketWithUnsafeComment: TicketData = {
      ...baseTicket,
      messages: [
        {
          ...baseTicket.messages[0],
          content:
            'Legacy accepted the Non-Disclosure Agreement on some custom format <img src=x onerror="alert(1)" /><script>alert(2)</script>',
        },
      ],
    };

    const { container } = render(<TrainingNDARequestDetails ticket={ticketWithUnsafeComment} />);
    expect(container.querySelector('script')).toBeNull();
    const img = container.querySelector('img');
    if (img) {
      expect(img.getAttribute('onerror')).toBeNull();
    }
  });

  it('displays ticket.trainingProduct when provided instead of hardcoded fallback', () => {
    const ticketWithProduct: TicketData = {
      ...baseTicket,
      trainingProduct: 'Custom MIPS Training Suite',
    };

    render(<TrainingNDARequestDetails ticket={ticketWithProduct} />);
    expect(screen.getByText('Custom MIPS Training Suite')).toBeInTheDocument();
    expect(screen.queryByText('ASIP Designer Training')).not.toBeInTheDocument();
  });

  it('matches "accepted the Training Non-Disclosure Agreement on" comments and opens the versioned modal', () => {
    const ticketWithTrainingPrefix: TicketData = {
      ...baseTicket,
      messages: [
        {
          ...baseTicket.messages[0],
          content:
            'jane.doe@example.com accepted the Training Non-Disclosure Agreement on Dec 10, 2026, 09:00:00 AM GMT+5:30 (Agreement Version: Dec 10, 2026)',
        },
      ],
    };

    render(<TrainingNDARequestDetails ticket={ticketWithTrainingPrefix} />);
    const ndaLink = screen.getByRole('button', { name: 'Non-Disclosure Agreement' });
    fireEvent.click(ndaLink);
    expect(screen.getByTestId('training-nda-modal')).toHaveTextContent('Modal Version: Dec 10, 2026');
  });
});
