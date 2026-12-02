import { http } from "@/lib/http";
import { AttachmentEvent } from "@/config/constants";

function ssKey(ticketId: string, attachmentId: string, event: string) {
    return `att_log:${ticketId}:${attachmentId}:${event}`;
}

export function useAttachmentLogger(ticketId: string) {
    const logAttachmentEvent = async (
        attachment: { id: string; name: string; isGtc?: boolean },
        event: AttachmentEvent
    ) => {
        const key = ssKey(ticketId, attachment.id, event);
        let existing: { activityId: string; timestamp: string } | null = null;
        try { existing = JSON.parse(sessionStorage.getItem(key) || "null"); } catch { }

        if (existing) {
            http.patch('/api/jira/attachments/log-event', { ticket_id: ticketId, original_timestamp: existing.timestamp }).catch(() => {});
            return;
        }

        try {
            const res = await http.post('/api/jira/attachments/log-event', { ticket_id: ticketId, filename: attachment.name, attachment_id: attachment.id, event, is_gtc: !!attachment.isGtc});
            if (res.ok) {
                const { activity_id, timestamp } = await res.json();
                try { sessionStorage.setItem(key, JSON.stringify({ activityId: activity_id, timestamp })); } catch { }
            }
        } catch { }
    };

    return { logAttachmentEvent };
}
