/**
 * Email domain to Entra ID group mappings (based on your proven system)
 * This follows the same architecture as your previous server/groupMappings.js
 * SECURITY: Implements strict email validation and domain verification
 */

// Allowed MIPS domains for automatic assignment (exact match only)
// NOTE: Per current policy, only @mips.com users are auto-mapped.
const ALLOWED_MIPS_DOMAINS = new Set([
  'mips.com',
]);

// Future domain support reference (keep commented unless policy changes):
// const ALLOWED_PARTNER_DOMAINS = new Set([
//   'siemens.com',
//   'microsoft.com',
//   // 'intel.com',
// ]);

/**
 * Define which email domains should be treated as internal users (created directly)
 * vs external users (invited as guests)
 */
export const INTERNAL_DOMAINS = Array.from(ALLOWED_MIPS_DOMAINS);

export interface GroupMapping {
  emailPattern: string | RegExp;
  groupId: string;
  groupName: string;
  description: string;
}

/**
 * Validate email format (prevents injection attacks)
 */
function isValidEmail(email: string): boolean {
  if (!email || email.length > 320) return false; // RFC 5321 max length
  
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  
  // Must have exactly one @
  if (email.split('@').length !== 2) return false;
  
  // Check basic format
  if (!emailRegex.test(email)) return false;
  
  // Check for suspicious characters
  if (/[\x00\n\r\t]/.test(email)) return false;
  
  return true;
}

/**
 * Safely extract domain from email
 */
function extractDomain(email: string): string | null {
  /* istanbul ignore next: defensive check redundant with caller isValidEmail guard */
  if (!isValidEmail(email)) {
    console.warn('[SECURITY] Invalid email format rejected:', email);
    return null;
  }
  
  const parts = email.toLowerCase().trim().split('@');
  
  if (parts.length !== 2) return null;
  
  const domain = parts[1];
  
  // Validate domain
  if (!domain || domain.length > 253) return null; // RFC 1035 max domain length
  if (domain.startsWith('-') || domain.endsWith('-')) return null;
  if (domain.startsWith('.') || domain.endsWith('.')) return null;
  if (!domain.includes('.')) return null; // Must have at least one dot
  
  return domain;
}

/**
 * Get domain-based mappings dynamically (reads from process.env at runtime)
 * This maintains compatibility with your existing environment variable approach
 */
export function getDomainMappings(): { [domain: string]: string[] } {
  const mappings: { [domain: string]: string[] } = {};
  
  // MIPS domains (only exact matches from ALLOWED_MIPS_DOMAINS)
  const mipsGroupId = process.env.GROUP_MIPS_COM || process.env.MIPS_USER_GROUP_ID;
  if (mipsGroupId) {
    ALLOWED_MIPS_DOMAINS.forEach(domain => {
      mappings[domain] = [mipsGroupId];
    });
  }

  // Future partner-domain mapping example (disabled by default):
  // if (process.env.GROUP_SIEMENS_COM) {
  //   mappings['siemens.com'] = [process.env.GROUP_SIEMENS_COM];
  // }
  // if (process.env.GROUP_MICROSOFT_COM) {
  //   mappings['microsoft.com'] = [process.env.GROUP_MICROSOFT_COM];
  // }
  
  return mappings;
}

/**
 * Email-specific mappings (exact email match for special cases)
 * Same as your original emailMappings object
 */
export const EMAIL_MAPPINGS: { [email: string]: string[] } = {
  // Special email cases - users who need multiple groups or special access
  // Examples (uncomment and modify as needed):
  
  // Admin users get both admin and regular user access
  // 'admin@mips.com': [process.env.ADMIN_GROUP_ID, process.env.MIPS_USER_GROUP_ID].filter(Boolean),
  
  // Contractors get special contractor group
  // 'contractor@mips.com': [process.env.CONTRACTOR_GROUP_ID].filter(Boolean),
  
  // Cross-company collaboration - user from partner gets access to MIPS resources
  // 'partner@siemens.com': [process.env.MIPS_USER_GROUP_ID, process.env.SIEMENS_USER_GROUP_ID].filter(Boolean),
};

/**
 * Helper function to get group IDs for a given email
 * SECURITY: Implements strict email validation and exact domain matching
 */
export function getGroupsForEmail(email: string): string[] {
  if (!email) return [];
  
  // Validate email format (prevents injection attacks)
  if (!isValidEmail(email)) {
    console.warn('[SECURITY] Invalid email format rejected:', email);
    return [];
  }
  
  const emailLower = email.toLowerCase();
  const groups: string[] = [];

  // Check exact email match first (highest priority)
  if (EMAIL_MAPPINGS[emailLower]) {
    groups.push(...EMAIL_MAPPINGS[emailLower]);
  }

  // Extract domain safely
  const domain = extractDomain(emailLower);
  
  if (!domain) {
    console.warn('[SECURITY] Could not extract valid domain from:', email);
    return [];
  }

  // Check domain match (company-specific groups) - EXACT match only
  const domainMappings = getDomainMappings();
  if (domainMappings[domain]) {
    groups.push(...domainMappings[domain]);

  } else {
    // Future default-group fallback example (disabled by default):
    // if (process.env.GROUP_DEFAULT) {
    //   groups.push(process.env.GROUP_DEFAULT);
    // }

  }

  // Filter out undefined/null and deduplicate
  return [...new Set(groups.filter(Boolean))];
}

/**
 * Backward compatibility: Convert group IDs to GroupMapping format
 * This maintains compatibility with existing code that expects GroupMapping objects
 */
export function findGroupForEmail(email: string): { groupIds: string[]; groupNames: string[] } {
  const groupIds = getGroupsForEmail(email);
  const domain = email.toLowerCase().split('@')[1];
  
  // Generate descriptive group names based on environment variables
  const groupNames = groupIds.map(id => {
    if (id === process.env.GROUP_MIPS_COM || id === process.env.MIPS_USER_GROUP_ID) return 'mips-users';
    if (id === process.env.GROUP_SIEMENS_COM) return 'siemens-users';
    if (id === process.env.GROUP_MICROSOFT_COM) return 'microsoft-users';
    if (id === process.env.ADMIN_GROUP_ID) return 'admin-users';
    if (id === process.env.CONTRACTOR_GROUP_ID) return 'contractors';
    if (id === process.env.GROUP_DEFAULT) return 'default-users';
    if (id === process.env.BASE_GROUP_ID) return 'general-users';
    return `${domain}-users`; // Dynamic naming based on domain
  });
  
  return { groupIds, groupNames };
}