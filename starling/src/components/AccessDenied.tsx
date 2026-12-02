/* eslint-disable react/no-unescaped-entities */
'use client'


import React from 'react';
import { ShieldOff, ArrowLeft, Mail } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMsal } from '@azure/msal-react';

interface AccessDeniedProps {
  requiredGroup?: string;
  message?: string;
}

export default function AccessDenied({
  requiredGroup = "authorized group",
  message
}: AccessDeniedProps) {
  const { accounts } = useMsal();
  const router = useRouter();
  const userEmail = accounts[0]?.username || 'your account';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-neutral-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full">
        <div className="bg-card rounded-xl shadow-lg border border-border overflow-hidden">
          {/* Icon and Title */}
          <div className="p-8 text-center border-b border-border">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-100 mb-4">
              <ShieldOff className="w-8 h-8 text-red-600" />
            </div>
            <h1 className="text-2xl font-bold text-neutral-900 mb-2">
              Access Denied
            </h1>
            <p className="text-neutral-600">
              You don't have permission to view this page
            </p>
          </div>

          {/* Content */}
          <div className="p-8 space-y-6">
            {/* User Info */}
            <div className="flex items-center space-x-3 p-4 bg-slate-50 rounded-lg">
              <Mail className="w-5 h-5 text-neutral-500 flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-neutral-500 mb-1">Signed in as</p>
                <p className="text-sm font-medium text-neutral-900 truncate">{userEmail}</p>
              </div>
            </div>

            {/* Reason */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-neutral-900">Why can't I access this?</h3>
              <p className="text-sm text-neutral-600 leading-relaxed">
                {message || (
                  <>
                    This page requires membership in the <span className="font-medium text-neutral-900">{requiredGroup}</span> group.
                  </>
                )}
              </p>
            </div>

            {/* What to do */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-neutral-900">What should I do?</h3>
              <ul className="text-sm text-neutral-600 space-y-2">
                <li className="flex items-start">
                  <span className="text-blue-600 mr-2 flex-shrink-0">•</span>
                  <span>Contact your administrator for access</span>
                </li>
                <li className="flex items-start">
                  <span className="text-blue-600 mr-2 flex-shrink-0">•</span>
                  <span>Verify you're using the correct account</span>
                </li>
                <li className="flex items-start">
                  <span className="text-blue-600 mr-2 flex-shrink-0">•</span>
                  <span>If recently granted access, sign out and back in</span>
                </li>
              </ul>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col gap-3 pt-4">
              <button
                onClick={() => router.back()}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg font-medium transition-colors flex items-center justify-center space-x-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Go Back</span>
              </button>

              <a
                href="mailto:support@mips.com?subject=Access Request&body=I need access to: {requiredGroup}%0D%0AMy email: {userEmail}"
                className="w-full bg-card hover:bg-slate-50 text-neutral-700 px-4 py-2.5 rounded-lg font-medium border border-border transition-colors flex items-center justify-center space-x-2"
              >
                <Mail className="w-4 h-4" />
                <span>Request Access</span>
              </a>
            </div>
          </div>
        </div>

        {/* Help Text */}
        <p className="mt-6 text-center text-sm text-neutral-600">
          Need help? <a href="mailto:support@mips.com" className="text-blue-600 hover:underline font-medium">Contact support</a>
        </p>
      </div>
    </div>
  );
}
