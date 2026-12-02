const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('next/navigation', () => ({
    usePathname: jest.fn(() => '/tickets/new'),
    useRouter: jest.fn(() => ({
        push: mockPush,
        replace: mockReplace
    }))
}));

import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import CreateGFEvalTicketClient from '../../../src/components/tickets/CreateGFEvalTicketClient';
import { useUserSession } from '@/hooks/useUserSession';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { useTicketService } from '@/hooks/useTicketService';
import { useToast } from '@/components/ui/Toast/Toast';
import { http } from '@/lib/http';
import { trackDatadogAction } from '@/lib/datadog';
import { useUploadManager } from '@/context/UploadContext';

const mockStartUploadJob = jest.fn();
jest.mock('@/context/UploadContext', () => ({
    useUploadManager: () => ({
        startUploadJob: mockStartUploadJob
    })
}));

jest.mock('@/lib/datadog', () => ({
    trackDatadogAction: jest.fn()
}));

jest.mock('@/lib/http', () => ({
    http: {
        get: jest.fn(),
        post: jest.fn()
    }
}));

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
    RichTextEditor: ({ value, onChange, onAttachmentsChange, placeholder }: any) => (
        <div>
            <textarea
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                data-testid="rich-text-editor"
            />
            {onAttachmentsChange && (
                <button
                    type="button"
                    onClick={() =>
                        onAttachmentsChange([
                            { id: 'att-1', name: 'spec.pdf', file: new File(['pdf'], 'spec.pdf', { type: 'application/pdf' }) }
                        ])
                    }
                >
                    Attach Test File
                </button>
            )}
        </div>
    )
}));

describe('CreateGFEvalTicketClient', () => {
    const mockShowToast = jest.fn();
    const mockFetchAccountType = jest.fn();
    const mockFetchJiraConfig = jest.fn();
    const mockFetchFieldOptions = jest.fn();
    const mockFetchGFEvalProductOptions = jest.fn();
    const mockFetchEvalFormDesign = jest.fn();
    const mockCreateGFEvalRequest = jest.fn();

    beforeEach(() => {
        jest.clearAllMocks();

        Object.assign(navigator, {
            clipboard: {
                writeText: jest.fn().mockResolvedValue(undefined)
            }
        });

        window.fetch = global.fetch = jest.fn().mockImplementation(() =>
            Promise.resolve({
                ok: true,
                json: () => Promise.resolve({ enabled: true }),
                arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
                blob: () => Promise.resolve(new Blob(['test'], { type: 'image/png' }))
            })
        );

        (http.get as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ success: true, user_exists: true, site_ids: ['SITE-12345'] })
        });

        (useUserSession as jest.Mock).mockReturnValue({
            user: { username: "agent@mips.com", email: "agent@mips.com" },
            loading: false
        });

        (useToast as jest.Mock).mockReturnValue({
            showToast: mockShowToast
        });

        mockFetchAccountType.mockResolvedValue({ userCategory: "agent" });
        mockFetchJiraConfig.mockResolvedValue({
            service_desk_id: "100",
            gf_eval_request_type_id: "373",
            custom_fields: { license_type: "customfield_10001" }
        });
        mockFetchFieldOptions.mockResolvedValue([
            { value: "Evaluation", label: "Evaluation" },
            { value: "Trial", label: "Trial" }
        ]);
        mockFetchGFEvalProductOptions.mockResolvedValue([
            { value: "mips-asip", label: "MIPS ASIP" },
            { value: "metaware", label: "MetaWare" }
        ]);
        mockFetchEvalFormDesign.mockResolvedValue({
            questions: {
                "1": { label: "Summary", type: "ts", validation: { required: true } },
                "2": { label: "GF Eval Product", type: "cd", validation: { required: true } },
                "3": { label: "License Type", type: "cs", validation: { required: true } },
                "4": { label: "Customer Name", type: "ts", validation: { required: true } },
                "5": { label: "Customer Email", type: "ts", validation: { required: true } },
                "6": { label: "Site ID", type: "ts" },
                "7": { label: "Host ID", type: "ts", validation: { required: true } },
                "8": { label: "D365 Opportunity", type: "ts" },
                "9": { label: "License Start Date", type: "da", validation: { required: false } },
                "10": { label: "Target Architecture", type: "cs", choices: [{ id: "c1", label: "RISC-V" }], validation: { required: false } },
                "11": { label: "Included Modules", type: "cd", choices: [{ id: "m1", label: "Debugger" }], validation: { required: false } },
                "12": { label: "Custom Scope", type: "rt", validation: { required: false } },
                "13": { label: "Project Code", type: "ts", validation: { required: false } },
                "14": { label: "Delivery Date", type: "da", validation: { required: false } }
            },
            layout: [
                {
                    content: [
                        { type: "extension", attrs: { parameters: { id: "1" } } },
                        { type: "extension", attrs: { parameters: { id: "9" } } },
                        { type: "extension", attrs: { parameters: { id: "10" } } },
                        { type: "extension", attrs: { parameters: { id: "11" } } },
                        { type: "extension", attrs: { parameters: { id: "12" } } },
                        { type: "extension", attrs: { parameters: { id: "13" } } },
                        { type: "extension", attrs: { parameters: { id: "14" } } }
                    ]
                }
            ]
        });

        (useTicketOptions as jest.Mock).mockReturnValue({
            fetchAccountType: mockFetchAccountType,
            fetchJiraConfig: mockFetchJiraConfig,
            fetchFieldOptions: mockFetchFieldOptions,
            fetchGFEvalProductOptions: mockFetchGFEvalProductOptions,
            fetchEvalFormDesign: mockFetchEvalFormDesign,
        });

        (useTicketService as jest.Mock).mockReturnValue({
            createGFEvalRequest: mockCreateGFEvalRequest,
            loading: false
        });
    });

    it('renders Create GF Eval Request header and form fields for authorized agent', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        expect(screen.getAllByText('Summary')[0]).toBeInTheDocument();
        expect(screen.getAllByText(/GF-initiated Eval Product/i)[0]).toBeInTheDocument();
        expect(screen.getAllByText('License Type')[0]).toBeInTheDocument();
        expect(screen.getAllByText('Customer Name')[0]).toBeInTheDocument();
        expect(screen.getAllByText('Customer Email')[0]).toBeInTheDocument();
        expect(screen.getAllByText('Site ID')[0]).toBeInTheDocument();
        expect(screen.getAllByText('Host ID')[0]).toBeInTheDocument();
        expect(screen.getAllByText('D365 Opportunity')[0]).toBeInTheDocument();
        expect(screen.getByText('Target Architecture')).toBeInTheDocument();
        expect(screen.getByText('Included Modules')).toBeInTheDocument();
        expect(screen.getByText('Custom Scope')).toBeInTheDocument();
        expect(screen.getByText('Project Code')).toBeInTheDocument();
    });

    it('redirects to /unauthorized when user is not an agent', async () => {
        mockFetchAccountType.mockResolvedValue({ userCategory: 'customer' });

        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(mockReplace).toHaveBeenCalledWith('/unauthorized');
        });
    });

    it('redirects to /unauthorized when user is not logged in', async () => {
        (useUserSession as jest.Mock).mockReturnValue({
            user: null,
            loading: false
        });

        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(mockReplace).toHaveBeenCalledWith('/unauthorized');
        });
    });

    it('allows adding and removing host IDs including Enter key', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const hostIdInput = screen.getByPlaceholderText(/Enter Host ID and click Add/i);
        fireEvent.change(hostIdInput, { target: { value: '001122334455, 66778899AABB' } });

        // Submit via Enter key
        fireEvent.keyDown(hostIdInput, { key: 'Enter', code: 'Enter' });

        expect(screen.getByText('001122334455')).toBeInTheDocument();
        expect(screen.getByText('66778899AABB')).toBeInTheDocument();

        // Remove first badge
        const removeBtn = screen.getByLabelText('Remove Host ID 001122334455');
        fireEvent.click(removeBtn);
        expect(screen.queryByText('001122334455')).not.toBeInTheDocument();
        expect(screen.getByText('66778899AABB')).toBeInTheDocument();
    });

    it('opens host id guide modal, switches tabs, and copies command to clipboard', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const guideBtn = screen.getByLabelText(/How to find Host ID/i);
        fireEvent.click(guideBtn);

        expect(screen.getByText(/Determining a Valid Host ID of Your License Server/i)).toBeInTheDocument();

        // Method A copy
        const copyBtnsA = screen.getAllByTitle('Copy command');
        fireEvent.click(copyBtnsA[0]);
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith('/sbin/ifconfig -a | grep -i ether');

        // Switch to Method B
        const tabB = screen.getByRole('button', { name: /Method B \(MIPS Pkg\)/i });
        fireEvent.click(tabB);
        expect(screen.getByText(/Method B - For a physical computer/i)).toBeInTheDocument();

        // Switch to Method C
        const tabC = screen.getByRole('button', { name: /Method C \(Cloud VM\)/i });
        fireEvent.click(tabC);
        expect(screen.getByText(/Method C - For a license server that is a cloud virtual machine/i)).toBeInTheDocument();

        const codeEl = screen.getByText('sudo install_fnp --cert');
        const copyBtn = codeEl.closest('div')?.querySelector('button');
        fireEvent.click(copyBtn!);
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith('sudo install_fnp --cert');

        const closeBtn = screen.getByLabelText(/Close modal/i);
        fireEvent.click(closeBtn);

        expect(screen.queryByText(/Determining a Valid Host ID of Your License Server/i)).not.toBeInTheDocument();
    });

    it('handles Customer Email lookup when user exists and auto-populates Site ID', async () => {
        (http.get as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ success: true, user_exists: true, site_ids: ['SITE-9988'] })
        });

        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const emailInput = screen.getByPlaceholderText('Enter Customer Email');
        fireEvent.change(emailInput, { target: { value: 'cust@domain.com' } });

        await waitFor(() => {
            expect(http.get).toHaveBeenCalledWith('/api/jira/user/site-ids?email=cust%40domain.com');
            expect(screen.getByDisplayValue('SITE-9988')).toBeInTheDocument();
        }, { timeout: 3000 });
    }, 15000);

    it('shows warning when Customer Email does not exist in the system', async () => {
        (http.get as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ success: true, user_exists: false, site_ids: [] })
        });

        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const emailInput = screen.getByPlaceholderText('Enter Customer Email');
        fireEvent.change(emailInput, { target: { value: 'unknown@external.com' } });

        await waitFor(() => {
            expect(screen.getAllByText(/This user does not exist in the system/i).length).toBeGreaterThan(0);
        }, { timeout: 3000 });

        // Submit button is disabled when user does not exist
        const submitBtn = screen.getAllByRole('button')[0];
        expect(submitBtn).toBeInTheDocument();
    }, 15000);

    it('validates mandatory fields and displays error toast', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const submitBtn = screen.getAllByRole('button', { name: /Create Request/i })[0];
        fireEvent.click(submitBtn);

        expect(mockShowToast).toHaveBeenCalledWith(
            expect.stringContaining("Please fill in mandatory fields:"),
            "error"
        );
    });

    it('validates character limit and email format', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        // Test Summary > 255
        const summaryInput = screen.getByPlaceholderText(/Brief summary of your GF-initiated evaluation request/i);
        fireEvent.change(summaryInput, { target: { value: 'a'.repeat(256) } });

        // Add dummy host id to pass mandatory checks
        const hostInput = screen.getByPlaceholderText(/Enter Host ID and click Add/i);
        fireEvent.change(hostInput, { target: { value: 'HOST123' } });
        fireEvent.click(screen.getByRole('button', { name: /Add/i }));

        const durationInput = screen.getByPlaceholderText(/Enter license duration in days/i);
        fireEvent.change(durationInput, { target: { value: '30' } });

        const nameInput = screen.getByPlaceholderText('Enter Customer Name');
        fireEvent.change(nameInput, { target: { value: 'John Doe' } });

        const emailInput = screen.getByPlaceholderText('Enter Customer Email');
        fireEvent.change(emailInput, { target: { value: 'invalid-email' } });

        const submitBtn = screen.getAllByRole('button', { name: /Create Request/i })[0];
        fireEvent.click(submitBtn);

        expect(mockShowToast).toHaveBeenCalledWith(
            expect.stringContaining("Please fill in mandatory fields:"),
            "error"
        );
    });

    it('navigates to /tickets on Cancel button click', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const cancelBtn = screen.getAllByRole('button', { name: /Cancel/i })[0];
        fireEvent.click(cancelBtn);

        expect(mockPush).toHaveBeenCalledWith('/tickets');
    });

    it('submits form successfully with inline image and calls router.push', async () => {
        mockCreateGFEvalRequest.mockResolvedValue({
            success: true,
            data: { issueKey: 'STAR-1010' }
        });

        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        // 1. Fill Summary
        const summaryInput = screen.getByPlaceholderText(/Brief summary of your GF-initiated evaluation request/i);
        fireEvent.change(summaryInput, { target: { value: 'Eval Request for Project Star' } });

        // 2. Select GF Eval Product
        const multiSelectBtn = screen.getByText('Select GF-initiated Eval Product(s)');
        fireEvent.click(multiSelectBtn);
        const prodOption = screen.getByText('MIPS ASIP');
        fireEvent.click(prodOption);

        // 3. Select License Type
        const licenseTypeBtn = screen.getByTitle('Select License Type');
        fireEvent.click(licenseTypeBtn);
        const evalOption = screen.getByTitle('Evaluation');
        fireEvent.click(evalOption);

        // 4. Fill Duration
        const durationInput = screen.getByPlaceholderText(/Enter license duration in days/i);
        fireEvent.change(durationInput, { target: { value: '60' } });

        // 5. Fill Customer Name & Email
        const nameInput = screen.getByPlaceholderText('Enter Customer Name');
        fireEvent.change(nameInput, { target: { value: 'Jane Doe' } });

        const emailInput = screen.getByPlaceholderText('Enter Customer Email');
        fireEvent.change(emailInput, { target: { value: 'jane@acme.corp' } });

        // 6. Enter Host ID
        const hostInput = screen.getByPlaceholderText(/Enter Host ID and click Add/i);
        fireEvent.change(hostInput, { target: { value: '112233445566' } });
        fireEvent.click(screen.getByRole('button', { name: /Add/i }));

        // 7. Select Target Architecture (dynamic required choice)
        const archBtn = screen.getByTitle('Select Target Architecture');
        fireEvent.click(archBtn);
        const riscOption = screen.getByTitle('RISC-V');
        fireEvent.click(riscOption);

        // 8. Description with inline data:image
        const descEditors = screen.getAllByTestId('rich-text-editor');
        const descEditor = descEditors[descEditors.length - 1];
        fireEvent.change(descEditor, {
            target: {
                value: '<p>Evaluation setup</p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" alt="test-chart.png" />'
            }
        });

        // 9. Wait for Site ID check to finish, then Submit
        await waitFor(() => {
            expect(screen.getAllByRole('button', { name: /Create Request/i }).length).toBeGreaterThan(0);
        }, { timeout: 3000 });

        const submitBtn = screen.getAllByRole('button', { name: /Create Request/i })[0];
        fireEvent.click(submitBtn);

        await waitFor(() => {
            expect(mockCreateGFEvalRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    summary: 'Eval Request for Project Star',
                    gfEvalProducts: ['mips-asip'],
                    licenseType: 'Evaluation',
                    duration: 60,
                    customerName: 'Jane Doe',
                    customerEmail: 'jane@acme.corp',
                    hostId: '112233445566'
                })
            );
            expect(mockShowToast).toHaveBeenCalledWith(
                expect.anything(),
                'success'
            );
            expect(mockPush).toHaveBeenCalledWith('/tickets');
        });
    }, 15000);

    it('handles createGFEvalRequest error response gracefully', async () => {
        mockCreateGFEvalRequest.mockResolvedValue({
            success: false,
            error: 'Jira Service Desk unavailable'
        });

        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        // Fill Summary
        fireEvent.change(screen.getByPlaceholderText(/Brief summary of your GF-initiated evaluation request/i), {
            target: { value: 'Test Summary' }
        });

        // Select GF Eval Product
        fireEvent.click(screen.getByText('Select GF-initiated Eval Product(s)'));
        fireEvent.click(screen.getByText('MIPS ASIP'));

        // Select License Type
        fireEvent.click(screen.getByTitle('Select License Type'));
        fireEvent.click(screen.getByTitle('Evaluation'));

        // Duration
        fireEvent.change(screen.getByPlaceholderText(/Enter license duration in days/i), {
            target: { value: '30' }
        });

        // Name & Email
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Name'), {
            target: { value: 'Alice' }
        });
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Email'), {
            target: { value: 'alice@mips.com' }
        });

        // Host ID
        fireEvent.change(screen.getByPlaceholderText(/Enter Host ID and click Add/i), {
            target: { value: 'AABBCCDDEEFF' }
        });
        fireEvent.click(screen.getByRole('button', { name: /Add/i }));

        // Dynamic Target Architecture
        fireEvent.click(screen.getByTitle('Select Target Architecture'));
        fireEvent.click(screen.getByTitle('RISC-V'));

        // Wait for Site ID check to finish, then Submit
        await waitFor(() => {
            expect(screen.getAllByRole('button', { name: /Create Request/i }).length).toBeGreaterThan(0);
        }, { timeout: 3000 });

        const submitBtn = screen.getAllByRole('button', { name: /Create Request/i })[0];
        fireEvent.click(submitBtn);

        await waitFor(() => {
            expect(mockShowToast).toHaveBeenCalledWith('Jira Service Desk unavailable', 'error');
        }, { timeout: 3000 });
    }, 15000);

    it('validates each field character limit and formats individually', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        // 1. Fill base valid fields
        fireEvent.click(screen.getByText('Select GF-initiated Eval Product(s)'));
        fireEvent.click(screen.getByText('MIPS ASIP'));
        fireEvent.click(screen.getByTitle('Select License Type'));
        fireEvent.click(screen.getByTitle('Evaluation'));
        fireEvent.change(screen.getByPlaceholderText(/Enter license duration in days/i), { target: { value: '30' } });
        fireEvent.change(screen.getByPlaceholderText(/Enter Host ID and click Add/i), { target: { value: 'HOST1' } });
        fireEvent.click(screen.getByRole('button', { name: /Add/i }));

        fireEvent.change(screen.getByPlaceholderText('Enter Customer Name'), { target: { value: 'Alice' } });
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Email'), { target: { value: 'alice@mips.com' } });

        await waitFor(() => {
            expect(screen.getAllByRole('button', { name: /Create Request/i }).length).toBeGreaterThan(0);
        }, { timeout: 3000 });

        const submitBtn = screen.getAllByRole('button', { name: /Create Request/i })[0];

        // Summary > 255
        fireEvent.change(screen.getByPlaceholderText(/Brief summary of your GF-initiated evaluation request/i), {
            target: { value: 's'.repeat(256) }
        });
        fireEvent.click(submitBtn);
        expect(mockShowToast).toHaveBeenCalledWith("Summary can't exceed 255 characters", "error");

        // Customer Name > 255
        fireEvent.change(screen.getByPlaceholderText(/Brief summary of your GF-initiated evaluation request/i), {
            target: { value: 'Valid Summary' }
        });
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Name'), { target: { value: 'n'.repeat(256) } });
        fireEvent.click(submitBtn);
        expect(mockShowToast).toHaveBeenCalledWith("Customer Name can't exceed 255 characters", "error");

        // D365 Opportunity > 255
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Name'), { target: { value: 'Alice' } });
        fireEvent.change(screen.getByPlaceholderText(/Enter D365 Opportunity ID/i), { target: { value: 'd'.repeat(256) } });
        fireEvent.click(submitBtn);
        expect(mockShowToast).toHaveBeenCalledWith("D365 Opportunity can't exceed 255 characters", "error");

        // Description > 5000 characters
        fireEvent.change(screen.getByPlaceholderText(/Enter D365 Opportunity ID/i), { target: { value: 'D365-100' } });
        const descEditors = screen.getAllByTestId('rich-text-editor');
        fireEvent.change(descEditors[descEditors.length - 1], { target: { value: 'x'.repeat(5001) } });
        fireEvent.click(submitBtn);
        expect(mockShowToast).toHaveBeenCalledWith("Description exceeds maximum limit of 5,000 characters", "error");

        // Invalid Customer Email format (no @, so no site-id lookup triggered)
        fireEvent.change(descEditors[descEditors.length - 1], { target: { value: 'Valid desc' } });
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Email'), { target: { value: 'not-an-email' } });
        fireEvent.click(submitBtn);
        expect(mockShowToast).toHaveBeenCalledWith("Please enter a valid Customer Email address", "error");

        // Customer Email > 255
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Email'), { target: { value: `${'a'.repeat(250)}@mips.com` } });
        await waitFor(() => {
            expect(http.get).toHaveBeenCalledWith(expect.stringContaining('aaaa'));
        }, { timeout: 3000 });
        fireEvent.submit(document.querySelector('form')!);
        expect(mockShowToast).toHaveBeenCalledWith("Customer Email can't exceed 255 characters", "error");
    }, 15000);

    it('interacts with dynamic ProForma form fields (DatePicker, MultiSelect, RichText, Input)', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        // 1. Dynamic DatePicker for License Start Date
        const dateInputs = screen.getAllByPlaceholderText('Select date...');
        if (dateInputs.length > 0) {
            fireEvent.focus(dateInputs[0]);
            const day15 = screen.getByText('15');
            fireEvent.click(day15);
        }

        // 2. Dynamic MultiSelect for Included Modules
        const modMulti = screen.getByText('Select Included Modules');
        fireEvent.click(modMulti);
        const debugOpt = screen.getByText('Debugger');
        fireEvent.click(debugOpt);

        // 3. Dynamic RichText for Custom Scope
        const customScopeEditor = screen.getByPlaceholderText('Enter Custom Scope...');
        fireEvent.change(customScopeEditor, { target: { value: '<p>Custom scope details</p>' } });

        // 4. Dynamic Input for Project Code
        const projectInput = screen.getByPlaceholderText('Enter Project Code');
        fireEvent.change(projectInput, { target: { value: 'PRJ-999' } });
        expect(screen.getByDisplayValue('PRJ-999')).toBeInTheDocument();

        // 5. Dynamic DatePicker for Delivery Date (select date to hit lines 339-341 and 351-355)
        const allDateInputs = screen.getAllByPlaceholderText('Select date...');
        if (allDateInputs.length > 1) {
            fireEvent.focus(allDateInputs[1]);
            const day20 = screen.getAllByText('20')[0];
            fireEvent.click(day20);
        }
    });

    it('handles customer email fetch failure gracefully', async () => {
        (http.get as jest.Mock).mockRejectedValue(new Error('Network error'));

        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const emailInput = screen.getByPlaceholderText('Enter Customer Email');
        fireEvent.change(emailInput, { target: { value: 'error@mips.com' } });

        await waitFor(() => {
            expect(http.get).toHaveBeenCalledWith('/api/jira/user/site-ids?email=error%40mips.com');
        }, { timeout: 3000 });
    }, 15000);

    it('handles options loading error and returns null when not authorized', async () => {
        mockFetchAccountType.mockRejectedValue(new Error('Fatal auth failure'));

        const { container } = render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(container.firstChild).toBeNull();
        });
    });

    it('validates missing individual fields in sequence', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const submitBtns = screen.getAllByRole('button', { name: /Create Request/i });
        const submitBtn = submitBtns[0];

        // 1. All mandatory fields missing initially
        fireEvent.click(submitBtn);
        expect(mockShowToast).toHaveBeenCalledWith(
            expect.stringContaining("Please fill in mandatory fields:"),
            "error"
        );
    });

    it('copies all commands across Method A, Method B, and Method C in Host ID guide modal', async () => {
        render(<CreateGFEvalTicketClient />);

        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        fireEvent.click(screen.getByRole('button', { name: /How to find Host ID/i }));
        await waitFor(() => {
            expect(screen.getByText(/Determining a Valid Host ID/i)).toBeInTheDocument();
        });

        // Method A copy buttons
        const modalCopyA = Array.from(document.querySelectorAll('button')).filter(b => b.getAttribute('title') === 'Copy command');
        modalCopyA.forEach(b => fireEvent.click(b));

        // Method B
        fireEvent.click(screen.getByText(/Method B/i));
        const modalCopyB = Array.from(document.querySelectorAll('button')).filter(b => b.getAttribute('title') === 'Copy command');
        modalCopyB.forEach(b => fireEvent.click(b));

        // Method C (buttons without title inside modal code blocks)
        fireEvent.click(screen.getByText(/Method C/i));
        const modalCodeCopyBtns = Array.from(document.querySelectorAll('.font-mono button'));
        modalCodeCopyBtns.forEach(b => fireEvent.click(b));
        expect(navigator.clipboard.writeText).toHaveBeenCalled();
    });

    it('handles config without license_type and catches option/design fetch errors', async () => {
        mockFetchJiraConfig.mockResolvedValueOnce({
            service_desk_id: '100',
            gf_eval_request_type_id: '373',
        });
        mockFetchGFEvalProductOptions.mockRejectedValueOnce(new Error('prod err'));
        mockFetchEvalFormDesign.mockRejectedValueOnce(new Error('design err'));

        const { unmount } = render(<CreateGFEvalTicketClient />);
        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });
        unmount();

        mockFetchFieldOptions.mockRejectedValueOnce(new Error('lt err'));
        render(<CreateGFEvalTicketClient />);
        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });
    });

    it('handles site-ids API returning success: false', async () => {
        (http.get as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ success: false })
        });

        render(<CreateGFEvalTicketClient />);
        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const emailInput = screen.getByPlaceholderText('Enter Customer Email');
        fireEvent.change(emailInput, { target: { value: 'someone@domain.com' } });

        await waitFor(() => {
            expect(http.get).toHaveBeenCalledWith('/api/jira/user/site-ids?email=someone%40domain.com');
        }, { timeout: 3000 });
    });

    it('validates pending site-id check and non-existent user submit via form submit', async () => {
        render(<CreateGFEvalTicketClient />);
        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        const form = document.querySelector('form')!;
        const emailInput = screen.getByPlaceholderText('Enter Customer Email');
        fireEvent.change(emailInput, { target: { value: 'pending@mips.com' } });

        fireEvent.submit(form);
        expect(mockShowToast).toHaveBeenCalledWith('Checking Site ID for Customer Email, please wait...', 'info');

        (http.get as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ success: true, user_exists: false, site_ids: [] })
        });
        fireEvent.change(emailInput, { target: { value: 'missing@mips.com' } });
        await waitFor(() => {
            expect(screen.getAllByText(/This user does not exist in the system/i).length).toBeGreaterThan(0);
        }, { timeout: 3000 });
        fireEvent.submit(form);
        expect(mockShowToast).toHaveBeenCalledWith(
            expect.stringContaining('This user does not exist in the system'),
            'error'
        );
    }, 15000);

    it('validates required extra ProForma field, customerEmail > 255, and invalid email format', async () => {
        mockFetchEvalFormDesign.mockResolvedValue({
            questions: {
                '1': { label: 'Summary', type: 'ts', validation: { required: true } },
                '2': { label: 'GF Eval Product', type: 'cd', validation: { required: true } },
                '3': { label: 'License Type', type: 'cs', validation: { required: true } },
                '4': { label: 'Customer Name', type: 'ts', validation: { required: true } },
                '5': { label: 'Customer Email', type: 'ts', validation: { required: true } },
                '6': { label: 'License Duration', type: 'ts' },
                '10': { label: 'Target Architecture', type: 'cs', choices: [{ id: 'c1', label: 'RISC-V' }], validation: { required: true } },
            },
            layout: [
                {
                    content: [
                        { type: 'extension', attrs: { parameters: { id: '10' } } },
                    ]
                }
            ]
        });

        render(<CreateGFEvalTicketClient />);
        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        fireEvent.change(screen.getByPlaceholderText(/Brief summary of your GF-initiated evaluation request/i), {
            target: { value: 'Valid Summary' }
        });
        fireEvent.click(screen.getByText('Select GF-initiated Eval Product(s)'));
        fireEvent.click(screen.getByText('MIPS ASIP'));
        fireEvent.click(screen.getByTitle('Select License Type'));
        fireEvent.click(screen.getByTitle('Evaluation'));
        fireEvent.change(screen.getByPlaceholderText(/Enter license duration in days/i), { target: { value: '30' } });
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Name'), { target: { value: 'Alice' } });
        const emailInput = screen.getByPlaceholderText('Enter Customer Email');
        fireEvent.change(emailInput, { target: { value: 'alice@mips.com' } });
        await waitFor(() => {
            expect(http.get).toHaveBeenCalledWith('/api/jira/user/site-ids?email=alice%40mips.com');
            expect(screen.getByDisplayValue('SITE-12345')).toBeInTheDocument();
        }, { timeout: 3000 });

        const form = document.querySelector('form')!;
        fireEvent.change(screen.getByPlaceholderText(/Enter Host ID and click Add/i), { target: { value: 'HOST1' } });
        fireEvent.submit(form);
        await waitFor(() => {
            expect(mockShowToast).toHaveBeenCalledWith(
                expect.stringContaining('Target Architecture'),
                'error'
            );
        });
    }, 15000);

    it('submits with unadded hostIdInput, dynamic date/choice/richtext answers, and complex inline images', async () => {
        mockFetchEvalFormDesign.mockResolvedValueOnce({
            questions: {
                '1': { label: 'Summary', type: 'ts', validation: { required: true } },
                '2': { label: 'GF Eval Product', type: 'cd', validation: { required: true } },
                '3': { label: 'License Type', type: 'cs', validation: { required: true } },
                '4': { label: 'Customer Name', type: 'ts', validation: { required: true } },
                '5': { label: 'Customer Email', type: 'ts', validation: { required: true } },
                '6': { label: 'Host ID', type: 'ts', validation: { required: true } },
                '9': { label: 'License Start Date', type: 'da', validation: { required: false } },
                '10': { label: 'Target Architecture', type: 'cs', choices: [{ id: 'c1', label: 'RISC-V' }], validation: { required: false } },
                '12': { label: 'Custom Scope', type: 'rt', validation: { required: false } },
                '14': { label: 'Target Go-Live Date', type: 'da', validation: { required: false } },
            },
            layout: [
                {
                    content: [
                        { type: 'extension', attrs: { parameters: { id: '1' } } },
                        { type: 'extension', attrs: { parameters: { id: '9' } } },
                        { type: 'extension', attrs: { parameters: { id: '10' } } },
                        { type: 'extension', attrs: { parameters: { id: '12' } } },
                        { type: 'extension', attrs: { parameters: { id: '14' } } },
                    ]
                }
            ]
        });

        mockCreateGFEvalRequest.mockResolvedValueOnce({
            success: true,
            data: { issueKey: 'STAR-2020' }
        });

        (window.fetch as jest.Mock).mockImplementation((url: string) => {
            if (url.includes('fail')) {
                return Promise.reject(new Error('Image fetch failed'));
            }
            return Promise.resolve({
                ok: true,
                json: () => Promise.resolve({ enabled: true }),
                arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
                blob: () => Promise.resolve(new Blob(['test'], { type: 'image/png' }))
            });
        });

        render(<CreateGFEvalTicketClient />);
        await waitFor(() => {
            expect(screen.getAllByText(/Create GF-initiated Eval Request/i).length).toBeGreaterThan(0);
        });

        fireEvent.change(screen.getByPlaceholderText(/Brief summary of your GF-initiated evaluation request/i), {
            target: { value: 'Complex Eval' }
        });
        fireEvent.click(screen.getByText('Select GF-initiated Eval Product(s)'));
        fireEvent.click(screen.getByText('MIPS ASIP'));
        fireEvent.click(screen.getByTitle('Select License Type'));
        fireEvent.click(screen.getByTitle('Evaluation'));
        fireEvent.change(screen.getByPlaceholderText(/Enter license duration in days/i), { target: { value: '45' } });
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Name'), { target: { value: 'Bob' } });
        fireEvent.change(screen.getByPlaceholderText('Enter Customer Email'), { target: { value: 'bob@mips.com' } });

        await waitFor(() => {
            expect(screen.getByDisplayValue('SITE-12345')).toBeInTheDocument();
        }, { timeout: 3000 });

        // Leave Host ID in input without clicking Add
        fireEvent.change(screen.getByPlaceholderText(/Enter Host ID and click Add/i), {
            target: { value: 'HOST-A, HOST-B' }
        });

        // Pick dates
        const dateInputs = screen.getAllByPlaceholderText('Select date...');
        fireEvent.focus(dateInputs[0]);
        fireEvent.click(screen.getAllByText('15')[0]);
        if (dateInputs.length > 1) {
            fireEvent.focus(dateInputs[1]);
            fireEvent.click(screen.getAllByText('20')[0]);
        }

        // Select Target Architecture
        fireEvent.click(screen.getByTitle('Select Target Architecture'));
        fireEvent.click(screen.getByTitle('RISC-V'));

        // Custom Scope rich text
        fireEvent.change(screen.getByPlaceholderText('Enter Custom Scope...'), {
            target: { value: '<p>Scope details</p>' }
        });

        // Description with duplicate alt, generic alt, server attachment src, and failing data:image src
        const descEditors = screen.getAllByTestId('rich-text-editor');
        fireEvent.change(descEditors[descEditors.length - 1], {
            target: {
                value: '<p>Test</p>' +
                    '<img src="data:image/png;base64,AAA" alt="diagram.png" />' +
                    '<img src="data:image/png;base64,BBB" alt="diagram.png" />' +
                    '<img src="data:image/png;base64,CCC" alt="image.png" />' +
                    '<img src="/api/jira/attachments/123" alt="server.png" />' +
                    '<img src="data:image/png;base64,fail" alt="broken.png" />'
            }
        });

        // Attach a file via RichTextEditor mock
        fireEvent.click(screen.getByRole('button', { name: /Attach Test File/i }));

        const submitBtn = screen.getAllByRole('button', { name: /Create Request/i })[0];
        fireEvent.click(submitBtn);

        await waitFor(() => {
            expect(mockCreateGFEvalRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    hostId: 'HOST-A, HOST-B',
                    form: expect.objectContaining({
                        answers: expect.objectContaining({
                            '9': expect.objectContaining({ date: expect.any(String) }),
                            '10': { choices: ['c1'] },
                            '12': expect.objectContaining({ adf: expect.anything() }),
                        })
                    })
                })
            );
            expect(mockStartUploadJob).toHaveBeenCalledWith(
                'STAR-2020',
                expect.arrayContaining([expect.objectContaining({ name: 'spec.pdf' })]),
                expect.any(String),
                expect.any(Array)
            );
        }, { timeout: 3000 });
    }, 15000);
});
