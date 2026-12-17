'use client'

import type { FieldErrors, FieldValues, Path, UseFormRegister } from 'react-hook-form';
import { Input, Logo } from '@/components/ui';
import type { RegistrationDetailsData } from '@/lib/schemas/invitationRegistration';

// Shared by the invitation link page (/invite) and the post sign-in page (/complete-registration).

export const REGISTRATION_PAGE_BACKGROUND =
  "radial-gradient(ellipse at 70% 80%, #6b1a4a 0%, #1a0a2e 55%, #0d0818 100%)";

export type RegistrationProfile = RegistrationDetailsData;

const DETAIL_FIELDS: { name: keyof RegistrationDetailsData; label: string; autoComplete: string }[] = [
  { name: 'displayName', label: 'Display Name', autoComplete: 'name' },
  { name: 'givenName', label: 'Given Name', autoComplete: 'given-name' },
  { name: 'surname', label: 'Surname', autoComplete: 'family-name' },
  { name: 'jobTitle', label: 'Job Title', autoComplete: 'organization-title' },
  { name: 'companyName', label: 'Company Name', autoComplete: 'organization' },
  { name: 'streetAddress', label: 'Street Address', autoComplete: 'street-address' },
  { name: 'city', label: 'City', autoComplete: 'address-level2' },
  { name: 'state', label: 'State/Province', autoComplete: 'address-level1' },
  { name: 'postalCode', label: 'Postal Code', autoComplete: 'postal-code' },
  { name: 'country', label: 'Country', autoComplete: 'country-name' },
];

export function RegistrationCard({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10" style={{ background: REGISTRATION_PAGE_BACKGROUND }}>
      <div className={`bg-card rounded-2xl shadow-2xl p-10 w-full ${wide ? 'max-w-[560px]' : 'max-w-[456px]'}`}>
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
          {children}
        </div>
      </div>
    </div>
  );
}

export function RegistrationPageFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: REGISTRATION_PAGE_BACKGROUND }}>
      <div className="text-center">
        <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-[#ff6012] mb-4"></div>
        <p className="text-white/70 text-sm font-medium">Loading...</p>
      </div>
    </div>
  );
}

/** Display Name ... Country inputs; Company Name is read-only when it holds the site ID set by the admin. */
export function RegistrationDetailFields<T extends FieldValues & RegistrationDetailsData>({
  register,
  errors,
  companyNameEditable,
}: {
  register: UseFormRegister<T>;
  errors: FieldErrors<T>;
  companyNameEditable: boolean;
}) {
  return (
    <>
      {DETAIL_FIELDS.map(({ name, label, autoComplete }) => {
        // Company Name comes from the site the admin selected; read-only (not disabled, so it is still submitted).
        const locked = name === 'companyName' && !companyNameEditable;
        const error = errors[name]?.message;
        return (
          <Input
            key={name}
            label={label}
            autoComplete={autoComplete}
            required
            readOnly={locked}
            className={locked ? 'bg-muted text-neutral-500 cursor-not-allowed' : ''}
            error={typeof error === 'string' ? error : undefined}
            {...register(name as Path<T>)}
          />
        );
      })}
    </>
  );
}
