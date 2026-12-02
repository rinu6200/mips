const normalize = (accountType?: string | null) => (accountType || "").trim().toLowerCase();

const MIPS_EMPLOYEE_GROUP_ID =
  (process.env.NEXT_PUBLIC_MIPS_USER_GROUP_ID || "76422c61-ee06-4fbe-a58d-6ac31f1d58a8").trim().toLowerCase();

const GLOBALFOUNDRIES_EMPLOYEE_GROUP_ID =
  (process.env.NEXT_PUBLIC_GLOBALFOUNDRIES_GROUP_ID || "8c0c2643-30bc-4c48-a0d1-b7defd8b362d").trim().toLowerCase();

export const isMipsEmployeeEmail = (email?: string | null) =>
  !!email && email.trim().toLowerCase().endsWith("@mips.com");

// Emails eligible for the internal access-permission request flow.
// (Deliberately separate from isMipsEmployeeEmail: GlobalFoundries users are not agents.)
const INTERNAL_REQUEST_EMAIL_DOMAINS = ["@mips.com", "@globalfoundries.com"];

export const isInternalRequestEmail = (email?: string | null) => {
  const normalized = (email || "").trim().toLowerCase();
  return INTERNAL_REQUEST_EMAIL_DOMAINS.some((domain) => normalized.endsWith(domain));
};

// GlobalFoundries users are auto-added to a single baseline group on login
// (so MFA Conditional Access can exclude them). That membership alone shouldn't
// count as "having a group" for access-request-form eligibility purposes -
// treat it the same as having no groups at all.
export const hasNoEffectiveGroups = (groups?: string[] | null) => {
  if (!Array.isArray(groups)) return false;
  const nonBaselineGroups = groups.filter(
    (group) => (group || "").trim().toLowerCase() !== GLOBALFOUNDRIES_EMPLOYEE_GROUP_ID
  );
  return nonBaselineGroups.length === 0;
};

export const isMipsEmployeeGroup = (groups?: string[] | null) =>
  Array.isArray(groups) && groups.some((group) => {
    const normalized = (group || "").trim().toLowerCase();
    return normalized === MIPS_EMPLOYEE_GROUP_ID || normalized.includes("mips");
  });

export const isCustomerAccount = (accountType?: string | null) => normalize(accountType) === "customer";
export const isReadOnlyAgentAccount = (accountType?: string | null) => normalize(accountType) === "readonlyagent";
export const isFullAccessAgentAccount = (accountType?: string | null) => normalize(accountType) === "atlassian";

// Agent-level visibility (full access OR read-only) — same views as an agent sees.
export const isInternalAccount = (
  accountType?: string | null,
  email?: string | null,
  groups?: string[] | null,
) =>
  isFullAccessAgentAccount(accountType) ||
  isReadOnlyAgentAccount(accountType) ||
  isMipsEmployeeEmail(email) ||
  isMipsEmployeeGroup(groups);
