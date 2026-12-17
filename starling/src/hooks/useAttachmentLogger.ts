import { http } from "@/lib/http";
import { AttachmentEvent, ATTACHMENT_EVENT } from "@/config/constants";
import { trackDatadogAction } from "@/lib/datadog";

function ssKey(ticketId: string, attachmentId: string, event: string) {
    return `att_log:${ticketId}:${attachmentId}:${event}`;
}

export function useAttachmentLogger(ticketId: string) {
    const logAttachmentEvent = async (
        attachment: { id: string; name: string; isGtc?: boolean },
        event: AttachmentEvent,
        individualAttachments?: { id: string; name: string; isGtc?: boolean }[]
    ) => {
        // RUM fires on every user action — de-dup is for the backend log only
        if (event !== ATTACHMENT_EVENT.VIEWED) {
            if (event === ATTACHMENT_EVENT.DOWNLOADED_ALL && individualAttachments?.length) {
                individualAttachments.forEach((file) => {
                    trackDatadogAction('attachment_downloaded', {
                        ticket_id: ticketId,
                        attachment_id: file.id,
                        filename: file.name,
                        is_gtc: !!file.isGtc,
                        event_type: event,
                    });
                });
            } else {
                trackDatadogAction('attachment_downloaded', {
                    ticket_id: ticketId,
                    attachment_id: attachment.id,
                    filename: attachment.name,
                    is_gtc: !!attachment.isGtc,
                    event_type: event,
                });
            }
        }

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
