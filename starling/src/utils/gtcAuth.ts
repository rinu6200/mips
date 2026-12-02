/**
 * Global Trade Compliance (GTC) User Authentication and Authorization Utility.
 *
 * Checks user email against the authorized GTC user list specified in the
 * NEXT_PUBLIC_TRADE_COMPLIANCE_USERS environment variable.
 */

/**
 * Checks whether the given user email belongs to an authorized GTC team member.
 *
 * @param userEmail - Email address of the currently authenticated user.
 * @returns boolean - True if the user is in the GTC list, false otherwise.
 */
export function isGtcUser(userEmail?: string | null): boolean {
  if (!userEmail || typeof userEmail !== 'string') {
    return false;
  }

  const rawGtcUsers = process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS || "";
  const allowedEmails = rawGtcUsers
    .split(",")
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);

  return allowedEmails.includes(userEmail.trim().toLowerCase());
}
