/* eslint-disable react/no-unescaped-entities */
"use client";


import { useRouter, useSearchParams } from "next/navigation";
import { useState, Suspense, useEffect } from "react";
import { useToast } from "@/components/ui/Toast/Toast";
import { ArrowLeft } from "lucide-react";
import { Logo, Spin } from "@/components/ui";
import { LoginProgress } from "@/components/LoginProgress";
import { buildCiamAuthorizeUrl, getCiamConfig } from "@/lib/ciam";
import { useUserSession, refreshSession } from "@/hooks/useUserSession";

// Separate component that uses useSearchParams
function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();
  const { user, loading, hasBackendSession } = useUserSession();
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  // Force a fresh backend session check on every login page mount.
  // The module-level cache may be stale (session expired server-side without any
  // client-side API call firing handleUnauthorized), so we cannot trust it here.
  const [isVerifying, setIsVerifying] = useState(true);

  useEffect(() => {
    refreshSession().finally(() => setIsVerifying(false));
  }, []);

  useEffect(() => {
    if (!isVerifying && !loading && user && hasBackendSession) {
      const raw = searchParams.get("returnTo") || searchParams.get("returnUrl") || "/dashboard";
      // Only allow same-origin relative paths to prevent open redirect and DOM XSS.
      // Reject absolute URLs (//evil.com) and non-http schemes (javascript:, data:).
      const returnTo = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/dashboard";
      router.replace(returnTo);
    }
  }, [isVerifying, user, loading, hasBackendSession, searchParams, router]);

  // Back to Home handler
  const handleBackToHome = () => {
    router.push("/");
  };

  const startTenantLogin = () => {
    setIsCreatingSession(true);

    const ciamConfig = getCiamConfig();

    const returnTo = searchParams.get("returnTo") || searchParams.get("returnUrl") || "/post-login";

    if (!ciamConfig) {
      showToast("CIAM configuration is missing.", "error");
      setIsCreatingSession(false);
      return;
    }

    const ciamUrl = buildCiamAuthorizeUrl(returnTo);

    if (!ciamUrl) {
      showToast("Unable to construct CIAM login URL.", "error");
      setIsCreatingSession(false);
      return;
    }

    window.location.href = ciamUrl;
  };

  const handleCiamLogin = () => {
    startTenantLogin();
  };

  // Show a simple spinner during initial session loading or when redirecting already-logged-in user
  if (isVerifying || loading || (user && hasBackendSession)) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4"
        style={{ background: "radial-gradient(ellipse at 70% 80%, #6b1a4a 0%, #1a0a2e 55%, #0d0818 100%)" }}
      >
        <div className="relative w-14 h-14">
          <Spin size="lg" />
        </div>
      </div>
    );
  }

  // Show loading if redirecting to Microsoft
  if (isCreatingSession) {
    const steps = [
      { number: 1, text: "Redirecting to Microsoft", active: true },
      { number: 2, text: "Verifying identity" },
      { number: 3, text: "Creating your account" },
      { number: 4, text: "Setting up permissions" },
      { number: 5, text: "Redirecting to portal" },
    ];

    return (
      <div className="min-h-screen flex items-center justify-center px-4"
        style={{ background: "radial-gradient(ellipse at 70% 80%, #6b1a4a 0%, #1a0a2e 55%, #0d0818 100%)" }}
      >
        <div className="bg-card rounded-2xl shadow-2xl p-8 max-w-[456px] w-full">
          <div className="flex flex-col items-center">
            {/* MIPS Logo */}
            <div className="mb-6">
              <Logo />
            </div>
            <h3 className="text-xl font-bold text-neutral-900 mb-1 text-center">
              Logging you in
            </h3>
            <p className="text-sm text-neutral-500 text-center mb-8">
              Please wait while we set up your account...
            </p>

            {/* Steps */}
            <LoginProgress steps={steps} />

            <div className="relative w-14 h-14">
              <Spin size="lg" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center px-4"
      style={{ background: "radial-gradient(ellipse at 70% 80%, #6b1a4a 0%, #1a0a2e 55%, #0d0818 100%)" }}
    >
      <div className="bg-card rounded-2xl shadow-2xl p-10 max-w-[456px] w-full">
        {/* Back to Home Button */}
        <button
          onClick={handleBackToHome}
          className="group flex items-center gap-2 text-neutral-500 hover:text-[#ff6012] transition-colors mb-8 text-sm font-semibold"
          aria-label="Back to Home"
        >
          <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
          <span>Back to Home</span>
        </button>

        {/* MIPS Logo & Slogan */}
        <div className="flex items-center gap-4 mb-10">
          <div className="shrink-0">
            <Logo />
          </div>
          <div className="hidden min-[1400px]:block h-6 w-[1px] bg-neutral-300 ml-4"></div>
          <div className="flex flex-col">
            <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-widest mt-1">Secure Access Portal</span>
          </div>
        </div>

        {/* Title & subtitle */}
        <h1 className="text-[22px] font-bold text-neutral-900 mb-1 leading-snug">
          Welcome to Atlas Portal
        </h1>
        <p className="text-sm text-neutral-400 mb-8">Log in to continue</p>

        {/* Login buttons */}
        <button
          onClick={handleCiamLogin}
          className="w-full bg-[#ff6012] hover:bg-brand-primary/80 active:scale-[0.98] text-white py-3 rounded-lg font-bold text-sm transition-all shadow-sm"
        >
          Log in
        </button>

      </div>
    </div>
  );
}

// Main component with Suspense boundary
export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-screen flex items-center justify-center"
          style={{ background: "radial-gradient(ellipse at 70% 80%, #6b1a4a 0%, #1a0a2e 55%, #0d0818 100%)" }}
        >
          <div className="text-center">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-pink-500 mb-4" />
            <p className="text-white/70 text-sm">Loading...</p>
          </div>
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
