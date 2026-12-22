"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  AtSign,
  CheckCheck,
  CheckCircle2,
  Flag,
  LucideIcon,
  MessageSquare,
  Paperclip,
  PlusCircle,
  RefreshCw,
  Sparkles,
  UserCheck,
  XCircle,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Flex,
  Skeleton,
  Tabs,
  Text,
} from "@/components/ui";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationsRead,
  useNotificationFeed,
  useNotificationVisit,
} from "@/hooks/useNotifications";
import type { NotificationSource, PortalNotification } from "@/types/notifications";

type FilterId = "all" | NotificationSource;

const FILTER_TABS: { id: FilterId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "tickets", label: "Requests" },
];

const SOURCE_LABELS: Record<string, string> = {
  tickets: "Requests",
};

const CATEGORY_STYLES: Record<string, { icon: LucideIcon; color: string; bg: string }> = {
  ticket_created: { icon: PlusCircle, color: "text-status-info", bg: "bg-status-info/10" },
  ticket_comment: { icon: MessageSquare, color: "text-blue-500", bg: "bg-blue-500/10" },
  ticket_mention: { icon: AtSign, color: "text-violet-500", bg: "bg-violet-500/10" },
  ticket_status: { icon: RefreshCw, color: "text-status-info", bg: "bg-status-info/10" },
  request_approved: { icon: CheckCircle2, color: "text-status-success", bg: "bg-status-success/10" },
  request_rejected: { icon: XCircle, color: "text-status-danger", bg: "bg-status-danger/10" },
  request_sent_back: { icon: AlertTriangle, color: "text-status-warning", bg: "bg-status-warning/10" },
  ticket_attachment: { icon: Paperclip, color: "text-neutral-500", bg: "bg-neutral-500/10" },
  ticket_assigned: { icon: UserCheck, color: "text-teal-500", bg: "bg-teal-500/10" },
  ticket_priority: { icon: Flag, color: "text-amber-500", bg: "bg-amber-500/10" },
};

const DEFAULT_STYLE = CATEGORY_STYLES.ticket_status;

/** Only follow app-relative links, never absolute or protocol-relative URLs. */
export function isSafeInternalUrl(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") && !url.includes("\\");
}

export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  if (hours < 48) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

function WhatsNewSkeleton() {
  return (
    <div aria-hidden="true" data-testid="whats-new-skeleton">
      {[0, 1, 2].map((row) => (
        <Flex key={row} align="start" gap="md" className="px-5 py-4 border-b border-border last:border-b-0">
          <Skeleton circle width={36} />
          <div className="flex-1 space-y-2">
            <Skeleton height={14} className="w-3/5" />
            <Skeleton height={12} className="w-4/5" />
            <Skeleton height={10} className="w-1/4" />
          </div>
        </Flex>
      ))}
    </div>
  );
}

function NotificationRow({
  item,
  onOpen,
}: {
  item: PortalNotification;
  onOpen: (item: PortalNotification) => void;
}) {
  const style = CATEGORY_STYLES[item.category] ?? DEFAULT_STYLE;
  const Icon = style.icon;
  const navigable = isSafeInternalUrl(item.url);

  return (
    <li className="border-b border-border last:border-b-0">
      <button
        type="button"
        onClick={() => onOpen(item)}
        disabled={!navigable && item.read}
        aria-label={`${item.read ? "" : "Unread: "}${item.title}`}
        className={`w-full text-left flex items-start gap-3 px-5 py-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 ${
          item.read ? "hover:bg-neutral-50 dark:hover:bg-muted/40" : "bg-brand-primary/[0.04] hover:bg-brand-primary/[0.08]"
        } ${navigable ? "cursor-pointer" : "cursor-default"}`}
      >
        <span className={`relative shrink-0 p-2 rounded-full ${style.bg}`}>
          <Icon className={`w-5 h-5 ${style.color}`} aria-hidden="true" />
          {!item.read && (
            <span
              className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-brand-primary ring-2 ring-card"
              data-testid="unread-indicator"
            />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <Flex align="center" gap="xs" wrap="wrap">
            <Text
              size="sm"
              weight={item.read ? "medium" : "bold"}
              className={`break-words ${item.read ? "text-neutral-600" : "text-neutral-900"}`}
            >
              {item.title}
            </Text>
            {item.isNew && !item.read && (
              <Badge variant="info-light" size="xs">
                New
              </Badge>
            )}
          </Flex>
          {item.message && (
            <Text as="p" size="sm" color="neutral-500" className="mt-0.5 line-clamp-2 break-words">
              {item.message}
            </Text>
          )}
          <Text as="p" size="xs" color="neutral-400" className="mt-1">
            {SOURCE_LABELS[item.source] ?? item.source}
            {" · "}
            <time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>
              {formatRelativeTime(item.createdAt)}
            </time>
          </Text>
        </span>
      </button>
    </li>
  );
}

export function WhatsNewCard() {
  const router = useRouter();
  const [filter, setFilter] = useState<FilterId>("all");
  const visit = useNotificationVisit();
  // Wait for the visit to be recorded so "New" flags use the same boundary as the subtitle
  const feed = useNotificationFeed(filter === "all" ? undefined : filter, !visit.isPending);
  const markRead = useMarkNotificationsRead();
  const markAllRead = useMarkAllNotificationsRead();

  const pages = feed.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const firstPage = pages[0];
  const unreadCount = firstPage?.unreadCount ?? 0;
  const available = firstPage?.available ?? true;
  const previousVisitAt = firstPage?.previousVisitAt ?? visit.data?.previousVisitAt ?? null;

  const handleOpen = (item: PortalNotification) => {
    if (!item.read) markRead.mutate([item.id]);
    if (isSafeInternalUrl(item.url)) router.push(item.url);
  };

  const subtitle = previousVisitAt
    ? `Changes since your last visit on ${new Date(previousVisitAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })}`
    : "Updates on your requests";

  let body: React.ReactNode;
  if (feed.isPending) {
    body = <WhatsNewSkeleton />;
  } else if (feed.isError) {
    body = (
      <Flex direction="column" align="center" gap="sm" className="px-5 py-10 text-center" role="alert">
        <AlertTriangle className="w-8 h-8 text-status-warning" aria-hidden="true" />
        <Text size="sm" color="neutral-500">
          We couldn&apos;t load your updates.
        </Text>
        <Button variant="outline" size="sm" icon={RefreshCw} onClick={() => feed.refetch()}>
          Try again
        </Button>
      </Flex>
    );
  } else if (items.length === 0) {
    body = (
      <Flex direction="column" align="center" gap="xs" className="px-5 py-10 text-center">
        <Sparkles className="w-8 h-8 text-neutral-300" aria-hidden="true" />
        <Text weight="bold" size="sm" color="neutral-900">
          You&apos;re all caught up
        </Text>
        <Text size="sm" color="neutral-500">
          {available
            ? "Updates to your requests will appear here."
            : "Updates are not available yet. Please check back later."}
        </Text>
      </Flex>
    );
  } else {
    body = (
      <>
        <ul aria-label="Latest updates">
          {items.map((item) => (
            <NotificationRow key={item.id} item={item} onOpen={handleOpen} />
          ))}
        </ul>
        {feed.hasNextPage && (
          <Flex justify="center" className="px-5 py-3 border-t border-border">
            <Button
              variant="ghost"
              size="sm"
              isLoading={feed.isFetchingNextPage}
              onClick={() => feed.fetchNextPage()}
            >
              Show older updates
            </Button>
          </Flex>
        )}
      </>
    );
  }

  return (
    <Card aria-label="What's New">
      <CardHeader withBorder>
        <Flex direction="column" gap="0" className="min-w-0">
          <Flex align="center" gap="sm">
            <Sparkles className="w-5 h-5 text-brand-primary" aria-hidden="true" />
            <CardTitle>What&apos;s New</CardTitle>
            {unreadCount > 0 && (
              <Badge variant="primary-light" size="sm">
                {unreadCount} unread
              </Badge>
            )}
          </Flex>
          <Text size="xs" color="neutral-400" className="mt-1">
            {subtitle}
          </Text>
        </Flex>
        {unreadCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            icon={CheckCheck}
            aria-label="Mark all as read"
            onClick={() => markAllRead.mutate()}
            disabled={markAllRead.isPending}
          >
            <span className="hidden sm:inline">Mark all as read</span>
          </Button>
        )}
      </CardHeader>
      <div className="px-5 pt-3">
        <Tabs
          tabs={FILTER_TABS}
          activeTab={filter}
          onTabChange={(id) => setFilter(id as FilterId)}
          variant="pills"
        />
      </div>
      <CardContent noPadding>{body}</CardContent>
    </Card>
  );
}
