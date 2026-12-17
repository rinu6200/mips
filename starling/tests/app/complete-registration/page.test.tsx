import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CompleteRegistrationPage from '@/app/complete-registration/page';
import { http } from '@/lib/http';
import { buildCiamLogoutUrl } from '@/lib/ciam';
import { clearSessionCache } from '@/hooks/useUserSession';
import { navigateTo } from '@/lib/registrationGate';

let mockReturnUrl: string | null = '/tickets?tab=open';

jest.mock('next/navigation', () => ({
  useSearchParams: () => ({ get: (key: string) => (key === 'returnUrl' ? mockReturnUrl : null) }),
}));

jest.mock('@/lib/http', () => ({
  http: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));

jest.mock('@/lib/ciam', () => ({
  buildCiamLogoutUrl: jest.fn(),
}));

jest.mock('@/lib/registrationGate', () => ({
  ...jest.requireActual('@/lib/registrationGate'),
  navigateTo: jest.fn(),
}));

jest.mock('@/hooks/useUserSession', () => ({
  clearSessionCache: jest.fn(),
}));

jest.mock('@/components/ui', () => {
  const actual = jest.requireActual('@/components/ui/Input/Input');
  return { Input: actual.Input, Logo: () => <div data-testid="logo" /> };
});

const mockGet = http.get as jest.Mock;
const mockPost = http.post as jest.Mock;
const mockDelete = http.delete as jest.Mock;
const mockLogoutUrl = buildCiamLogoutUrl as jest.Mock;
const mockNavigate = navigateTo as jest.Mock;

const PROFILE = {
  displayName: 'new',
  givenName: '',
  surname: '',
  jobTitle: '',
  companyName: '1234',
  streetAddress: '',
  city: '',
  state: '',
  postalCode: '',
  country: '',
};

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function registrationOk(overrides: Record<string, unknown> = {}) {
  return jsonResponse(200, { email: 'new@acme.com', profile: PROFILE, companyNameEditable: false, ...overrides });
}

function field(name: string): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!input) throw new Error(`No input named ${name}`);
  return input;
}

function fill(name: string, value: string) {
  fireEvent.change(field(name), { target: { value } });
}

async function fillValidForm() {
  await screen.findByText('Complete your registration');
  fill('displayName', 'Ada Lovelace');
  fill('givenName', 'Ada');
  fill('surname', 'Lovelace');
  fill('jobTitle', 'Engineer');
  fill('streetAddress', '1 Main St');
  fill('city', 'London');
  fill('state', 'LDN');
  fill('postalCode', 'N1');
  fill('country', 'United Kingdom');
}

describe('CompleteRegistrationPage', () => {
  beforeEach(() => {
    mockReturnUrl = '/tickets?tab=open';
    jest.clearAllMocks();
  });

  it('shows the details form pre-filled, without password fields', async () => {
    mockGet.mockResolvedValueOnce(registrationOk());

    render(<CompleteRegistrationPage />);

    await screen.findByText('Complete your registration');
    expect(screen.getByDisplayValue('new@acme.com')).toBeDisabled();
    expect(field('displayName').value).toBe('new');
    expect(field('companyName').value).toBe('1234');
    expect(field('companyName')).toHaveAttribute('readonly');
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('lets the user type Company Name when the admin did not set one', async () => {
    mockGet.mockResolvedValueOnce(registrationOk({ profile: { ...PROFILE, companyName: '' }, companyNameEditable: true }));

    render(<CompleteRegistrationPage />);

    await screen.findByText('Complete your registration');
    expect(field('companyName')).not.toHaveAttribute('readonly');
  });

  it('submits the details and continues to the page the user asked for', async () => {
    mockGet.mockResolvedValueOnce(registrationOk());
    mockPost.mockResolvedValueOnce(jsonResponse(200, { success: true }));

    render(<CompleteRegistrationPage />);
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: 'Complete Registration' }));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/tickets?tab=open'));
    expect(mockPost).toHaveBeenCalledWith('/api/auth/registration', {
      displayName: 'Ada Lovelace',
      givenName: 'Ada',
      surname: 'Lovelace',
      jobTitle: 'Engineer',
      companyName: '1234',
      streetAddress: '1 Main St',
      city: 'London',
      state: 'LDN',
      postalCode: 'N1',
      country: 'United Kingdom',
    });
    expect(clearSessionCache).toHaveBeenCalled();
  });

  it.each([null, 'https://evil.example.com', '//evil.example.com', '/complete-registration'])(
    'continues to the dashboard for an unsafe return path (%s)',
    async (returnUrl) => {
      mockReturnUrl = returnUrl;
      mockGet.mockResolvedValueOnce(registrationOk());
      mockPost.mockResolvedValueOnce(jsonResponse(200, { success: true }));

      render(<CompleteRegistrationPage />);
      await fillValidForm();
      fireEvent.click(screen.getByRole('button', { name: 'Complete Registration' }));

      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/dashboard'));
    }
  );

  it('blocks submit when required fields are empty', async () => {
    mockGet.mockResolvedValueOnce(registrationOk());

    render(<CompleteRegistrationPage />);
    await screen.findByText('Complete your registration');
    fireEvent.click(screen.getByRole('button', { name: 'Complete Registration' }));

    expect(await screen.findByText('Given Name is required')).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('shows backend validation errors', async () => {
    mockGet.mockResolvedValueOnce(registrationOk());
    mockPost.mockResolvedValueOnce(jsonResponse(400, { detail: 'Missing required fields: city' }));

    render(<CompleteRegistrationPage />);
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: 'Complete Registration' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Missing required fields: city');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('continues when registration was already completed elsewhere', async () => {
    mockGet.mockResolvedValueOnce(jsonResponse(409, { detail: 'Registration is already complete' }));

    render(<CompleteRegistrationPage />);

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/tickets?tab=open'));
  });

  it('shows an error with sign-out when the registration cannot be loaded', async () => {
    mockGet.mockResolvedValueOnce(jsonResponse(502, { detail: 'Unable to complete registration. Please contact your administrator.' }));
    mockDelete.mockResolvedValueOnce(jsonResponse(200, { success: true }));
    mockLogoutUrl.mockReturnValue(null);

    render(<CompleteRegistrationPage />);

    expect(await screen.findByText('Registration Unavailable')).toBeInTheDocument();
    expect(screen.getByText(/contact your administrator/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/login'));
    expect(mockDelete).toHaveBeenCalledWith('/api/auth/session');
  });

  it('signs out through CIAM from the form', async () => {
    mockGet.mockResolvedValueOnce(registrationOk());
    mockDelete.mockResolvedValueOnce(jsonResponse(200, { success: true }));
    mockLogoutUrl.mockReturnValue('https://tenant.ciamlogin.com/logout');

    render(<CompleteRegistrationPage />);
    await screen.findByText('Complete your registration');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('https://tenant.ciamlogin.com/logout'));
    expect(mockLogoutUrl).toHaveBeenCalledWith('/login', 'new@acme.com');
  });
});
