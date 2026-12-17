import { z } from "zod";

// Mirrors the backend rules in services/customer_invitation_service.py and
// CompleteInvitationRequest (Entra password policy and user property length limits).

const required = (label: string, max: number) =>
  z.string().trim().min(1, `${label} is required`).max(max, `${label} must be at most ${max} characters`);

export const PASSWORD_HINT =
  "8-256 characters, using at least 3 of: lowercase letter, uppercase letter, number, symbol.";

export function passwordError(password: string): string | null {
  if (password.length < 8 || password.length > 256) {
    return "Password must be between 8 and 256 characters";
  }
  const categories = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((re) => re.test(password)).length;
  if (categories < 3) {
    return "Password must contain at least 3 of: lowercase letter, uppercase letter, number, symbol";
  }
  return null;
}

// Registration details without a password: used after sign-in by invited users who
// set their password via "Forgot password" instead of the invitation link.
export const RegistrationDetailsSchema = z.object({
  displayName: required("Display Name", 256),
  givenName: required("Given Name", 64),
  surname: required("Surname", 64),
  jobTitle: required("Job Title", 128),
  companyName: required("Company Name", 64),
  streetAddress: required("Street Address", 1024),
  city: required("City", 128),
  state: required("State/Province", 128),
  postalCode: required("Postal Code", 40),
  country: required("Country", 128),
});

export type RegistrationDetailsData = z.infer<typeof RegistrationDetailsSchema>;

export const InvitationRegistrationSchema = RegistrationDetailsSchema
  .extend({
    password: z.string().superRefine((value, ctx) => {
      const error = passwordError(value);
      if (error) ctx.addIssue({ code: "custom", message: error });
    }),
    confirmPassword: z.string().min(1, "Please re-enter your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type InvitationRegistrationData = z.infer<typeof InvitationRegistrationSchema>;
