// Ticket Management TypeScript Types

export interface TicketOrganization {
  name: string;
  id?: string;
  serviceDeskId: string;
  description?: string;
  groupName?: string;
}

export interface TicketUser {
  displayName: string;
  emailAddress?: string;
}

export interface TicketRequestType {
  id: string;
  name: string;
  description?: string;
  helpText?: string;
  icon?: {
    id: string;
    url: string;
  };
}

export interface StatusTransition {
  fromStatus: string;
  toStatus: string;
  timestamp: string;
}

export interface Ticket {
  issueId: string;
  issueKey: string;
  summary: string;
  description?: string;
  status: string;
  priority: string;
  createdDate: string;
  updatedDate?: string;
  closedDate?: string;
  reporter?: TicketUser | string;
  assignee?: TicketUser | string;
  projectName?: string;
  organizations?: string[];
  requestType?: {
    id: string;
    name: string;
  };
  serviceDeskId?: string;
  productL1?: string;
  productL2?: string;
  siteId?: string;
  customLabels?: string[];
  caseNumber?: string;
  emailList?: string[];
  daysInStatus?: number | null;
  statusHistory?: StatusTransition[];
  occurredAt?: string | null;
}

export interface CreateTicketRequest {
  summary: string;
  description: string;
  requestTypeId: string;
  priority?: string;
  customFields?: Record<string, any>;
}

export interface TicketOrganizationResponse {
  success: boolean;
  organizations?: TicketOrganization[];
  message?: string;
}

export interface TicketsResponse {
  success: boolean;
  message?: string;
  organization: string;
  tickets: Ticket[];
  total: number;
  hasMore: boolean;
  offset: number;
  limit: number;
}

export interface TicketResponse {
  success: boolean;
  ticket: Ticket;
}

export interface TicketRequestTypesResponse {
  success: boolean;
  requestTypes: TicketRequestType[];
}

export interface CreateTicketResponse {
  success: boolean;
  message?: string;
  ticket?: Ticket;
}

export interface TicketUpdateData {
  fields?: {
    summary?: string;
    description?: any; // Atlassian Document Format (ADF) object
    assignee?: { accountId?: string };
    priority?: { id?: string; name?: string };
    labels?: string[];
    organizations?: number[];
    product_hierarchy?: { id: string; child?: { id: string } };
    internal_priority?: { id: string };
    support_request_type?: { id: string };
    [key: string]: any;
  };
  watchers?: {
    add?: string[];
    remove?: string[];
  };
  participants?: {
    add?: string[];
    remove?: string[];
  };
}

export interface UpdateTicketResponse {
  success: boolean;
  message?: string;
  ticket?: Ticket;
}

export interface TicketFilters {
  status?: string;
  priority?: string;
  search?: string;
}

export interface JiraActivityItem {
  id: string;
  author: TicketUser | string;
  created: string;
  items: {
    field: string;
    fieldtype?: string;
    from?: string;
    fromString?: string;
    to?: string;
    toString?: string;
  }[];
}

export interface TicketActivitiesResponse {
  success: boolean;
  activities: JiraActivityItem[];
}


type Change = {
  field: string;                // field name being changed
  from: string;                 // previous value
  to: string;                   // new value
};

export interface JiraLocalActivityLogType {
  activity_id: string;          // UUID
  ticket_id: string;            // e.g., "UN-186"
  username: string;
  email?: string;
  action: string;               // e.g., "UPDATE_TICKET"
  timestamp: string;            // ISO 8601 datetime

  metadata: {
    changes: Change[];
    summary: string[];
  }[];
  last_seen_at?: string;
};

export interface TicketTransition {
  id: string;
  name: string;
  to: {
    id: string;
    name: string;
    description: string;
  };
}

export interface TicketTransitionsResponse {
  success: boolean;
  transitions: TicketTransition[];
  message?: string;
}

export interface JiraConfig {
  service_desk_id: string;
  support_request_type_id: string;
  access_request_type_id: string;
  eval_request_type_id: string;
  training_request_type_id?: string;
  training_product_name?: string;
  can_approve_online_training?: boolean;
  eval_license_requester_group_id?: string;
  access_request_users_group_id?: string;
  training_video_access_group_id?: string | null;
  custom_fields: {
    organizations: string;
    product_hierarchy: string;
    internal_priority: string;
    support_request_type: string;
    eval_product: string;
    training_product?: string;
    request_participants: string;
    internal_cc: string;
    email_list?: string;
    case_number?: string;
    site_id?: string;
    tracking_number?: string;
    custom_labels?: string;
    occurred_at?: string;
  };
}

export interface JiraConfigResponse {
  success: boolean;
  config: JiraConfig;
}

export interface EvalEligibilityResponse {
  success?: boolean;
  canCreateEval: boolean;
  isJsmCustomer?: boolean;
  hasJsmOrganization?: boolean;
  inEvalLicenseRequesterGroup?: boolean;
  reason?: string;
}
