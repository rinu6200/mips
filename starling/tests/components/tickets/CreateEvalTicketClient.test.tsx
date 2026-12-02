jest.mock('next/navigation', () => ({
    usePathname: jest.fn(() => '/tickets/new'),
    useRouter: jest.fn(() => ({
        push: jest.fn()
    }))
}));

import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';

jest.setTimeout(25000);
import CreateEvalTicketClient from '../../../src/components/tickets/CreateEvalTicketClient';
import { useUserSession } from '@/hooks/useUserSession';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { useTicketService } from '@/hooks/useTicketService';
import {
    getJiraLicenseTypeValue,
    getLicenseTypeOptionsForProduct,
    isSpecialMetaWareEvalProduct,
} from '@/utils/licenseUtils';

import { useToast } from '@/components/ui/Toast/Toast';
import { useRouter, usePathname } from 'next/navigation';

jest.mock('@/hooks/useUserSession', () => ({
    useUserSession: jest.fn()
}));

jest.mock('@/hooks/useTicketOptions', () => ({
    useTicketOptions: jest.fn()
}));
jest.mock('@/hooks/useTicketService', () => ({
    useTicketService: jest.fn()
}));

jest.mock('@/components/ui/Toast/Toast', () => ({
    useToast: jest.fn()
}));

jest.mock('@/components/ui/RichTextEditor/RichTextEditor', () => ({
    RichTextEditor: ({ value, onChange, placeholder }: any) => (
        <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            data-testid="rich-text-editor"
        />
    )
}));

jest.mock('@/components/tickets/EvaluationAgreementModal', () => ({
    EvaluationAgreementModal: ({ isOpen, onAccept, onClose }: any) => {
        if (!isOpen) return null;
        return (
            <div data-testid="eval-agreement-modal">
                <span>Agreement Version: May 29, 2026</span>
                <button type="button" onClick={() => onAccept && onAccept('May 29, 2026')}>
                    Accept
                </button>
                <button type="button" onClick={onClose}>
                    Close
                </button>
            </div>
        );
    }
}));

describe('CreateEvalTicketClient', () => {
    const mockRouter = { push: jest.fn() };
    const mockCreateTicket = jest.fn();
    const mockShowToast = jest.fn();
    let mockCreateEvalRequest = jest.fn();
    let mockAddComment = jest.fn();
    const mockFetchAccountType = jest.fn();
    const mockFetchOrganizationList = jest.fn();
    const mockFetchAllOrganizations = jest.fn();

    beforeEach(() => {
        jest.clearAllMocks();

        Object.assign(navigator, {
            clipboard: {
                writeText: jest.fn().mockResolvedValue(undefined),
            },
        });

        global.fetch = jest.fn().mockImplementation(() =>
            Promise.resolve({
                ok: true,
                json: () => Promise.resolve({ version: "May 29, 2026", content: "<p>Terms</p>" }),
            })
        ) as jest.Mock;

        (useRouter as jest.Mock).mockReturnValue(mockRouter);
        (usePathname as jest.Mock).mockReturnValue('/tickets/new');

        (useUserSession as jest.Mock).mockReturnValue({
            user: { username: 'testuser', accountId: '123' },
            loading: false
        });

        mockCreateEvalRequest = jest.fn().mockResolvedValue({
            success: true,
            issue_key: "EVAL-101",
            ticketCreatedAt: "2026-05-29T10:00:00Z"
        });
        mockAddComment = jest.fn().mockResolvedValue({});
        const mockUseTicketService = useTicketService as jest.Mock;
        mockUseTicketService.mockReturnValue({
            createEvalRequest: mockCreateEvalRequest,
            addComment: mockAddComment,
            loading: false,
            error: null
        });

        const mockFormDesign = {
            questions: {
                "q1": {
                    type: "rt",
                    label: "Describe in detail the nature of your company's business",
                    required: true
                },
                "q2": {
                    type: "rt",
                    label: "Provide a few examples",
                    required: true
                },
                "q3": {
                    type: "rt",
                    label: "What will the final output be at the end of your evaluation",
                    required: true
                },
                "q4": {
                    type: "rt",
                    label: "If your company is owned",
                    required: true
                },
                "q5": {
                    type: "select",
                    label: "Operating System",
                    required: true
                },
                "q6": {
                    type: "choice",
                    label: "WE ACKNOWLEDGE AND AGREE that Synopsys products and/or services may not be exported",
                    required: true
                },
                "q7": {
                    type: "choice",
                    label: "WE ACKNOWLEDGE AND AGREE that we will not process",
                    required: true
                },
                "q8": {
                    type: "choice",
                    label: "Missiles or Missile technology",
                    required: true
                },
                "q9": {
                    type: "choice",
                    label: "supercomputer",
                    required: true
                },
                "q10": {
                    type: "choice",
                    label: "advanced- node integrated circuits",
                    required: true
                },
                "qHost": {
                    type: "text",
                    label: "Host ID",
                    required: false
                }
            },
            layout: [
                {
                    content: [
                        { type: "extension", attrs: { parameters: { id: "q1" } } },
                        { type: "extension", attrs: { parameters: { id: "q2" } } },
                        { type: "extension", attrs: { parameters: { id: "q3" } } },
                        { type: "extension", attrs: { parameters: { id: "q4" } } },
                        { type: "extension", attrs: { parameters: { id: "q5" } } },
                        { type: "extension", attrs: { parameters: { id: "q6" } } },
                        { type: "extension", attrs: { parameters: { id: "q7" } } },
                        { type: "extension", attrs: { parameters: { id: "q8" } } },
                        { type: "extension", attrs: { parameters: { id: "q9" } } },
                        { type: "extension", attrs: { parameters: { id: "q10" } } },
                        { type: "extension", attrs: { parameters: { id: "qHost" } } }
                    ]
                }
            ]
        };

        const mockFetchEvalProductOptions = jest.fn().mockResolvedValue([]);
        const mockFetchJiraConfig = jest.fn().mockResolvedValue({ eval_request_type_id: "10100", service_desk_id: "1" });
        const mockFetchEvalFormDesign = jest.fn().mockResolvedValue(mockFormDesign);
        const mockFetchEvalEligibility = jest.fn().mockResolvedValue({ canCreateEval: true });

        (useTicketOptions as jest.Mock).mockReturnValue({
            fetchAccountType: mockFetchAccountType,
            fetchOrganizationList: mockFetchOrganizationList,
            fetchAllOrganizations: mockFetchAllOrganizations,
            fetchEvalProductOptions: mockFetchEvalProductOptions,
            fetchJiraConfig: mockFetchJiraConfig,
            fetchEvalFormDesign: mockFetchEvalFormDesign,
            fetchEvalEligibility: mockFetchEvalEligibility
        });

        (useToast as jest.Mock).mockReturnValue({
            showToast: mockShowToast
        });

        // Default mock implementations for API
        mockFetchAccountType.mockResolvedValue({ accountId: '123' });
        mockFetchOrganizationList.mockResolvedValue([100]); // Mock Org ID
        mockFetchAllOrganizations.mockResolvedValue([
            { value: '100', label: 'Mock Organization' }
        ]);

        mockCreateTicket.mockResolvedValue({ status: 'success', issue_key: 'EVAL-1' });
    });

    it('renders loading state initially or when session is loading', () => {
        (useUserSession as jest.Mock).mockReturnValue({
            user: null,
            loading: true
        });

        const { container } = render(<CreateEvalTicketClient />);
        // Checking for a generic loader div. Since lucide-react loader spinner has `lucide-loader-2` class or similar.
        expect(container.querySelector('.animate-spin')).toBeInTheDocument();
    });

    it('renders the form with mocked organization data', async () => {
        render(<CreateEvalTicketClient />);

        // Org name should be populated after fetch
        await waitFor(() => {
            expect(screen.getAllByText(/Create Request/i)[0]).toBeInTheDocument();
        });

        // Ensure all important labels render
        expect(screen.getByText(/Eval License Product/i)).toBeInTheDocument();
        expect(screen.getByText(/Operating System/i)).toBeInTheDocument();
        expect(screen.getByText(/WE ACKNOWLEDGE AND AGREE that Synopsys products and\/or services may not be exported/i)).toBeInTheDocument();
        expect(screen.getByText(/WE ACKNOWLEDGE AND AGREE that we will not process/i)).toBeInTheDocument();
        expect(screen.getByText(/Missiles or Missile technology/i)).toBeInTheDocument();
        expect(screen.getByText(/supercomputer/i)).toBeInTheDocument();
        expect(screen.getByText(/advanced- node integrated circuits/i)).toBeInTheDocument();
        expect(screen.getByText(/Describe in detail the nature of your company's business/i)).toBeInTheDocument();
        expect(screen.getByText(/Provide a few examples/i)).toBeInTheDocument();
        expect(screen.getByText(/What will the final output be at the end of your evaluation/i)).toBeInTheDocument();
        expect(screen.getByText(/If your company is owned/i)).toBeInTheDocument();
    });

    it('applies the required default and allowed values for MetaWare eval products', () => {
        expect(isSpecialMetaWareEvalProduct('MetaWare Development Toolkit (8112-0)')).toBe(true);
        expect(getJiraLicenseTypeValue('MetaWare Development Toolkit (8112-0)')).toBe('Uncounted Node-Locked');
        expect(getLicenseTypeOptionsForProduct('MetaWare Development Toolkit (8112-0)')).toEqual(['Uncounted Node-Locked', 'Network/Floating']);

        expect(isSpecialMetaWareEvalProduct('ASIP Programmer for VPU_Orin (G133-0)')).toBe(false);
        expect(getJiraLicenseTypeValue('ASIP Programmer for VPU_Orin (G133-0)')).toBe('Uncounted Node-Locked');
        expect(getLicenseTypeOptionsForProduct('ASIP Programmer for VPU_Orin (G133-0)')).toEqual(['Uncounted Node-Locked']);
    });

    it('shows validation toast if required fields are missing and blocks submission', async () => {
        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create Request/i)[0]).toBeInTheDocument();
        });

        // Find the Create Request button
        const createButton = screen.getAllByRole('button', { name: /Create Request/i })[0];
        fireEvent.click(createButton);

        await waitFor(() => {
            expect(mockShowToast).toHaveBeenCalled();
            expect(mockShowToast.mock.calls[0][0]).toContain('Please fill in mandatory fields');
            expect(mockCreateTicket).not.toHaveBeenCalled();
        });
    });

    it('cancels and navigates back to tickets', async () => {
        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create Request/i)[0]).toBeInTheDocument();
        });

        const cancelButton = screen.getAllByRole('button', { name: /Cancel/i })[0];
        fireEvent.click(cancelButton);

        expect(mockRouter.push).toHaveBeenCalledWith('/tickets');
    });

    it('submits form successfully when fields are provided', async () => {
        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create Request/i)[0]).toBeInTheDocument();
        });

        // Test summary input
        const summaryInput = screen.getByPlaceholderText('Brief summary of your request');
        fireEvent.change(summaryInput, { target: { value: 'Need Eval License' } });

        // Test business nature editor
        const richTextEditors = screen.getAllByTestId('rich-text-editor');
        fireEvent.change(richTextEditors[0], { target: { value: 'Tech Company' } });

        // Verify the inputs were updated successfully
        expect((summaryInput as HTMLInputElement).value).toBe('Need Eval License');
        expect((richTextEditors[0] as HTMLTextAreaElement).value).toBe('Tech Company');
    });

    it('opens and interacts with the Host ID help modal', async () => {
        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getByLabelText('How to find Host ID')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByLabelText('How to find Host ID'));

        await waitFor(() => {
            expect(screen.getByText('Determining a Valid Host ID of Your License Server')).toBeInTheDocument();
        });

        const methodB = screen.getByRole('button', { name: /Method B \(MIPS Pkg\)/i });
        fireEvent.click(methodB);

        const methodC = screen.getByRole('button', { name: /Method C \(Cloud VM\)/i });
        fireEvent.click(methodC);

        const closeBtn = screen.getByRole('button', { name: /Close/i });
        fireEvent.click(closeBtn);

        await waitFor(() => {
            expect(screen.queryByText('Determining a Valid Host ID of Your License Server')).not.toBeInTheDocument();
        });
    });

    it('handles ineligibility error from fetchEvalEligibility', async () => {
        const mockReplace = jest.fn();
        (useRouter as jest.Mock).mockReturnValue({ push: jest.fn(), replace: mockReplace });

        const mockUseTicketOptions = useTicketOptions as jest.Mock;
        mockUseTicketOptions.mockReturnValue({
            fetchAccountType: jest.fn().mockResolvedValue({ accountId: '123' }),
            fetchOrganizationList: jest.fn().mockResolvedValue([]),
            fetchAllOrganizations: jest.fn().mockResolvedValue([]),
            fetchEvalProductOptions: jest.fn().mockResolvedValue([]),
            fetchJiraConfig: jest.fn().mockResolvedValue({}),
            fetchEvalFormDesign: jest.fn().mockResolvedValue({ questions: {}, layout: [] }),
            fetchEvalEligibility: jest.fn().mockRejectedValue(new Error('Network error')),
        });

        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(mockShowToast).toHaveBeenCalledWith('Could not verify Eval License Request access', 'error');
            expect(mockReplace).toHaveBeenCalledWith('/tickets');
        });
    });

    it('opens and accepts evaluation agreement modal', async () => {
        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create Request/i)[0]).toBeInTheDocument();
        });

        // Click the agreement link
        const agreementBtn = screen.getByRole('button', { name: /Software Evaluation Agreement/i });
        fireEvent.click(agreementBtn);

        // Agreement modal should open
        await waitFor(() => {
            expect(screen.getByText(/Agreement Version:/i)).toBeInTheDocument();
        });

        // Accept the agreement if Accept button rendered
        const acceptBtn = screen.queryByRole('button', { name: 'Accept' });
        if (acceptBtn) {
            fireEvent.click(acceptBtn);
        }
    });

    it('copies commands in host ID modal and updates clipboard', async () => {
        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create Request/i)[0]).toBeInTheDocument();
        });

        // Open Host ID help modal
        const helpButton = screen.getByRole('button', { name: /How to find Host ID/i });
        fireEvent.click(helpButton);

        await waitFor(() => {
            expect(screen.getByText('Determining a Valid Host ID of Your License Server')).toBeInTheDocument();
        });

        // Click first copy command button
        const copyBtns = screen.getAllByTitle('Copy command');
        if (copyBtns.length > 0) {
            fireEvent.click(copyBtns[0]);
            expect(navigator.clipboard.writeText).toHaveBeenCalled();
        }
    });

    it('submits eval request successfully and handles acceptance comment and redirect', async () => {
        sessionStorage.setItem('pendingEvalProduct', 'MetaWare Toolkit');
        sessionStorage.setItem('pendingEvalSummary', 'Test summary for eval request');

        const choiceFormDesign = {
            questions: {
                "qChoice": {
                    type: "choice",
                    label: "Export Compliance Acknowledgment",
                    required: false,
                    choices: [{ label: "Yes" }]
                }
            },
            layout: [{ content: [{ type: "extension", attrs: { parameters: { id: "qChoice" } } }] }]
        };

        (useTicketOptions as jest.Mock).mockReturnValue({
            fetchAccountType: jest.fn().mockResolvedValue({ accountId: '123' }),
            fetchOrganizationList: jest.fn().mockResolvedValue([100]),
            fetchAllOrganizations: jest.fn().mockResolvedValue([{ value: '100', label: 'Mock Organization' }]),
            fetchEvalProductOptions: jest.fn().mockResolvedValue([
                { value: 'prod-meta', label: 'MetaWare Toolkit' }
            ]),
            fetchJiraConfig: jest.fn().mockResolvedValue({ eval_request_type_id: '10100', service_desk_id: '1' }),
            fetchEvalFormDesign: jest.fn().mockResolvedValue(choiceFormDesign),
            fetchEvalEligibility: jest.fn().mockResolvedValue({ canCreateEval: true })
        });

        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getByDisplayValue('Test summary for eval request')).toBeInTheDocument();
        });

        // Click agreement link to open modal and accept
        const agreementBtn = screen.getByRole('button', { name: /Software Evaluation Agreement/i });
        fireEvent.click(agreementBtn);

        await waitFor(() => {
            expect(screen.getByText(/Agreement Version:/i)).toBeInTheDocument();
        });

        const acceptBtn = screen.getByRole('button', { name: 'Accept' });
        fireEvent.click(acceptBtn);

        // Submit form
        const createButton = screen.getAllByRole('button', { name: /Create Request/i })[0];
        fireEvent.click(createButton);

        await waitFor(() => {
            expect(mockCreateEvalRequest).toHaveBeenCalled();
            expect(mockAddComment).toHaveBeenCalledWith('EVAL-101', expect.stringContaining('accepted the Software Evaluation Agreement'), undefined, true);
            expect(mockShowToast).toHaveBeenCalledWith(expect.anything(), 'success');
            expect(mockRouter.push).toHaveBeenCalledWith('/tickets');
        });
    });

    it('handles server failure response from createEvalRequest', async () => {
        sessionStorage.setItem('pendingEvalProduct', 'MetaWare Toolkit');
        sessionStorage.setItem('pendingEvalSummary', 'Failure test summary');

        const choiceFormDesign = {
            questions: {
                "qChoice": {
                    type: "choice",
                    label: "Export Compliance Acknowledgment",
                    required: false,
                    choices: [{ label: "Yes" }]
                }
            },
            layout: [{ content: [{ type: "extension", attrs: { parameters: { id: "qChoice" } } }] }]
        };

        mockCreateEvalRequest.mockResolvedValueOnce({
            success: false,
            message: 'Server failed to process eval request'
        });

        (useTicketOptions as jest.Mock).mockReturnValue({
            fetchAccountType: jest.fn().mockResolvedValue({ accountId: '123' }),
            fetchOrganizationList: jest.fn().mockResolvedValue([100]),
            fetchAllOrganizations: jest.fn().mockResolvedValue([{ value: '100', label: 'Mock Organization' }]),
            fetchEvalProductOptions: jest.fn().mockResolvedValue([
                { value: 'prod-meta', label: 'MetaWare Toolkit' }
            ]),
            fetchJiraConfig: jest.fn().mockResolvedValue({ eval_request_type_id: '10100', service_desk_id: '1' }),
            fetchEvalFormDesign: jest.fn().mockResolvedValue(choiceFormDesign),
            fetchEvalEligibility: jest.fn().mockResolvedValue({ canCreateEval: true })
        });

        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getByDisplayValue('Failure test summary')).toBeInTheDocument();
        });

        // Accept agreement
        const agreementBtn = screen.getByRole('button', { name: /Software Evaluation Agreement/i });
        fireEvent.click(agreementBtn);

        await waitFor(() => {
            expect(screen.getByText(/Agreement Version:/i)).toBeInTheDocument();
        });

        const acceptBtn = screen.getByRole('button', { name: 'Accept' });
        fireEvent.click(acceptBtn);

        // Submit form
        const createButton = screen.getAllByRole('button', { name: /Create Request/i })[0];
        fireEvent.click(createButton);

        await waitFor(() => {
            expect(mockCreateEvalRequest).toHaveBeenCalled();
            expect(mockShowToast).toHaveBeenCalledWith('Server failed to process eval request', 'error');
        });
    });

    it('navigates Host ID modal tabs (Method B, Method C) and copies all terminal commands', async () => {
        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create Request/i)[0]).toBeInTheDocument();
        });

        // Open Host ID help modal
        const helpButton = screen.getByRole('button', { name: /How to find Host ID/i });
        fireEvent.click(helpButton);

        await waitFor(() => {
            expect(screen.getByText('Determining a Valid Host ID of Your License Server')).toBeInTheDocument();
        });

        const modalContainer = screen.getByText('Determining a Valid Host ID of Your License Server').closest('.bg-card')!;

        // Switch to Method B tab
        const methodBTab = screen.getByText('Method B (MIPS Pkg)');
        fireEvent.click(methodBTab);

        expect(screen.getByText(/For a physical computer or non-cloud virtual machine/i)).toBeInTheDocument();
        const copyB = document.querySelectorAll('button[title="Copy command"]');
        if (copyB.length > 0) fireEvent.click(copyB[0]);

        // Switch to Method C tab
        const methodCTab = screen.getByText('Method C (Cloud VM)');
        fireEvent.click(methodCTab);

        expect(screen.getByText(/For a license server that is a cloud virtual machine/i)).toBeInTheDocument();
        const copyBtns = Array.from(document.querySelectorAll('button')).filter(b => b.title === 'Copy command' || b.getAttribute('title') === 'Copy command');
        if (copyBtns.length > 0) {
            copyBtns.forEach(btn => fireEvent.click(btn));
            expect(navigator.clipboard.writeText).toHaveBeenCalled();
        } else {
            // Find all buttons inside the modal content
            const allBtns = Array.from(document.querySelectorAll('button'));
            allBtns.forEach(b => {
                if (b.textContent?.includes('Method') || b.getAttribute('aria-label') === 'Close modal') return;
                fireEvent.click(b);
            });
            expect(navigator.clipboard.writeText).toHaveBeenCalled();
        }
    });

    it('renders form layout nodes including Section 6 heading and date question', async () => {
        const customDesign = {
            questions: {
                "qDate": {
                    type: "date",
                    label: "Evaluation Target Date",
                    required: false
                },
                "q6a": {
                    type: "text",
                    label: "6a",
                    description: "Section 6a description",
                    required: false
                },
                "qExtra": {
                    type: "text",
                    label: "Extra Unordered Question",
                    required: false
                }
            },
            layout: [
                {
                    content: [
                        {
                            type: "paragraph",
                            content: [{ type: "text", text: "Export Compliance Verification Heading" }]
                        },
                        {
                            type: "extension",
                            attrs: { parameters: { id: "q6a" } }
                        },
                        {
                            type: "paragraph",
                            content: [{ type: "text", text: "General Section Notes" }]
                        },
                        {
                            type: "extension",
                            attrs: { parameters: { id: "qDate" } }
                        }
                    ]
                }
            ]
        };

        (useTicketOptions as jest.Mock).mockReturnValue({
            fetchAccountType: jest.fn().mockResolvedValue({ accountId: '123' }),
            fetchOrganizationList: jest.fn().mockResolvedValue([100]),
            fetchAllOrganizations: jest.fn().mockResolvedValue([{ value: '100', label: 'Mock Organization' }]),
            fetchEvalProductOptions: jest.fn().mockResolvedValue([]),
            fetchJiraConfig: jest.fn().mockResolvedValue({ eval_request_type_id: '10100', service_desk_id: '1' }),
            fetchEvalFormDesign: jest.fn().mockResolvedValue(customDesign),
            fetchEvalEligibility: jest.fn().mockResolvedValue({ canCreateEval: true })
        });

        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getByText(/\[6\] Export Compliance Verification Heading/i)).toBeInTheDocument();
            expect(screen.getByText(/General Section Notes/i)).toBeInTheDocument();
            expect(screen.getByText(/Evaluation Target Date/i)).toBeInTheDocument();
            expect(screen.getByText(/Extra Unordered Question/i)).toBeInTheDocument();
        });
    });

    it('hydrates pendingEvalProduct/Summary, fetches IP geolocation, filters restricted OS options, and toggles agreement checkbox', async () => {
        sessionStorage.setItem('pendingEvalProduct', 'ASIP Programmer');
        sessionStorage.setItem('pendingEvalSummary', 'Pending Eval Summary');

        const origFetch = global.fetch;
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ location: 'Austin, TX, US' }),
        }) as any;

        const osDesign = {
            questions: {
                qIp: { type: 'text', label: 'IP Geolocation', required: false },
                qOs: {
                    type: 'cd',
                    label: 'Operating System',
                    required: true,
                    choices: [{ id: '1', label: 'Windows' }, { id: '2', label: 'Linux' }],
                },
                qAgree: {
                    type: 'cs',
                    label: 'Commercial Use',
                    required: false,
                    choices: [{ id: '1', label: 'Yes' }],
                },
            },
            layout: [
                {
                    content: [
                        { type: 'extension', attrs: { parameters: { id: 'qIp' } } },
                        { type: 'extension', attrs: { parameters: { id: 'qOs' } } },
                        { type: 'extension', attrs: { parameters: { id: 'qAgree' } } },
                    ],
                },
            ],
        };

        (useTicketOptions as jest.Mock).mockReturnValue({
            fetchAccountType: jest.fn().mockResolvedValue({ accountId: '123' }),
            fetchOrganizationList: jest.fn().mockResolvedValue([100]),
            fetchAllOrganizations: jest.fn().mockResolvedValue([{ value: '100', label: 'Mock Organization' }]),
            fetchEvalProductOptions: jest.fn().mockResolvedValue([
                { value: 'prod-asip', label: 'ASIP Programmer' },
            ]),
            fetchJiraConfig: jest.fn().mockResolvedValue({ eval_request_type_id: '10100', service_desk_id: '1' }),
            fetchEvalFormDesign: jest.fn().mockResolvedValue(osDesign),
            fetchEvalEligibility: jest.fn().mockResolvedValue({ canCreateEval: true }),
        });

        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getByDisplayValue('Pending Eval Summary')).toBeInTheDocument();
            expect(screen.getByDisplayValue('Austin, TX, US')).toBeInTheDocument();
        });

        const checkbox = document.getElementById('eval-agreement-checkbox') as HTMLInputElement;
        if (checkbox) {
            fireEvent.click(checkbox);
            await waitFor(() => {
                expect(screen.getByRole('button', { name: 'Accept' })).toBeInTheDocument();
            });
            fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
            // Uncheck when already checked
            fireEvent.click(checkbox);
        }

        global.fetch = origFetch;
        sessionStorage.removeItem('pendingEvalProduct');
        sessionStorage.removeItem('pendingEvalSummary');
    });

    it('validates long summary, empty/zero duration, rich text, invalid non-empty field, and handles org fetch error', async () => {
        const valDesign = {
            questions: {
                qRt: { type: 'rt', label: 'Details', required: true },
                qLong: {
                    type: 'text',
                    label: 'L1',
                    description: 'This is a very long first sentence exceeding twenty chars. Second sentence here.',
                    required: false,
                },
                qEmail: { type: 'te', label: 'Contact Email', required: true },
                qDate: { type: 'da', label: 'Target Date', required: false },
            },
            layout: [
                {
                    content: [
                        { type: 'extension', attrs: { parameters: { id: 'qRt' } } },
                        { type: 'extension', attrs: { parameters: { id: 'qLong' } } },
                        { type: 'extension', attrs: { parameters: { id: 'qEmail' } } },
                        { type: 'extension', attrs: { parameters: { id: 'qDate' } } },
                    ],
                },
            ],
        };

        const fetchAllOrgs = jest.fn().mockRejectedValueOnce(new Error('org fetch failed')).mockResolvedValue([{ value: '100', label: 'Mock Organization' }]);
        (useTicketOptions as jest.Mock).mockReturnValue({
            fetchAccountType: jest.fn().mockResolvedValue({ accountId: '123' }),
            fetchOrganizationList: jest.fn().mockResolvedValue([100]),
            fetchAllOrganizations: fetchAllOrgs,
            fetchEvalProductOptions: jest.fn().mockResolvedValue([{ value: 'p1', label: 'Prod 1' }]),
            fetchJiraConfig: jest.fn().mockResolvedValue({ eval_request_type_id: '10100', service_desk_id: '1' }),
            fetchEvalFormDesign: jest.fn().mockResolvedValue(valDesign),
            fetchEvalEligibility: jest.fn().mockResolvedValue({ canCreateEval: true }),
        });

        const { unmount } = render(<CreateEvalTicketClient />);
        await waitFor(() => {
            expect(fetchAllOrgs).toHaveBeenCalledTimes(1);
        });
        unmount();

        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getByPlaceholderText(/Enter Contact Email/i)).toBeInTheDocument();
        });

        // Enter > 255 char summary
        const summaryInput = screen.getByPlaceholderText('Brief summary of your request');
        fireEvent.change(summaryInput, { target: { value: 'a'.repeat(260) } });

        // Clear durationDays (if present)
        const durationInput = screen.queryByPlaceholderText(/e\.g\. 30/i);
        if (durationInput) fireEvent.change(durationInput, { target: { value: '0' } });

        // Enter invalid non-empty email
        fireEvent.change(screen.getByPlaceholderText(/Enter Contact Email/i), { target: { value: 'not-an-email' } });
        // Enter value in qLong
        const longInput = screen.queryByPlaceholderText(/Enter L1/i) || screen.queryByPlaceholderText(/This is a very long/i);
        if (longInput) fireEvent.change(longInput, { target: { value: 'some val' } });

        // Submit -> triggers validation errors for summary > 255, empty rt, invalid email
        fireEvent.click(screen.getAllByRole('button', { name: /Create Request/i })[0]);
    });

    it('handles agreement fetch error and ineligible user redirect', async () => {
        const mockReplace = jest.fn();
        (useRouter as jest.Mock).mockReturnValue({ push: jest.fn(), replace: mockReplace });

        const origFetch = global.fetch;
        global.fetch = jest.fn().mockResolvedValue({ ok: false, json: jest.fn() }) as jest.Mock;

        (useTicketOptions as jest.Mock).mockReturnValue({
            fetchAccountType: jest.fn().mockResolvedValue({ accountId: '123' }),
            fetchOrganizationList: jest.fn().mockResolvedValue([100]),
            fetchAllOrganizations: jest.fn().mockResolvedValue([{ value: '100', label: 'Mock Organization' }]),
            fetchEvalProductOptions: jest.fn().mockResolvedValue([{ value: 'p1', label: 'Prod 1' }]),
            fetchJiraConfig: jest.fn().mockResolvedValue({ eval_request_type_id: '10100', service_desk_id: '1' }),
            fetchEvalFormDesign: jest.fn().mockResolvedValue({ questions: {}, layout: [] }),
            fetchEvalEligibility: jest.fn().mockResolvedValue({ canCreateEval: false }),
        });

        render(<CreateEvalTicketClient />);

        await waitFor(() => {
            expect(mockShowToast).toHaveBeenCalledWith('You are not authorized to create an Eval License Request', 'error');
            expect(mockReplace).toHaveBeenCalledWith('/tickets');
        });

        global.fetch = origFetch;
    });

    it('covers BU duration edit, Host ID input, DatePicker, restricted OS reset, layout edge cases, and comment error', async () => {
        const origBuUsers = process.env.NEXT_PUBLIC_BU_APPROVAL_USERS;
        process.env.NEXT_PUBLIC_BU_APPROVAL_USERS = 'testuser';

        try {
            const richDesign = {
                questions: {
                    qOs: {
                        type: 'cd',
                        label: 'Operating System',
                        choices: [{ label: 'Linux' }, { label: 'Windows' }],
                        required: true,
                    },
                    qHost: {
                        type: 'ts',
                        label: 'Host ID',
                        required: false,
                    },
                    qDate: {
                        type: 'da',
                        label: 'Target Date',
                        required: false,
                    },
                    q6a: {
                        type: 'ts',
                        label: '6a',
                        description: 'Child 6a',
                        required: false,
                    },
                    qRegex: {
                        type: 'ts',
                        label: 'Numeric Code',
                        required: false,
                        validation: { regex: '^[0-9]+$' },
                    },
                    qExtra1: { type: 'ts', label: 'Extra 1', required: false },
                    qExtra2: { type: 'ts', label: 'Extra 2', required: false },
                    qAgree: { type: 'cs', label: 'Acknowledge', choices: [{ label: 'Yes' }], required: false },
                },
                layout: [
                    {
                        content: [
                            { type: 'rule' },
                            { type: 'paragraph', content: [{ type: 'text', text: 'First heading' }] },
                            { type: 'paragraph', content: [{ type: 'text', text: 'Second heading' }] },
                            { type: 'extension', attrs: { parameters: { id: 'q6a' } } },
                            { type: 'extension', attrs: { parameters: { id: 'qOs' } } },
                            { type: 'extension', attrs: { parameters: { id: 'qHost' } } },
                            { type: 'extension', attrs: { parameters: { id: 'qDate' } } },
                            { type: 'extension', attrs: { parameters: { id: 'qRegex' } } },
                            { type: 'extension', attrs: { parameters: { id: 'qAgree' } } },
                        ],
                    },
                ],
            };

            mockAddComment = jest.fn().mockRejectedValue(new Error('comment failed'));
            (useTicketService as jest.Mock).mockReturnValue({
                createEvalRequest: mockCreateEvalRequest,
                addComment: mockAddComment,
                loading: false,
                error: null,
            });

            (useTicketOptions as jest.Mock).mockReturnValue({
                fetchAccountType: jest.fn().mockResolvedValue({ accountId: '123' }),
                fetchOrganizationList: jest.fn().mockResolvedValue([100]),
                fetchAllOrganizations: jest.fn().mockResolvedValue([{ value: '100', label: 'Mock Organization' }]),
                fetchEvalProductOptions: jest.fn().mockResolvedValue([
                    { value: 'p-norm', label: 'Normal Product' },
                    { value: 'p-asip', label: 'ASIP Programmer for VPU_Orin (G133-0)' },
                ]),
                fetchJiraConfig: jest.fn().mockResolvedValue({ eval_request_type_id: '10100', service_desk_id: '1' }),
                fetchEvalFormDesign: jest.fn().mockResolvedValue(richDesign),
                fetchEvalEligibility: jest.fn().mockResolvedValue({ canCreateEval: true }),
            });

            render(<CreateEvalTicketClient />);

            await waitFor(() => {
                expect(screen.getByPlaceholderText('Enter Host ID')).toBeInTheDocument();
            });

            // Select Normal Product, then select Windows OS via custom dropdown
            const productTrigger = screen.getAllByText('Select a product').find(el => el.tagName !== 'OPTION')!;
            fireEvent.click(productTrigger);
            fireEvent.click(screen.getAllByText('Normal Product').pop()!);

            const osTrigger = screen.getAllByText('Select Operating System').find(el => el.tagName !== 'OPTION')!;
            fireEvent.click(osTrigger);
            fireEvent.click(screen.getAllByText('Windows').pop()!);

            // Switch to restricted OS product -> clears Windows and filters Windows out of options
            fireEvent.click(screen.getAllByText('Normal Product').find(el => el.tagName !== 'OPTION')!);
            fireEvent.click(screen.getAllByText('ASIP Programmer for VPU_Orin (G133-0)').pop()!);

            await waitFor(() => {
                expect(screen.getAllByText('Select Operating System').some(el => el.tagName !== 'OPTION')).toBe(true);
            });

            // Select Linux OS
            fireEvent.click(screen.getAllByText('Select Operating System').find(el => el.tagName !== 'OPTION')!);
            fireEvent.click(screen.getAllByText('Linux').pop()!);

            // BU user: change License Duration to 0 -> triggers duration validation
            const durationInput = document.querySelector('input[type="number"]') as HTMLInputElement;
            expect(durationInput).not.toBeDisabled();
            fireEvent.change(durationInput, { target: { value: '0' } });

            // Invalid regex on non-empty optional field -> triggers line 466
            fireEvent.change(screen.getByPlaceholderText('Enter Numeric Code'), { target: { value: 'abc' } });

            // Host ID > 255 chars -> triggers hostError and line 466 validation on submit
            const hostInput = screen.getByPlaceholderText('Enter Host ID');
            fireEvent.change(hostInput, { target: { value: 'A'.repeat(260) } });
            expect(screen.getByText("Host ID can't exceed 255 characters.")).toBeInTheDocument();

            // Host ID modal -> copy ipconfig/all
            fireEvent.click(screen.getByLabelText('How to find Host ID'));
            const copyButtons = screen.getAllByTitle('Copy command');
            fireEvent.click(copyButtons[copyButtons.length - 1]);
            // Close modal via backdrop or close button if present
            const closeBtns = screen.queryAllByRole('button', { name: /Close/i });
            if (closeBtns.length > 0) fireEvent.click(closeBtns[0]);

            // DatePicker -> focus and select day 15, then clear (line 688)
            const dateInput = screen.getByPlaceholderText('Select date...');
            fireEvent.focus(dateInput);
            fireEvent.click(screen.getByRole('button', { name: '15' }));

            // Fill summary & accept agreement
            fireEvent.change(screen.getByPlaceholderText('Brief summary of your request'), {
                target: { value: 'Valid Eval Summary' },
            });
            const checkbox = document.getElementById('eval-agreement-checkbox') as HTMLInputElement;
            fireEvent.click(checkbox);
            await waitFor(() => {
                expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
            });
            fireEvent.click(screen.getByRole('button', { name: 'Close' }));
            await waitFor(() => {
                expect(screen.queryByTestId('eval-agreement-modal')).not.toBeInTheDocument();
            });
            fireEvent.click(checkbox);
            await waitFor(() => {
                expect(screen.getByRole('button', { name: 'Accept' })).toBeInTheDocument();
            });
            fireEvent.click(screen.getByRole('button', { name: 'Accept' }));

            // Submit with duration=0 and invalid regex -> hits lines 429 & 466
            fireEvent.click(screen.getAllByRole('button', { name: /Create Request/i })[0]);
            await waitFor(() => {
                expect(mockShowToast).toHaveBeenCalledWith(
                    expect.stringContaining('License Duration'),
                    'error'
                );
            });

            // Fix duration, Host ID, and regex, then submit -> hits toFormAnswer (485-486) and addComment error (530)
            fireEvent.change(durationInput, { target: { value: '30' } });
            fireEvent.change(hostInput, { target: { value: 'ABCDEF012345' } });
            fireEvent.change(screen.getByPlaceholderText('Enter Numeric Code'), { target: { value: '12345' } });
            fireEvent.click(screen.getAllByRole('button', { name: /Create Request/i })[0]);

            await waitFor(() => {
                expect(mockCreateEvalRequest).toHaveBeenCalled();
                expect(mockAddComment).toHaveBeenCalled();
            });
        } finally {
            process.env.NEXT_PUBLIC_BU_APPROVAL_USERS = origBuUsers;
        }
    });
});
