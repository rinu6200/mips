/** Update publishers; extend as new portal modules start publishing. */
export type NotificationSource = "tickets";

export type NotificationCategory =
  | "ticket_created"
  | "ticket_comment"
  | "ticket_mention"
  | "ticket_status"
  | "request_approved"
  | "request_rejected"
  | "request_sent_back"
  | "ticket_attachment"
  | "ticket_assigned"
  | "ticket_priority";

export interface PortalNotification {
  /** Opaque id; only meaningful to the notifications API. */
  id: string;
  source: NotificationSource | string;
  category: NotificationCategory | string;
  title: string;
  message: string;
  /** App-relative destination, or null if the server rejected it. */
  url: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  actorName?: string | null;
  createdAt: string;
  read: boolean;
  /** Created after the start of the user's previous visit. */
  isNew: boolean;
}

export interface NotificationFeedPage {
  items: PortalNotification[];
  nextCursor: string | null;
  unreadCount: number;
  previousVisitAt: string | null;
  /** False when the notification store is not provisioned in this environment. */
  available: boolean;
}

export interface NotificationVisitResult {
  previousVisitAt: string | null;
}
