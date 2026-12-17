import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import InvitePage from '@/app/invite/page';
import { http } from '@/lib/http';
import { buildCiamAuthorizeUrl } from '@/lib/ciam';

let mockToken: string | null = 'signed-token';

jest.mock('next/navigation', () => ({
  useSearchParams: () => ({ get: (key: string) => (key === 'token' ? mockToken : null) }),
}));

jest.mock('@/lib/http', () => ({
  http: { post: jest.fn() },
}));

jest.mock('@/lib/ciam', () => ({
  buildCiamAuthorizeUrl: jest.fn(),
}));

jest.mock('@/components/ui', () => {
  const actual = jest.requireActual('@/components/ui/Input/Input');
  return { Input: actual.Input, Logo: () => <div data-testid="logo" /> };
});

const mockPost = http.post as jest.Mock;
const mockBuildUrl = buildCiamAuthorizeUrl as jest.Mock;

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

function verifyOk(overrides: Record<string, unknown> = {}) {
  return jsonResponse(200, {
    valid: true,
    email: 'new@acme.com',
    expiresAt: 1795000000,
    profile: PROFILE,
    companyNameEditable: false,
    ...overrides,
  });
}

// The shared Input renders its <label> without htmlFor, so fields are found by their form name.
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
  fill('password', 'Str0ng!Pass');
  fill('confirmPassword', 'Str0ng!Pass');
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

describe('InvitePage', () => {
  beforeEach(() => {
    mockToken = 'signed-token';
    mockPost.mockReset();
    mockBuildUrl.mockReset();
  });

  it('verifies the token, removes it from the address bar and shows the form pre-filled', async () => {
    const replaceState = jest.spyOn(window.history, 'replaceState');
    mockPost.mockResolvedValueOnce(verifyOk());

    render(<InvitePage />);

    expect(await screen.findByText('Complete your registration')).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledWith('/api/auth/invitation/verify', { token: 'signed-token' });
    expect(replaceState).toHaveBeenCalledWith(null, '', '/invite');
    expect(screen.getByDisplayValue('new@acme.com')).toBeDisabled();
    expect(screen.getByDisplayValue('1234')).toHaveAttribute('readonly');
    replaceState.mockRestore();
  });

  it('submits password and all registration fields, then offers sign-in with the email pre-filled', async () => {
    mockPost.mockResolvedValueOnce(verifyOk()).mockResolvedValueOnce(jsonResponse(200, { success: true }));
    mockBuildUrl.mockReturnValue(null);

    render(<InvitePage />);
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /complete registration/i }));

    expect(await screen.findByText('Registration Complete')).toBeInTheDocument();
    expect(mockPost).toHaveBeenLastCalledWith('/api/auth/invitation/complete', {
      token: 'signed-token',
      password: 'Str0ng!Pass',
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

    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(mockBuildUrl).toHaveBeenCalledWith('/dashboard', 'new@acme.com');
  });

  it('blocks submit when required fields are empty or passwords do not match', async () => {
    mockPost.mockResolvedValueOnce(verifyOk());

    render(<InvitePage />);
    await screen.findByText('Complete your registration');
    fill('password', 'Str0ng!Pass');
    fill('confirmPassword', 'Different1!');
    fireEvent.click(screen.getByRole('button', { name: /complete registration/i }));

    expect(await screen.findByText('Passwords do not match')).toBeInTheDocument();
    expect(screen.getByText('Given Name is required')).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('rejects a weak password before calling the backend', async () => {
    mockPost.mockResolvedValueOnce(verifyOk());

    render(<InvitePage />);
    await fillValidForm();
    fill('password', 'weakpass');
    fill('confirmPassword', 'weakpass');
    fireEvent.click(screen.getByRole('button', { name: /complete registration/i }));

    expect(await screen.findByText(/at least 3 of/i)).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('lets the user type Company Name when the admin did not set one', async () => {
    mockPost.mockResolvedValueOnce(verifyOk({ profile: { ...PROFILE, companyName: '' }, companyNameEditable: true }));

    render(<InvitePage />);
    await screen.findByText('Complete your registration');

    expect(field('companyName')).not.toHaveAttribute('readonly');
  });

  it('shows backend validation errors from complete', async () => {
    mockPost
      .mockResolvedValueOnce(verifyOk())
      .mockResolvedValueOnce(jsonResponse(400, { detail: 'Password does not meet the password requirements' }));

    render(<InvitePage />);
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /complete registration/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Password does not meet the password requirements');
  });

  it('shows the expired page when the link expires before submit', async () => {
    mockPost
      .mockResolvedValueOnce(verifyOk())
      .mockResolvedValueOnce(jsonResponse(410, { detail: 'This invitation link has expired' }));

    render(<InvitePage />);
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /complete registration/i }));

    expect(await screen.findByText('Invitation Expired')).toBeInTheDocument();
  });

  it('shows the expired message when the link is older than 24 hours', async () => {
    mockPost.mockResolvedValueOnce(jsonResponse(410, { detail: 'This invitation link has expired' }));

    render(<InvitePage />);

    expect(await screen.findByText('Invitation Expired')).toBeInTheDocument();
    expect(screen.getByText(/valid for 24 hours/i)).toBeInTheDocument();
  });

  it('explains when the link was already used or replaced, and offers sign-in to finish registration', async () => {
    const detail =
      'This invitation link has already been used or replaced by a newer invitation. If you have registered, please sign in.';
    mockPost.mockResolvedValueOnce(jsonResponse(410, { detail }));
    mockBuildUrl.mockReturnValue(null);

    render(<InvitePage />);

    expect(await screen.findByText('Invitation No Longer Valid')).toBeInTheDocument();
    expect(screen.getByText(/sign in to complete your registration/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go to Login' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(mockBuildUrl).toHaveBeenCalledWith('/dashboard', undefined);
  });

  it('shows the backend message for an invalid link', async () => {
    mockPost.mockResolvedValueOnce(jsonResponse(400, { detail: 'This invitation link is invalid' }));

    render(<InvitePage />);

    expect(await screen.findByText('Invalid Invitation')).toBeInTheDocument();
    expect(screen.getByText('This invitation link is invalid')).toBeInTheDocument();
  });

  it('rejects a link without a token without calling the backend', async () => {
    mockToken = null;

    render(<InvitePage />);

    expect(await screen.findByText(/link is incomplete/i)).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('handles network errors', async () => {
    mockPost.mockRejectedValue(new Error('network down'));

    render(<InvitePage />);

    await waitFor(() => expect(screen.getByText(/unable to verify your invitation/i)).toBeInTheDocument());
  });
});
