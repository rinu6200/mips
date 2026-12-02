/**
 * Email List Validator Utility
 * Validates emails for CC field with domain restrictions
 */

const ALLOWED_DOMAINS = ['@globalfoundries.com', '@gf.com', '@mips.com'];
const MAX_EMAILS = 10;

export interface EmailValidationResult {
    valid: boolean;
    errors: string[];
    normalizedEmails: string[];
}

/**
 * Validates email list with domain and count restrictions
 * @param input - Comma-separated email string
 * @returns Validation result with errors and normalized emails
 */
export function validateEmailList(input: string): EmailValidationResult {
    const errors: string[] = [];
    const normalizedEmails: string[] = [];

    if (!input || input.trim() === '') {
        return { valid: true, errors: [], normalizedEmails: [] };
    }

    // Split and normalize
    const emails = input
        .split(',')
        .map(e => e.trim().toLowerCase())
        .filter(e => e.length > 0);

    // Check max count
    if (emails.length > MAX_EMAILS) {
        errors.push(`Maximum ${MAX_EMAILS} emails allowed. You have ${emails.length}.`);
    }

    // Validate each email
    const seenEmails = new Set<string>();
    for (const email of emails) {
        // Basic email format
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            errors.push(`Invalid email format: ${email}`);
            continue;
        }

        // Domain check
        const hasDomain = ALLOWED_DOMAINS.some(domain => email.endsWith(domain));
        if (!hasDomain) {
            errors.push(
                `Email "${email}" not allowed. Only ${ALLOWED_DOMAINS.map(d => d.slice(1)).join(', ')} domains are permitted.`
            );
            continue;
        }

        // Deduplication
        if (!seenEmails.has(email)) {
            normalizedEmails.push(email);
            seenEmails.add(email);
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        normalizedEmails
    };
}

/**
 * Formats email array to CSV format for Jira
 * @param emails - Array of validated emails
 * @returns Comma-separated string
 */
export function formatEmailListForJira(emails: string[]): string {
    return emails.join(', ');
}

/**
 * Parses email CSV from Jira to array
 * @param csv - Comma-separated email string from Jira
 * @returns Array of emails
 */
export function parseEmailListFromJira(csv: string | string[] | null | undefined): string[] {
    if (!csv) return [];
    if (Array.isArray(csv)) {
        return csv.map(e => String(e).trim().toLowerCase()).filter(e => e.length > 0);
    }
    return csv
        .split(',')
        .map(e => e.trim().toLowerCase())
        .filter(e => e.length > 0);
}

/**
 * Gets max emails allowed
 */
export function getMaxEmailsLimit(): number {
    return MAX_EMAILS;
}

/**
 * Gets allowed email domains
 */
export function getAllowedEmailDomains(): string[] {
    return ALLOWED_DOMAINS;
}
