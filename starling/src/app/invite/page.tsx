'use client'

import { useEffect, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { http } from '@/lib/http';
import { buildCiamAuthorizeUrl } from '@/lib/ciam';
import { API_ENDPOINTS } from '@/config/api';
import { Input } from '@/components/ui';
import {
  RegistrationCard,
  RegistrationDetailFields,
  RegistrationPageFallback,
  type RegistrationProfile,
} from '@/components/registration/Registration';
import {
  InvitationRegistrationSchema,
  PASSWORD_HINT,
  type InvitationRegistrationData,
} from '@/lib/schemas/invitationRegistration';

type InviteState =
  | { status: 'verifying' }
  | { status: 'form'; email: string; expiresAt: number; profile: RegistrationProfile; companyNameEditable: boolean }
  | { status: 'registered'; email: string }
  | { status: 'error'; title: string; message: string; signIn?: boolean };

const EXPIRED_MESSAGE =
  'This invitation link has expired. Invitation links are valid for 24 hours. Please contact your administrator for a new invitation.';

const SUPERSEDED_MESSAGE =
  'This invitation link has already been used or replaced by a newer invitation. ' +
  "If you've already set a password, sign in to complete your registration.";

/** Maps invitation link errors shared by verify and complete to a page state, or null if not a link error. */
function linkErrorState(status: number, detail: unknown): InviteState | null {
  const message = typeof detail === 'string' ? detail : '';
  if (status === 410) {
    // 410 is either an expired link or one already used / replaced by a newer invitation
    return message.includes('already been used')
      ? { status: 'error', title: 'Invitation No Longer Valid', message: SUPERSEDED_MESSAGE, signIn: true }
      : { status: 'error', title: 'Invitation Expired', message: EXPIRED_MESSAGE };
  }
  if (status === 400 && message.toLowerCase().includes('invitation link')) {
    return { status: 'error', title: 'Invalid Invitation', message };
  }
  return null;
}

function RegistrationForm({
  token,
  invite,
  onFinished,
}: {
  token: string;
  invite: Extract<InviteState, { status: 'form' }>;
  onFinished: (state: InviteState) => void;
}) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<InvitationRegistrationData>({
    resolver: zodResolver(InvitationRegistrationSchema),
    defaultValues: { ...invite.profile, password: '', confirmPassword: '' },
  });

  const onSubmit = async ({ confirmPassword: _confirm, ...data }: InvitationRegistrationData) => {
    setSubmitError(null);
    try {
      const response = await http.post(API_ENDPOINTS.AUTH_INVITATION_COMPLETE, { token, ...data });

      if (response.ok) {
        onFinished({ status: 'registered', email: invite.email });
        return;
      }

      const errorData = await response.json().catch(() => ({}));
      const linkState = linkErrorState(response.status, errorData.detail);
      if (linkState) {
        onFinished(linkState);
        return;
      }
      setSubmitError(
        typeof errorData.detail === 'string'
          ? errorData.detail
          : 'Please check the form fields and try again.'
      );
    } catch {
      setSubmitError('Unable to complete registration. Please try again later.');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="w-full space-y-4" noValidate>
      <div>
        <h3 className="text-xl font-bold text-neutral-900 mb-1">Complete your registration</h3>
        <p className="text-sm text-neutral-500">
          Set your password and add your details to finish setting up your Atlas Portal account.
        </p>
      </div>

      <Input label="Email" value={invite.email} disabled readOnly />

      <Input
        label="Password"
        type="password"
        autoComplete="new-password"
        required
        error={errors.password?.message}
        {...register('password')}
      />
      {!errors.password && <p className="text-xs text-neutral-400 -mt-2 ml-1">{PASSWORD_HINT}</p>}
      <Input
        label="Re-enter password"
        type="password"
        autoComplete="new-password"
        required
        error={errors.confirmPassword?.message}
        {...register('confirmPassword')}
      />

      <RegistrationDetailFields register={register} errors={errors} companyNameEditable={invite.companyNameEditable} />

      {submitError && (
        <p role="alert" className="text-sm font-bold text-red-600">
          {submitError}
        </p>
      )}

      <p className="text-xs text-neutral-400">
        This invitation expires on {new Date(invite.expiresAt * 1000).toLocaleString()}.
      </p>

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full bg-[#ff6012] hover:bg-brand-primary/80 disabled:opacity-60 text-white py-3 rounded-lg font-bold text-sm transition-all shadow-sm"
      >
        {isSubmitting ? 'Submitting...' : 'Complete Registration'}
      </button>
    </form>
  );
}

function InviteContent() {
  const searchParams = useSearchParams();
  const [state, setState] = useState<InviteState>({ status: 'verifying' });
  const [redirecting, setRedirecting] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const verifyStartedRef = useRef(false);

  useEffect(() => {
    // replaceState below updates searchParams in Next.js, which would re-run this effect without a token.
    if (verifyStartedRef.current) return;
    verifyStartedRef.current = true;

    const token = searchParams.get('token');
    tokenRef.current = token;

    // Keep the token out of browser history once it has been read.
    if (token) {
      window.history.replaceState(null, '', '/invite');
    }

    if (!token) {
      setState({ status: 'error', title: 'Invalid Invitation', message: 'This invitation link is incomplete.' });
      return;
    }

    const verify = async () => {
      try {
        const response = await http.post(API_ENDPOINTS.AUTH_INVITATION_VERIFY, { token });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          setState(
            linkErrorState(response.status, errorData.detail) ?? {
              status: 'error',
              title: 'Invalid Invitation',
              message: typeof errorData.detail === 'string' ? errorData.detail : 'This invitation link is invalid.',
            }
          );
          return;
        }

        const data = await response.json();
        setState({
          status: 'form',
          email: data.email,
          expiresAt: data.expiresAt,
          profile: data.profile,
          companyNameEditable: Boolean(data.companyNameEditable),
        });
      } catch {
        setState({
          status: 'error',
          title: 'Invalid Invitation',
          message: 'Unable to verify your invitation. Please try again later.',
        });
      }
    };

    verify();
  }, [searchParams]);

  const handleSignIn = (email: string) => {
    const ciamUrl = buildCiamAuthorizeUrl('/dashboard', email || undefined);
    if (!ciamUrl) {
      window.location.href = '/login';
      return;
    }
    setRedirecting(true);
    window.location.href = ciamUrl;
  };

  if (state.status === 'verifying') {
    return (
      <RegistrationCard>
        <div className="relative w-14 h-14 mb-8">
          <div className="absolute inset-0 border-4 border-pink-100 rounded-full"></div>
          <div className="absolute inset-0 border-4 border-[#ff6012] rounded-full border-t-transparent animate-spin"></div>
        </div>
        <h3 className="text-xl font-bold text-neutral-900 mb-1 text-center w-full">
          Verifying Invitation
        </h3>
        <p className="text-sm text-neutral-500 text-center w-full">
          Please wait while we check your invitation link...
        </p>
      </RegistrationCard>
    );
  }

  if (state.status === 'form' && tokenRef.current) {
    return (
      <RegistrationCard wide>
        <RegistrationForm token={tokenRef.current} invite={state} onFinished={setState} />
      </RegistrationCard>
    );
  }

  if (state.status === 'registered') {
    return (
      <RegistrationCard>
        <div className="w-20 h-20 bg-green-50 rounded-full flex items-center justify-center mb-6">
          <svg className="w-10 h-10 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h3 className="text-xl font-bold text-neutral-900 mb-2 text-center">
          Registration Complete
        </h3>
        <p className="text-sm text-neutral-500 text-center mb-8">
          Your account is ready. Sign in with your email and the password you just set.
        </p>
        <button
          onClick={() => handleSignIn(state.email)}
          disabled={redirecting}
          className="w-full bg-[#ff6012] hover:bg-brand-primary/80 disabled:opacity-60 text-white py-3 rounded-lg font-bold text-sm transition-all shadow-sm"
        >
          {redirecting ? 'Redirecting...' : 'Sign In'}
        </button>
      </RegistrationCard>
    );
  }

  const { title, message, signIn } = state.status === 'error'
    ? state
    : { title: 'Invalid Invitation', message: 'This invitation link is invalid.', signIn: false };

  return (
    <RegistrationCard>
      <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mb-6">
        <svg className="w-10 h-10 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </div>
      <h3 className="text-xl font-bold text-neutral-900 mb-2">
        {title}
      </h3>
      <p className="text-sm text-neutral-500 text-center mb-8">
        {message}
      </p>
      {signIn ? (
        <button
          onClick={() => handleSignIn('')}
          disabled={redirecting}
          className="w-full bg-[#ff6012] hover:bg-brand-primary/80 disabled:opacity-60 text-white py-3 rounded-lg font-bold text-sm transition-all shadow-sm"
        >
          {redirecting ? 'Redirecting...' : 'Sign In'}
        </button>
      ) : (
        <button
          onClick={() => window.location.href = '/login'}
          className="w-full bg-[#ff6012] hover:bg-brand-primary/80 text-white py-3 rounded-lg font-bold text-sm transition-all shadow-sm"
        >
          Go to Login
        </button>
      )}
    </RegistrationCard>
  );
}

export default function InvitePage() {
  return (
    <Suspense fallback={<RegistrationPageFallback />}>
      <InviteContent />
    </Suspense>
  );
}
