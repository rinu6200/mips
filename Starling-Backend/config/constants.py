from config.settings import settings

INTERNAL_PRIORITY_CUSTOM_FIELD = settings.JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD
PRODUCT_L1_CUSTOM_FIELD = settings.JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD
ORGANIZATIONS_CUSTOM_FIELD = settings.JIRA_ORGANIZATIONS_CUSTOM_FIELD
SUPPORT_REQUEST_TYPE_CUSTOM_FIELD = settings.JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD
EVAL_PRODUCT_CUSTOM_FIELD = settings.JIRA_EVAL_PRODUCT_CUSTOM_FIELD
TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD = settings.JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD
EVAL_DURATION_CUSTOM_FIELD = settings.JIRA_EVAL_DURATION_CUSTOM_FIELD
EVAL_LICENSE_TYPE_CUSTOM_FIELD = settings.JIRA_EVAL_LICENSE_TYPE_CUSTOM_FIELD or settings.JIRA_GF_EVAL_LICENSE_TYPE_CUSTOM_FIELD
REQUEST_PARTICIPANTS_CUSTOM_FIELD = settings.JIRA_REQUEST_PARTICIPANTS_CUSTOM_FIELD
REQUEST_TYPE_CUSTOM_FIELD = settings.JIRA_REQUEST_TYPE_CUSTOM_FIELD
INTERNAL_CC_CUSTOM_FIELD = settings.JIRA_INTERNAL_CC_CUSTOM_FIELD
CASE_NUMBER_CUSTOM_FIELD = settings.JIRA_CASE_NUMBER_CUSTOM_FIELD
CASE_CLOSED_DATE_CUSTOM_FIELD = settings.JIRA_CASE_CLOSED_DATE_CUSTOM_FIELD
SITEID_CUSTOM_FIELD = settings.JIRA_SITEID_CUSTOM_FIELD
EMAIL_LIST_CUSTOM_FIELD = settings.JIRA_EMAIL_LIST_CUSTOM_FIELD
TRACKING_NUMBER_CUSTOM_FIELD = settings.JIRA_TRACKING_NUMBER_CUSTOM_FIELD
CUSTOM_LABELS_CUSTOM_FIELD = settings.JIRA_CUSTOM_LABELS_CUSTOM_FIELD 

CUSTOM_LABEL_MAX_LENGTH = 50
CUSTOM_LABELS_MAX_COUNT = 20
GF_EVAL_REQUEST_TYPE_ID = settings.JIRA_GF_EVAL_REQUEST_TYPE_ID
GF_EVAL_PRODUCT_CUSTOM_FIELD = settings.JIRA_GF_EVAL_PRODUCT_CUSTOM_FIELD
HOST_ID_CUSTOM_FIELD = settings.JIRA_GF_EVAL_HOST_ID_CUSTOM_FIELD
LICENSE_TYPE_CUSTOM_FIELD = EVAL_LICENSE_TYPE_CUSTOM_FIELD
DURATION_CUSTOM_FIELD = settings.JIRA_GF_EVAL_DURATION_CUSTOM_FIELD
CUSTOMER_LOGO_CUSTOM_FIELD = settings.JIRA_CUSTOMER_LOGO_FIELD_ID
SUPPORT_CASE_CUSTOM_FIELD = settings.JIRA_SUPPORT_CASE_FIELD_ID
OCCURRED_AT_CUSTOM_FIELD = settings.JIRA_OCCURRED_AT_FIELD_ID
LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD = settings.JIRA_LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD

RESTRICTED_ORG_AGENT_GROUP = "5f62c0f0-8360-49d9-b5ba-0c70ce726605" #Entra group id for group 'starling-jsm-restricted-org-agents'
RESTRICTED_LABEL = "restricted_org" #Label for restricted organizations
ACCOUNT_TYPE_AGENT = "atlassian"
ACCOUNT_TYPE_CUSTOMER = "customer"

# Blocked file extensions for uploads/attachments
BLOCKED_EXTENSIONS = {
    ".exe", ".dll", ".bin", ".cmd", ".msi", ".com", ".vbs",
    ".scr", ".pif", ".app", ".dmg", ".pkg",
    ".sys", ".jar", ".ps1", ".js", ".py", ".php", ".pl", ".rb"
}

# Attachment activity log event types
ATTACHMENT_VIEWED = "ATTACHMENT_VIEWED"
ATTACHMENT_DOWNLOADED = "ATTACHMENT_DOWNLOADED"
ATTACHMENTS_DOWNLOADED_ALL = "ATTACHMENTS_DOWNLOADED_ALL"

EMAIL_LIST_MAX_COUNT = 10
EMAIL_LIST_ALLOWED_DOMAINS = {"globalfoundries.com", "gf.com", "mips.com"}
EVAL_LICENSE_PARENT_ACCOUNT_ID = "EVAL_LICENSE"

SENT_BACK_FOR_REWORK = "sent back to requestor for rework"
RESUBMITTED_FOR_REVIEW = "resubmitted for review"
# Statuses only a trade-compliance user may move a request into.
GTC_ONLY_TARGET_STATUSES = {
    "gtc awaiting information",
    SENT_BACK_FOR_REWORK,
}
# Statuses only a trade-compliance user may move a request out of.
# "Sent back to requestor for rework" is handled separately so the requestor can resubmit.
GTC_ONLY_SOURCE_STATUSES = {
    "pending trade compliance approval",
    "more info req'd",
    "gtc awaiting information",
}
PENDING_ONLINE_TRAINING_APPROVAL = "pending online-training approval"
ONLINE_TRAINING_APPROVED = "online-training approved"
CHANGELOG_FIELDS_IGNORED = {
    "status", "assignee", "attachment", "rank", "labels", "reporter", "priority",
    "resolution", "issuetype", "link", "watches", "worklog", "comment", "description",
    "component", "components", "fix version", "fix versions", "sprint", "parent",
}

# Jira ADF comment/description limits
JIRA_ADF_MAX_CHARS = 32767
MAX_COMMENT_FILE_SIZE_BYTES = 1 * 1024 * 1024 * 1024
COMMENT_FILE_CHUNK_SIZE = 1 * 1024 * 1024

# Graph lookup timeout when backfilling legacy comment author emails
LEGACY_AUTHOR_EMAIL_TIMEOUT_SECONDS = 3.0
