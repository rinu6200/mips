/**
 * API Configuration
 * Centralized configuration for API endpoints
 * Points to Python FastAPI backend via Next.js proxy
 */

// Use relative URL to go through Next.js proxy (avoids CORS cookie issues)
const API_BASE_URL = ""; // Next.js proxy to FastAPI backend

export const API_ENDPOINTS = {
  HEALTH: `${API_BASE_URL}/api/health`,
  ACCESS_REQUEST: `${API_BASE_URL}/api/jira/access-request`,
  CHECK_PRIVATE_EMAIL: `${API_BASE_URL}/api/access-request/check-email`,
  ACCESS_PERMISSIONS_ME: `${API_BASE_URL}/api/access-permissions/me`,
  ACCESS_PERMISSIONS_CREATE: `${API_BASE_URL}/api/access-permissions/requests`,
  ACCESS_PERMISSIONS_APPROVALS: `${API_BASE_URL}/api/access-permissions/approvals`,
  ACCESS_PERMISSIONS_HISTORY: `${API_BASE_URL}/api/access-permissions/approvals/history`,
  ACCESS_PERMISSIONS_DECISION: `${API_BASE_URL}/api/access-permissions/approvals/decision`,
  ACCESS_PERMISSIONS_RETRY: `${API_BASE_URL}/api/access-permissions/approvals/retry`,
  AUTH_PROFILE: `${API_BASE_URL}/api/auth/profile`,
  AUTH_INVITATION_VERIFY: `${API_BASE_URL}/api/auth/invitation/verify`,
  AUTH_INVITATION_COMPLETE: `${API_BASE_URL}/api/auth/invitation/complete`,
  AUTH_REGISTRATION: `${API_BASE_URL}/api/auth/registration`,
  CHECK_ACCESS: `${API_BASE_URL}/api/check-access`,
  CHECK_USER_STATUS: `${API_BASE_URL}/api/check-user-status`,
  ONBOARD: `${API_BASE_URL}/api/onboard`,
  CHAT_CONFIGURATOR: (product: string) =>
    `${API_BASE_URL}/api/chat/configurator/${product}`,
  CONFIGURATOR_IP_ACCESS: `${API_BASE_URL}/api/configurator/ip-access`,
  CONFIGURATOR_PROJECTS: `${API_BASE_URL}/api/configurator/projects`,
  CONFIGURATOR_PROJECT: (projectId: string) =>
    `${API_BASE_URL}/api/configurator/projects/${encodeURIComponent(projectId)}`,
  CONFIGURATOR_CONFIGURATIONS: `${API_BASE_URL}/api/configurator/configurations`,
  CONFIGURATOR_CONFIGURATION: (configurationId: string) =>
    `${API_BASE_URL}/api/configurator/configurations/${encodeURIComponent(configurationId)}`,
  CONFIGURATOR_CONFIGURATION_DUPLICATE: (configurationId: string) =>
    `${API_BASE_URL}/api/configurator/configurations/${encodeURIComponent(configurationId)}/duplicate`,
  ADMIN_GROUPS: `${API_BASE_URL}/api/admin/groups`,
  ADMIN_GROUP_NAME: (groupId: string) => `${API_BASE_URL}/api/admin/groups/${groupId}/name`,
  ADMIN_SITE_NAMES_BATCH: `${API_BASE_URL}/api/admin/partner-groups/site-names`,
  ADMIN_CONTEXT: `${API_BASE_URL}/api/admin/context`,
  ADMIN_GROUP_MEMBER_COUNTS: `${API_BASE_URL}/api/admin/group-member-counts`,
  ADMIN_GROUP_MEMBERS: `${API_BASE_URL}/api/admin/group-members`,
  ADMIN_CREATE_GROUP: `${API_BASE_URL}/api/admin/create-group`,
  ADMIN_DELETE_GROUP: `${API_BASE_URL}/api/admin/delete-group`,
  ADMIN_GROUP_ADMIN_ASSIGNMENTS: `${API_BASE_URL}/api/admin/group-admin-assignments`,
  ADMIN_GROUP_ALLOWED_DOMAINS: `${API_BASE_URL}/api/admin/group-allowed-domains`,
  ADMIN_SET_GROUP_ADMIN_ASSIGNMENTS: `${API_BASE_URL}/api/admin/group-admin-assignments/set`,
  ADMIN_GROUP_MEMBERSHIP_REQUESTS: `${API_BASE_URL}/api/admin/group-membership-requests`,
  ADMIN_CREATE_GROUP_MEMBERSHIP_REQUEST: `${API_BASE_URL}/api/admin/group-membership-requests/create`,
  ADMIN_APPROVE_GROUP_MEMBERSHIP_REQUEST: `${API_BASE_URL}/api/admin/group-membership-requests/approve`,
  ADMIN_REJECT_GROUP_MEMBERSHIP_REQUEST: `${API_BASE_URL}/api/admin/group-membership-requests/reject`,
  ADMIN_USERS_SEARCH: `${API_BASE_URL}/api/admin/users-search`,
  ADMIN_ENTRA_CUSTOMER_SEARCH: `${API_BASE_URL}/api/admin/entra-customer-search`,
  ADMIN_ENTRA_CUSTOMER_PARTNER_GROUPS: `${API_BASE_URL}/api/admin/entra-customer-partner-groups`,
  ADMIN_ACTIVITY_LOGS: `${API_BASE_URL}/api/admin/activity-logs`,
  ADMIN_AGREEMENT_ACCEPTANCES: `${API_BASE_URL}/api/admin/agreement-acceptances`,
  ADMIN_ADD_USER: `${API_BASE_URL}/api/admin/add-user-to-group`,
  ADMIN_REMOVE_USER: `${API_BASE_URL}/api/admin/remove-user-from-group`,
  ADMIN_INVITE_USER: `${API_BASE_URL}/api/admin/invite-user`,
  ADMIN_CREATE_CUSTOMER_LOCAL: `${API_BASE_URL}/api/admin/create-customer-local-account`,
  ADMIN_RESEND_CUSTOMER_INVITATION: `${API_BASE_URL}/api/admin/resend-customer-invitation`,
  ADMIN_ASSIGN_GROUP_TO_APPLICATIONS: `${API_BASE_URL}/api/admin/assign-group-to-applications`,
  ADMIN_ASSIGN_ARTIFACTORY_PERMISSION_TO_GROUP: `${API_BASE_URL}/api/admin-artifactory-permission/assign-artifactory-permission-to-group`,
  ADMIN_REMOVE_ARTIFACTORY_PERMISSION_TO_GROUP: `${API_BASE_URL}/api/admin-artifactory-permission/remove-artifactory-permission-to-group`,
  ADMIN_GET_ARTIFACTORY_PERMISSION_OF_GROUP: `${API_BASE_URL}/api/admin-artifactory-permission/get-artifactory-permission-of-group`,
  ADMIN_REMOVE_GROUP_FROM_APPLICATIONS: `${API_BASE_URL}/api/admin/remove-group-from-applications`,
  ADMIN_GROUP_APPLICATION_STATUS: `${API_BASE_URL}/api/admin/group-application-status`,
  ADMIN_FNO_SITE_ACCOUNT_STATUS: `${API_BASE_URL}/api/admin/fno-site-account-status`,
  ADMIN_FNO_SITE_ACCOUNT_CREATE: `${API_BASE_URL}/api/admin/fno-site-account-create`,
  CREATE_TICKET: `${API_BASE_URL}/api/tickets`,
  LIST_TICKETS: `${API_BASE_URL}/api/tickets`,
  GET_TICKET: (id: string) => `${API_BASE_URL}/api/tickets/${id}`,
  UPDATE_TICKET: (id: string) => `${API_BASE_URL}/api/tickets/${id}`,
  DELETE_TICKET: (id: string) => `${API_BASE_URL}/api/tickets/${id}`,
  CREATE_CUSTOMER: `${API_BASE_URL}/api/customers`,
  KB_DOCUMENTS: `${API_BASE_URL}/api/documents`,
  KB_VIEW_BY_ID: (viewId: string) => `${API_BASE_URL}/api/view-id/${viewId}`,
  DOCUMENT_DETAILS: (viewId: string) => `${API_BASE_URL}/api/documents/${encodeURIComponent(viewId)}`,
  GET_ALL_ARTICLES: `${API_BASE_URL}/api/articles/index`,
  ARTICLE_DETAILS: (articleNumber: string) =>
    `${API_BASE_URL}/api/articles/${encodeURIComponent(articleNumber)}`,
  VIEW_ARTICLE: `${API_BASE_URL}/api/view-id/`,
  ENTITLEMENT_ORDERS_PAGINATED: `${API_BASE_URL}/api/fno/atlas/entitlement-orders-paginated`,
  SITE_IDS: `${API_BASE_URL}/api/fno/atlas/account-ids`,
  FNO_ENTITLEMENTS_BY_SITE: `${API_BASE_URL}/api/fno/atlas/entitlements-by-site`,
  FNO_ATLAS_PRODUCTS: `${API_BASE_URL}/api/fno/atlas/products`,
  FNO_ATLAS_PRODUCTS_COUNT: `${API_BASE_URL}/api/fno/atlas/products/count`,
  PRODUCT_BY_ID: `${API_BASE_URL}/api/fno/product`,
  FEATURE_FLAG: (feature: string, env: string) =>
    `${API_BASE_URL}/api/feature-flags/${feature}/${env}`,
  PRODUCT_MASTER: `${API_BASE_URL}/api/products/master`,
  PRODUCT_BOM: `${API_BASE_URL}/api/products/bom`,
  PRODUCT_BOF: `${API_BASE_URL}/api/products/bof`,
  PRODUCT_BOF_ALL: `${API_BASE_URL}/api/products/bof_all`,
  ARTIFACTORY_GET_TOKENS: `${API_BASE_URL}/api/artifactory-tokens/get-tokens`,
  ARTIFACTORY_CREATE_TOKENS: `${API_BASE_URL}/api/artifactory-tokens/create-token`,
  ARTIFACTORY_PARTNER_SHARE: (siteId: string) =>
    `${API_BASE_URL}/api/artifactory/partner-share?site_id=${encodeURIComponent(siteId)}`,
  NOTIFICATION_PREFERENCES:
    `${API_BASE_URL}/api/notification-preferences`,
  GET_NOTIFICATION_PREFERENCES: (accountId: string) =>
    `${API_BASE_URL}/api/notification-preferences/${accountId}`,
  CUSTOMER_MASTER: `${API_BASE_URL}/api/admin/customer-master`,
  TROPOS_REQUESTS: `${API_BASE_URL}/api/tropos/requests`,
  TROPOS_REQUEST: (id: string) => `${API_BASE_URL}/api/tropos/requests/${encodeURIComponent(id)}`,
  TROPOS_REQUEST_CANCEL: (id: string) =>
    `${API_BASE_URL}/api/tropos/requests/${encodeURIComponent(id)}/cancel`,
  TROPOS_REQUEST_ARTIFACT: (id: string) =>
    `${API_BASE_URL}/api/tropos/requests/${encodeURIComponent(id)}/artifact`,
  PRODUCT_BOF_BY_MATERIAL: (material: string) =>
    `${API_BASE_URL}/api/products/bof/by-material/${encodeURIComponent(material)}`,
};

export default API_BASE_URL;
