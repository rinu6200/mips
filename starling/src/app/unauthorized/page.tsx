/* eslint-disable react/no-unescaped-entities */
'use client'

import Link from 'next/link';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { Logo } from '@/components/ui';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

function UnauthorizedContent() {
  const searchParams = useSearchParams();
  const reason = searchParams.get('reason');
  const isNoAccess = reason === 'submit_request';
  const isTrainingVideos = reason === 'training_videos';
  const isTropos = reason === 'tropos';

  return (
    <div className="min-h-screen flex items-center justify-center p-4"
      style={{ background: "radial-gradient(ellipse at 70% 80%, #6b1a4a 0%, #1a0a2e 55%, #0d0818 100%)" }}
    >
      <div className="bg-card rounded-2xl shadow-2xl p-10 max-w-[456px] w-full text-center">
        {/* Back Button */}
        <button
          onClick={() => window.history.back()}
          className="group flex items-center gap-2 text-neutral-500 hover:text-[#ff6012] transition-colors mb-8 text-sm font-semibold"
          aria-label="Go Back"
        >
          <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
          <span>Go Back</span>
        </button>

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

        <div className="flex justify-center mb-6">
          <div className="bg-red-50 rounded-full p-6 ring-8 ring-red-50/50">
            <AlertCircle className="text-red-500" size={48} />
          </div>
        </div>

        <h1 className="text-xl font-bold text-neutral-900 mb-2">
          Access Denied
        </h1>

        <p className="text-sm text-neutral-500 mb-8 leading-relaxed">
          {isNoAccess
            ? "You don't have permission to access this page. Please submit an Access Request to gain access."
            : isTrainingVideos
              ? "You don't have permission to access this page. This resource is restricted to authorized training members."
              : isTropos
                ? "You don't have permission to access this page. This resource is restricted to authorized Tropos users."
                : "You don't have permission to access this page. This resource is restricted to MIPS Users group members only."
          }
        </p>

        <Link
          href="/dashboard"
          className="block w-full bg-[#ff6012] hover:bg-brand-primary/80 text-white font-bold py-3.5 px-6 rounded-lg transition-all shadow-sm active:scale-[0.98]"
        >
          Go to Dashboard
        </Link>

        {!isNoAccess && (
          <div className="mt-8 pt-8 border-t border-border">
            <p className="text-xs text-neutral-400 font-medium">
              Need access? Contact your administrator to request <br /> {isTrainingVideos ? "ASIP Designer Training" : isTropos ? "Tropos" : "MIPS Users"} access.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function UnauthorizedPage() {
  return (
    <Suspense>
      <UnauthorizedContent />
    </Suspense>
  );
}
