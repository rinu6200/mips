const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: jest.fn(() => '/tickets/new'),
  useRouter: jest.fn(() => ({ push: mockPush })),
}));

import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import CreateTrainingTicketClient from '@/components/tickets/CreateTrainingTicketClient';
import { useUserSession } from '@/hooks/useUserSession';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { useTicketService } from '@/hooks/useTicketService';
import { useToast } from '@/components/ui/Toast/Toast';
import { http } from '@/lib/http';

jest.mock('@/lib/datadog', () => ({
  trackDatadogAction: jest.fn(),
  trackDatadogError: jest.fn(),
}));

jest.mock('@/lib/http', () => ({
  http: {
    get: jest.fn(),
  },
}));

jest.mock('@/hooks/useUserSession', () => ({
  useUserSession: jest.fn(),
}));

jest.mock('@/hooks/useTicketOptions', () => ({
  useTicketOptions: jest.fn(),
}));

jest.mock('@/hooks/useTicketService', () => ({
  useTicketService: jest.fn(),
}));

jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: jest.fn(),
}));

jest.mock('@/components/ui/RichTextEditor/RichTextEditor', () => ({
  RichTextEditor: ({ value, onChange, placeholder }: any) => (
    <textarea
      data-testid="rich-text-editor"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
    />
  ),
}));

jest.mock('@/components/tickets/PhoneNumberInput', () => ({
  validatePhoneNumber: () => ({ hasError: false }),
  PhoneNumberInput: ({ label, value, onChange }: any) => (
    <div>
      <label>{label}</label>
      <input
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  ),
}));

jest.mock('@/components/tickets/TrainingNDAModal', () => ({
  TrainingNDAModal: ({ isOpen, onAccept, onClose, version }: any) =>
    isOpen ? (
      <div data-testid="training-nda-modal">
        <button type="button" onClick={() => onAccept(version || 'Dec 7, 2026')}>
          Accept NDA
        </button>
        <button type="button" onClick={onClose}>
          Close NDA
        </button>
      </div>
    ) : null,
}));

describe('CreateTrainingTicketClient', () => {
  const mockShowToast = jest.fn();
  const mockFetchJiraConfig = jest.fn();
  const mockFetchAllOrganizations = jest.fn();
  const mockFetchAccountType = jest.fn();
  const mockFetchTrainingProductOptions = jest.fn();
  const mockFetchEvalFormDesign = jest.fn();
  const mockFetchOrganizationList = jest.fn();
  const mockCreateTrainingRequest = jest.fn();
  const mockAddComment = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    (useToast as jest.Mock).mockReturnValue({ showToast: mockShowToast });
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: 'user@example.com', email: 'user@example.com', name: 'Test User' },
      loading: false,
    });
    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchJiraConfig: mockFetchJiraConfig,
      fetchAllOrganizations: mockFetchAllOrganizations,
      fetchAccountType: mockFetchAccountType,
      fetchTrainingProductOptions: mockFetchTrainingProductOptions,
      fetchEvalFormDesign: mockFetchEvalFormDesign,
      fetchOrganizationList: mockFetchOrganizationList,
    });
    (useTicketService as jest.Mock).mockReturnValue({
      createTrainingRequest: mockCreateTrainingRequest,
      addComment: mockAddComment,
      loading: false,
      error: null,
    });

    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ version: 'Dec 7, 2026', content: '<p>1. PURPOSE.</p>' }),
    });

    mockFetchJiraConfig.mockResolvedValue({
      service_desk_id: '900',
      training_request_type_id: '999',
      training_product_name: 'ASIP Designer Training',
    });
    mockFetchAllOrganizations.mockResolvedValue([]);
    mockFetchAccountType.mockResolvedValue({ accountId: 'mock-acc-1', accountType: 'customer' });
    mockFetchTrainingProductOptions.mockResolvedValue([
      { value: '99901', label: 'ASIP Designer Training' },
    ]);
    mockFetchEvalFormDesign.mockResolvedValue({
      layout: [
        {
          content: [
            { type: 'extension', attrs: { parameters: { id: '34' } } },
            { type: 'extension', attrs: { parameters: { id: '3' } } },
          ],
        },
      ],
      questions: {
        '34': { label: 'Full Legal Name for Company/Institution', type: 'ts', validation: { rq: true } },
        '3': { label: 'Comments', type: 'tl', validation: { rq: false } },
      },
    });
    mockFetchOrganizationList.mockResolvedValue(['12']);
    mockCreateTrainingRequest.mockResolvedValue({
      success: true,
      data: { issueKey: 'TEST-1002' },
      ticketCreatedAt: '2026-12-09T10:00:00.000+0000',
    });
    mockAddComment.mockResolvedValue({ success: true });
  });

  it('loads Training Request Product options from Jira config and submits training_product with option id', async () => {
    render(<CreateTrainingTicketClient />);

    await waitFor(() => {
      expect(screen.getByText('Create On-Line Training Request')).toBeInTheDocument();
    });

    expect(mockFetchTrainingProductOptions).toHaveBeenCalledWith('999');
    expect(mockFetchEvalFormDesign).toHaveBeenCalledWith('999');

    // Fill Summary & required Company Name
    fireEvent.change(screen.getByPlaceholderText('Brief summary of your request'), {
      target: { value: 'ASIP Training Access' },
    });
    fireEvent.change(screen.getByPlaceholderText('Enter Full Legal Name for Company/Institution'), {
      target: { value: 'Acme Corp' },
    });

    // Open NDA modal and accept
    fireEvent.click(screen.getByRole('button', { name: 'Non-Disclosure Agreement' }));
    expect(screen.getByTestId('training-nda-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept NDA' }));

    // Submit form
    const createButtons = screen.getAllByRole('button', { name: 'Create Request' });
    expect(createButtons[0]).not.toBeDisabled();
    fireEvent.click(createButtons[0]);

    await waitFor(() => {
      expect(mockCreateTrainingRequest).toHaveBeenCalledTimes(1);
    });

    const payload = mockCreateTrainingRequest.mock.calls[0][0];
    expect(payload.serviceDeskId).toBe('900');
    expect(payload.requestTypeId).toBe('999');
    expect(payload.requestFieldValues.summary).toBe('ASIP Training Access');
    expect(payload.requestFieldValues.training_product).toEqual({ id: '99901' });
    expect(payload.requestFieldValues.organizations).toEqual([12]);
    expect(payload.agreementVersion).toBe('Dec 7, 2026');

    await waitFor(() => {
      expect(mockAddComment).toHaveBeenCalledWith(
        'TEST-1002',
        expect.stringContaining('accepted the Non-Disclosure Agreement'),
        undefined,
        true
      );
      expect(mockPush).toHaveBeenCalledWith('/tickets');
    });
  });

  it('renders and submits legacy Company/Institution Address when no split address fields exist', async () => {
    mockFetchEvalFormDesign.mockResolvedValueOnce({
      layout: [
        {
          content: [
            { type: 'extension', attrs: { parameters: { id: '34' } } },
            { type: 'extension', attrs: { parameters: { id: '47' } } },
            { type: 'extension', attrs: { parameters: { id: '3' } } },
          ],
        },
      ],
      questions: {
        '34': { label: 'Full Legal Name for Company/Institution', type: 'ts', validation: { rq: true } },
        '47': { label: 'Company/Institution Address', type: 'ts', validation: { rq: true } },
        '3': { label: 'Comments', type: 'tl', validation: { rq: false } },
      },
    });

    render(<CreateTrainingTicketClient />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Enter Company/Institution Address')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('Brief summary of your request'), {
      target: { value: 'Legacy Address Test' },
    });
    fireEvent.change(screen.getByPlaceholderText('Enter Full Legal Name for Company/Institution'), {
      target: { value: 'Acme Corp' },
    });
    fireEvent.change(screen.getByPlaceholderText('Enter Company/Institution Address'), {
      target: { value: '123 Example St, Metropolis' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Non-Disclosure Agreement' }));
    fireEvent.click(screen.getByRole('button', { name: 'Accept NDA' }));

    fireEvent.click(screen.getAllByRole('button', { name: 'Create Request' })[0]);

    await waitFor(() => {
      expect(mockCreateTrainingRequest).toHaveBeenCalledTimes(1);
    });

    const payload = mockCreateTrainingRequest.mock.calls[0][0];
    expect(payload.form.answers['47']).toEqual({ text: '123 Example St, Metropolis' });
  });

  it('shows an error and disables Create Request when ProForma form design fails to load', async () => {
    mockFetchEvalFormDesign.mockResolvedValueOnce(null);

    render(<CreateTrainingTicketClient />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Unable to load the On-Line Training Request form/i
      );
    });

    const createButtons = screen.getAllByRole('button', { name: 'Create Request' });
    expect(createButtons[0]).toBeDisabled();
  });

  it('shows an error and disables Create Request when training request config is missing', async () => {
    mockFetchJiraConfig.mockResolvedValueOnce({
      service_desk_id: '900',
      training_request_type_id: '',
      training_product_name: 'ASIP Designer Training',
    });

    render(<CreateTrainingTicketClient />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /not configured for this environment/i
      );
    });

    const createButtons = screen.getAllByRole('button', { name: 'Create Request' });
    expect(createButtons[0]).toBeDisabled();
  });

  it('displays backend error message directly when creation fails without waiting for stale state', async () => {
    mockCreateTrainingRequest.mockResolvedValueOnce({
      success: false,
      error: 'You are not authorized to create an On-Line Training Request',
    });

    render(<CreateTrainingTicketClient />);

    await waitFor(() => {
      expect(screen.getByText('Create On-Line Training Request')).toBeInTheDocument();
    });

    expect(mockFetchAllOrganizations).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('Brief summary of your request'), {
      target: { value: 'ASIP Training Access' },
    });
    fireEvent.change(screen.getByPlaceholderText('Enter Full Legal Name for Company/Institution'), {
      target: { value: 'Acme Corp' },
    });

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Accept NDA' }));

    const createButtons = screen.getAllByRole('button', { name: 'Create Request' });
    fireEvent.click(createButtons[0]);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        'You are not authorized to create an On-Line Training Request',
        'error'
      );
    });
  });
});
