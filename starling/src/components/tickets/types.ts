/**
 * Represents a ticket attachment, either hosted in JSM or S3.
 */
export interface TicketAttachment {
    id: string;
    mediaId?: string;
    name: string;
    url: string;
    thumbnail?: string;
    size?: string;
    mimeType?: string;
    createdAt: string;
    timestamp?: number;
    /** Whether the attachment is restricted to Global Trade Compliance (GTC) team view only */
    isGtc?: boolean;
    /** Whether the attachment is an inline image embedded in descriptions, replies, or comments */
    isInline?: boolean;
    /** Location where the inline image was embedded, e.g. 'description' | 'comment' | 'both' */
    inlineLocation?: 'description' | 'comment' | 'both';
}

export interface TicketMessage {
    id: string;
    author: {
        initials: string;
        name: string;
        email?: string;
        organization?: string;
        backgroundColor: string;
    };
    isInternal?: boolean;
    timestamp: string;
    content: string;
    attachments?: TicketAttachment[];
    links?: { id: string; label: string; url: string }[];
    edited?: boolean;
}

export interface TicketTimeline {
    createdAt: string;
    updatedAt: string;
    closedAt?: string;
}

export interface TicketInsights {
    relatedTickets: number;
    knowledgeBaseArticles: number;
    attachmentsCount: number;
}

export interface ActivityItem {
    id: string;
    user: {
        name: string;
        initials: string;
        backgroundColor: string;
        isSystem?: boolean;
    };
    action: string;
    description: string;
    metadata?: string;
    timestamp: string;
}

export interface SolutionInsight {
    id: string;
    title: string;
    ticketId: string;
    status: {
        label: string;
        backgroundColor: string;
    };
    product: string;
    organization: string;
    createdAt: string;
    updatedAt: string;
    relationshipType: 'RELATIONSHIP' | 'DEPENDENCY' | 'SIMILARITY' | 'RELEVANCE';
    contextText: string;
}

export interface Metric {
    label: string;
    value: string;
    color?: "primary" | "neutral-900" | "neutral-400" | "pink-600";
}

export interface TeamMember {
    name: string;
    role: string;
    initials: string;
    backgroundColor: string;
    imageUrl?: string;
}

export interface Contact {
    name: string;
    role: string;
    initials: string;
    backgroundColor: string;
}

export interface TechnicalDetail {
    label: string;
    value: string;
}

export interface CustomerContextData {
    projectDescription: string;
    keyDetails: TechnicalDetail[];
    metrics: Metric[];
    mipsTeam: TeamMember[];
    customerInfo: {
        name: string;
        logoUrl: string;
        supportLevel: string;
    };
    primaryContacts: Contact[];
    technicalCards: {
        title: string;
        details: TechnicalDetail[];
    }[];
}

export interface TicketData {
    id: string;
    summary: string;
    title: string;
    status: string;
    statusCategory?: string;
    statusCategoryKey?: string;
    priority: string;
    priorityId?: string;
    assignee: { initials: string; name: string; email?: string; backgroundColor: string; id?: string };
    submitter: string;
    requester: string;
    requesterEmail?: string;
    requesterId?: string;
    organization: string;
    organizationId?: string;
    watchers: { initials: string; name: string; email?: string; backgroundColor: string; id?: string }[];
    internalCc?: { initials: string; name: string; email?: string; backgroundColor: string; id?: string }[];
    tags: string[];
    timeline: TicketTimeline;
    insights: TicketInsights;
    description: string;
    messages: TicketMessage[];
    attachments?: TicketAttachment[];
    activities?: ActivityItem[];
    solutionInsights?: {
        relatedTickets: SolutionInsight[];
        dependencies: SolutionInsight[];
        similarTickets: SolutionInsight[];
        relatedResources: SolutionInsight[];
    };
    productL1?: string;
    productL2?: string;
    evalLicenseProduct?: string;
    trainingProduct?: string;
    eccn?: { productId: string; eccn: string | null };
    internalPriority?: string;
    internalPriorityId?: string;
    requestType?: string;
    requestTypeId?: string;
    supportRequestType?: string;
    customerContext?: CustomerContextData;
    formData?: Record<string, string>;
    caseNumber?: number | null;
    siteId?: string | null;
    customLabels?: string[];
    trackingNumber?: string | null;
    emailList?: string[];
    gfEvalProduct?: string | string[] | null;
    licenseType?: string | null;
    duration?: string | number | null;
    hostId?: string | null;
    daysInStatus?: number | null;
    statusHistory?: StatusTransition[];
    occurredAt?: string | null;
}

export interface StatusTransition {
    fromStatus: string;
    toStatus: string;
    timestamp: string;
}
