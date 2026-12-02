'use client'

import { useEffect, useState, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import { http } from '@/lib/http';
import { Logo } from '@/components/ui';

function AuthCallbackContent() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleCallback = async () => {
      try {
        // Get ID token from URL fragment
        const hash = window.location.hash.substring(1);
        const params = new URLSearchParams(hash);
        const idToken = params.get('id_token');
        const state = params.get('state');
        const errorParam = params.get('error');
        const errorDescription = params.get('error_description');

        if (errorParam) {
          throw new Error(errorDescription || errorParam);
        }

        if (!idToken) {
          throw new Error('No ID token received from authentication');
        }

        console.log('✅ ID token received, creating session...');

        // Create backend session
        const sessionResponse = await http.post('/api/auth/session', { idToken });

        if (!sessionResponse.ok) {
          const errorData = await sessionResponse.json();
          throw new Error(errorData.detail || 'Session creation failed');
        }

        console.log('✅ Session created successfully');

        const decodedState = state ? decodeURIComponent(state) : null;
        const returnTo = decodedState && decodedState !== '/post-login' ? decodedState : '/dashboard';
        window.location.href = returnTo;

      } catch (error: any) {
        console.error('❌ Authentication callback error:', error);
        setError(error.message || 'Authentication failed');
      }
    };

    handleCallback();
  }, []);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4"
        style={{ background: "radial-gradient(ellipse at 70% 80%, #6b1a4a 0%, #1a0a2e 55%, #0d0818 100%)" }}
      >
        <div className="bg-card rounded-2xl shadow-2xl p-10 max-w-[456px] w-full text-center">
          <div className="flex flex-col items-center">
            {/* MIPS Logo & Slogan */}
            <div className="flex items-center gap-4 mb-10">
              <div className="shrink-0">
                <Logo />
              </div>
              <div className="hidden min-[1400px]:block h-6 w-[1px] bg-neutral-300 ml-4"></div>
              <div className="flex flex-col text-left">
                <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-widest mt-1">Secure Access Portal</span>
              </div>
            </div>

            <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mb-6">
              <svg className="w-10 h-10 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </div>

            <h3 className="text-xl font-bold text-neutral-900 mb-2">
              Authentication Failed
            </h3>
            <p className="text-sm text-neutral-500 text-center mb-8">
              {error}
            </p>

            <button
              onClick={() => window.location.href = '/login'}
              className="w-full bg-[#ff6012] hover:bg-brand-primary/80 text-white py-3 rounded-lg font-bold text-sm transition-all shadow-sm"
            >
              Return to Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4"
      style={{ background: "radial-gradient(ellipse at 70% 80%, #6b1a4a 0%, #1a0a2e 55%, #0d0818 100%)" }}
    >
      <div className="bg-card rounded-2xl shadow-2xl p-10 max-w-[456px] w-full">
        <div className="flex flex-col items-center">
          {/* MIPS Logo & Slogan */}
          <div className="flex items-center gap-4 mb-10 w-full">
            <div className="shrink-0">
              <Logo />
            </div>
            <div className="hidden min-[1400px]:block h-6 w-[1px] bg-neutral-300 ml-4"></div>
            <div className="flex flex-col text-left">
              <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-widest mt-1">Secure Access Portal</span>
            </div>
          </div>

          <div className="relative w-14 h-14 mb-8">
            <div className="absolute inset-0 border-4 border-pink-100 rounded-full"></div>
            <div className="absolute inset-0 border-4 border-[#ff6012] rounded-full border-t-transparent animate-spin"></div>
          </div>

          <h3 className="text-xl font-bold text-neutral-900 mb-1 text-center w-full">
            Completing Sign In
          </h3>
          <p className="text-sm text-neutral-500 text-center mb-10 w-full">
            Please wait while we complete your authentication...
          </p>

          {/* Steps */}
          <div className="space-y-4 w-full">
            <div className="flex items-center">
              <div className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm bg-green-500 text-white shadow-sm ring-4 ring-green-50">
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                </svg>
              </div>
              <span className="ml-4 text-sm font-bold text-green-600">
                Identity verified
              </span>
            </div>

            <div className="flex items-center">
              <div className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm bg-[#ff6012] text-white shadow-sm ring-4 ring-pink-50">
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
              </div>
              <span className="ml-4 text-sm font-bold text-[#ff6012]">
                Creating secure session
              </span>
            </div>

            <div className="flex items-center">
              <div className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm bg-neutral-100 text-neutral-400">
                3
              </div>
              <span className="ml-4 text-sm font-bold text-neutral-400">
                Redirecting to portal
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AuthCallback() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center"
        style={{ background: "radial-gradient(ellipse at 70% 80%, #6b1a4a 0%, #1a0a2e 55%, #0d0818 100%)" }}
      >
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-[#ff6012] mb-4"></div>
          <p className="text-white/70 text-sm font-medium">Loading...</p>
        </div>
      </div>
    }>
      <AuthCallbackContent />
    </Suspense>
  );
}
