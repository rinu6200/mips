/**
 * Application-wide constants
 */

// ---------------------------------------------------------------------------
// Jira Request Type IDs
// These IDs correspond to the Jira Service Management request types.
// Update if the Jira project configuration changes.
// ---------------------------------------------------------------------------
export const JIRA_EVAL_REQUEST_TYPE_ID = process.env.JIRA_EVAL_REQUEST_TYPE_ID || "";
export const JIRA_SUPPORT_REQUEST_TYPE_ID = process.env.JIRA_SUPPORT_REQUEST_TYPE_ID || "";
export const JIRA_ACCESS_REQUEST_TYPE_ID = process.env.JIRA_ACCESS_REQUEST_TYPE_ID || "";
export const JIRA_PROJECT_KEY = process.env.NEXT_PUBLIC_JIRA_PROJECT_KEY || "UN";

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Jira Base URL
// Used for linking to Jira tickets.
// Picked from AWS Secrets Manager variable JIRA_BROWSE_URL.
// ---------------------------------------------------------------------------
const rawJiraBase =
    process.env.JIRA_BROWSE_URL ||
    process.env.NEXT_PUBLIC_JIRA_BROWSE_URL ||
    process.env.NEXT_PUBLIC_JIRA_BASE_URL ||
    process.env.JIRA_BASE_URL ||
    '';

const cleanJiraBase = rawJiraBase.trim().replace(/\/+$/, '');

export const JIRA_BROWSE_URL = cleanJiraBase
    ? (cleanJiraBase.endsWith('/browse') ? cleanJiraBase : `${cleanJiraBase}/browse`)
    : '';

export const ADMIN_PANEL_ALLOWED_GROUP_IDS = [
    process.env.NEXT_PUBLIC_ADMIN_GROUP_ID?.trim(),
    process.env.NEXT_PUBLIC_READ_ONLY_ADMIN_GROUP_ID?.trim(),
].filter((id): id is string => Boolean(id));

export const BLOCKED_EXTENSIONS = [
    ".exe", ".dll", ".bin", ".cmd", ".msi", ".com", ".vbs",
    ".scr", ".pif", ".app", ".dmg", ".pkg",
    ".sys", ".jar", ".ps1"
];

// ---------------------------------------------------------------------------
// Attachment activity log event types
// ---------------------------------------------------------------------------
export const ATTACHMENT_EVENT = {
    VIEWED: "ATTACHMENT_VIEWED",
    DOWNLOADED: "ATTACHMENT_DOWNLOADED",
    DOWNLOADED_ALL: "ATTACHMENTS_DOWNLOADED_ALL",
} as const;

export type AttachmentEvent = typeof ATTACHMENT_EVENT[keyof typeof ATTACHMENT_EVENT];
// ---------------------------------------------------------------------------

export const HIDDEN_EVAL_PRODUCT_LABELS = [
    "ARC nSIM",
    "ARC Processor Online Trainings",
];

// ---------------------------------------------------------------------------
// Session keys
// ---------------------------------------------------------------------------
export const LOGIN_SESSION_GUARD_KEY = "dd_login_tracked";
export const BACKEND_USER_SESSION_KEY = "starling_backend_user";
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Account types
// ---------------------------------------------------------------------------
export const ACCOUNT_TYPE_CUSTOMER = "customer";
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// RUM action events
// ---------------------------------------------------------------------------
export const RUM_ACTION_EVENTS = {
    TROPOS_REQUEST_SUBMITTED: "tropos_request_submitted",
    TROPOS_REQUEST_CANCELLED: "tropos_request_cancelled",
    TROPOS_ARTIFACT_DOWNLOADED: "tropos_artifact_downloaded",
    ARTICLE_VIEWED: "article_viewed",
    DOCUMENT_VIEWED: "document_viewed",
    SUPPORT_TICKET_CREATED: "support_ticket_created",
    SUPPORT_TICKET_STATE: "support_ticket_state",
    EVAL_TICKET_CREATED: "eval_ticket_created",
    EVAL_TICKET_STATE: "eval_ticket_state",
    ACCESS_TICKET_CREATED: "access_ticket_created",
    ACCESS_TICKET_STATE: "access_ticket_state",
    GF_EVAL_TICKET_STATE: "gf_eval_ticket_state",
    GF_EVAL_TICKET_CREATED: "gf_eval_ticket_created",
    TRAINING_TICKET_CREATED: "training_ticket_created",
    TRAINING_TICKET_STATE: "training_ticket_state",
    ATTACHMENT_EXTERNAL_UPLOAD_CONFIRMED: "attachment_external_upload_confirmed",
    ATTACHMENT_EXTERNAL_UPLOAD_CANCELLED: "attachment_external_upload_cancelled",
    DOWNLOAD_HUB_SITE_VISITED: "download_hub_site_visited",
    DOWNLOAD_HUB_SITE_LOAD: "download_hub_site_load",
}

// ---------------------------------------------------------------------------

// Shown to agents before an attachment is uploaded somewhere external parties can see it:
// Attachments tab, public comments, ticket creation and description edits. Not shown to customers
// or for internal notes.
export const EXTERNAL_ATTACHMENT_CONFIRM = {
    message: "Uploading this attachment will make it visible to external parties who have access to this request. Do you wish to proceed to attach this file?",
    confirmText: "Yes, attach",
    cancelText: "Cancel"
}
