import { FormState, NoSiteIdOption } from "../types/accessRequestTypes";
import { parse } from "tldts";

export const TLD_ERROR_MESSAGE =
  "Company/Institution Website must have a valid top-level domain (e.g. .com, .org, .co.uk).";
export const FORMAT_ERROR_MESSAGE = "Company/Institution Website must be a valid URL.";

export const isValidWebsiteBasic = (website: string): boolean => {
  if (!website || !website.trim()) return false;
  const trimmed = website.trim();
  if (trimmed.includes("@") || /\s/.test(trimmed)) return false;

  const websiteRegex =
    /^(https?:\/\/)?(www\.)?[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)*\.[a-zA-Z]{2,}(\/.*)?$/i;
  return websiteRegex.test(trimmed);
};

export const hasValidTld = (website: string): boolean => {
  if (!website || typeof website !== "string") return false;
  const trimmed = website.trim();
  if (!trimmed || trimmed.includes("@") || /\s/.test(trimmed)) return false;

  const parsed = parse(trimmed, { allowPrivateDomains: true });
  if (!parsed.domain || !parsed.publicSuffix) return false;
  return Boolean(parsed.isIcann || parsed.isPrivate);
};


export const isValidWebsite = (website: string): boolean => {
  if (!website || !website.trim()) return false;
  return getWebsiteValidationError(website) === undefined;
};


export const getWebsiteValidationError = (
  website: string,
  _options?: { isTyping?: boolean }
): string | undefined => {
  if (!website) {
    return undefined;
  }


  if (/^\s/.test(website)) {
    return "Company/Institution Website cannot start with spaces.";
  }

  const trimmed = website.trim();
  /* istanbul ignore next */
  if (!trimmed) {
    return undefined;
  }

  if (website.length > 255) {
    return "Company/Institution Website can't exceed 255 characters.";
  }

  if (/\s/.test(website) || website.includes("@")) {
    return FORMAT_ERROR_MESSAGE;
  }

  if (!isValidWebsiteBasic(trimmed)) {
    return FORMAT_ERROR_MESSAGE;
  }

  if (!hasValidTld(trimmed)) {
    return TLD_ERROR_MESSAGE;
  }

  return undefined;
};

/**
 * Checks if the rich text content is empty.
 * Rich content is NOT empty if there is text content, inline images, or attached files.
 */
export const isRichContentEmpty = (html: string, hasAttachments: boolean = false): boolean => {
  if (hasAttachments) return false;
  if (!html || html.trim() === "" || html.trim() === "<p></p>") return true;

  /* istanbul ignore next */
  if (typeof window === 'undefined') {
    const stripped = html.replace(/<[^>]*>/g, '').trim();
    const hasImages = html.includes('<img');
    return !stripped && !hasImages;
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const textContent = doc.body.textContent || '';
  const hasText = textContent.trim().length > 0;
  const hasImages = doc.querySelectorAll('img').length > 0;

  return !hasText && !hasImages;
};

/**
 * Checks if the rich text content has inline images that haven't been uploaded yet
 * (pasted/dropped images held as data: or blob: URLs). These become attachments on submit.
 * Pass includeJiraProxy when every /api/jira/attachments/ image is re-uploaded too, as on
 * ticket creation where there is no existing ticket for them to already belong to.
 */
export const hasNewInlineImages = (html: string, includeJiraProxy: boolean = false): boolean => {
  if (!html) return false;
  const pattern = includeJiraProxy
    ? /<img\b[^>]*\bsrc\s*=\s*["']?\s*(data:|blob:|\/api\/jira\/attachments\/)/i
    : /<img\b[^>]*\bsrc\s*=\s*["']?\s*(data:|blob:)/i;
  return pattern.test(html);
};

export const getSubmitDisabledState = (
  hasSiteId: boolean | null,
  noSiteIdOption: NoSiteIdOption,
  formState: FormState
) => {
  const sharedFieldsMissing =
    !formState.companyInstitutionName ||
    !formState.companyInstitutionWebsite;

  const websiteInvalid = !isValidWebsite(
    formState.companyInstitutionWebsite
  );

  // Eval License: requires company fields + product + evaluate description
  if (hasSiteId === false && noSiteIdOption === "evaluate") {
    return (
      !formState.evaluateDescription ||
      !formState.product ||
      sharedFieldsMissing ||
      websiteInvalid
    );
  }

  // Prospective Customer: requires company fields + other description (no product)
  if (hasSiteId === false && noSiteIdOption === "other") {
    return (
      !formState.otherDescription ||
      sharedFieldsMissing ||
      websiteInvalid
    );
  }

  // Site ID Request: requires access description only — Site ID itself is optional
  // (user may know they have one but not the exact value)
  if (hasSiteId === true) {
    return !formState.accessDescription;
  }

  return true;
};
