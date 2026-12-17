'use client'

import { useEffect, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { http } from '@/lib/http';
import { buildCiamLogoutUrl } from '@/lib/ciam';
import { API_ENDPOINTS } from '@/config/api';
import { Input } from '@/components/ui';
import {
  RegistrationCard,
  RegistrationDetailFields,
  RegistrationPageFallback,
  type RegistrationProfile,
} from '@/components/registration/Registration';
import { RegistrationDetailsSchema, type RegistrationDetailsData } from '@/lib/schemas/invitationRegistration';
import { clearSessionCache } from '@/hooks/useUserSession';
import { navigateTo, safeReturnPath } from '@/lib/registrationGate';

type PageState =
  | { status: 'loading' }
  | { status: 'form'; email: string; profile: RegistrationProfile; companyNameEditable: boolean }
  | { status: 'error'; message: string };

function continueTo(path: string) {
  // Full navigation so the session and providers reload with the unrestricted session
  clearSessionCache();
  navigateTo(path);
}

async function signOut(email?: string) {
  clearSessionCache();
  try {
    await http.delete('/api/auth/session');
  } catch {
    // Still leave the page even if the backend sign-out fails
  }
  navigateTo(buildCiamLogoutUrl('/login', email) || '/login');
}

function DetailsForm({
  state,
  returnPath,
}: {
  state: Extract<PageState, { status: 'form' }>;
  returnPath: string;
}) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegistrationDetailsData>({
    resolver: zodResolver(RegistrationDetailsSchema),
    defaultValues: state.profile,
  });

  const onSubmit = async (data: RegistrationDetailsData) => {
    setSubmitError(null);
    try {
      const response = await http.post(API_ENDPOINTS.AUTH_REGISTRATION, data);

      // 409: already completed (e.g. via the invitation link in another tab)
      if (response.ok || response.status === 409) {
        continueTo(returnPath);
        return;
      }

      const errorData = await response.json().catch(() => ({}));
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
          Add your details to finish setting up your Atlas Portal account.
        </p>
      </div>

      <Input label="Email" value={state.email} disabled readOnly />

      <RegistrationDetailFields register={register} errors={errors} companyNameEditable={state.companyNameEditable} />

      {submitError && (
        <p role="alert" className="text-sm font-bold text-red-600">
          {submitError}
        </p>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full bg-[#ff6012] hover:bg-brand-primary/80 disabled:opacity-60 text-white py-3 rounded-lg font-bold text-sm transition-all shadow-sm"
      >
        {isSubmitting ? 'Submitting...' : 'Complete Registration'}
      </button>

      <button
        type="button"
        onClick={() => signOut(state.email)}
        className="w-full text-sm font-bold text-neutral-500 hover:text-neutral-700"
      >
        Sign out
      </button>
    </form>
  );
}

function CompleteRegistrationContent() {
  const searchParams = useSearchParams();
  const returnPath = safeReturnPath(searchParams.get('returnUrl'));
  const [state, setState] = useState<PageState>({ status: 'loading' });
  const loadStartedRef = useRef(false);

  useEffect(() => {
    if (loadStartedRef.current) return;
    loadStartedRef.current = true;

    const load = async () => {
      try {
        const response = await http.get(API_ENDPOINTS.AUTH_REGISTRATION);

        if (response.status === 409) {
          continueTo(returnPath);
          return;
        }
        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          setState({
            status: 'error',
            message: typeof errorData.detail === 'string'
              ? errorData.detail
              : 'Unable to load your registration. Please try again later.',
          });
          return;
        }

        const data = await response.json();
        setState({
          status: 'form',
          email: data.email,
          profile: data.profile,
          companyNameEditable: Boolean(data.companyNameEditable),
        });
      } catch {
        setState({ status: 'error', message: 'Unable to load your registration. Please try again later.' });
      }
    };

    load();
  }, [returnPath]);

  if (state.status === 'loading') {
    return <RegistrationPageFallback />;
  }

  if (state.status === 'form') {
    return (
      <RegistrationCard wide>
        <DetailsForm state={state} returnPath={returnPath} />
      </RegistrationCard>
    );
  }

  return (
    <RegistrationCard>
      <h3 className="text-xl font-bold text-neutral-900 mb-2">Registration Unavailable</h3>
      <p className="text-sm text-neutral-500 text-center mb-8">{state.message}</p>
      <button
        onClick={() => signOut()}
        className="w-full bg-[#ff6012] hover:bg-brand-primary/80 text-white py-3 rounded-lg font-bold text-sm transition-all shadow-sm"
      >
        Sign out
      </button>
    </RegistrationCard>
  );
}

export default function CompleteRegistrationPage() {
  return (
    <Suspense fallback={<RegistrationPageFallback />}>
      <CompleteRegistrationContent />
    </Suspense>
  );
}
