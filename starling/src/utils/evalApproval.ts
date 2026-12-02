export interface StatusTransition {
    created: string;
    from: string;
    to: string;
}

export type ApprovalState = "Pending" | "Awaiting information" | "Approved" | "Rework" | "Declined" | "Not started" | "Unavailable";

export interface ApprovalStage {
    name: string;
    status: ApprovalState;
    since?: string;
    completedAt?: string;
}

function normalize(value?: string | null): string {
    return (value || "").trim().toLowerCase();
}

function fromNormalizedHistory(entries: any[]): StatusTransition[] {
    return entries
        .map((item): StatusTransition | null => {
            const created = item?.timestamp || item?.created;
            if (!created) return null;
            const from = item.fromStatus ?? item.fromString ?? item.from ?? "";
            const to = item.toStatus ?? item.toString ?? item.to ?? "";
            if (!from && !to && !item.fromStatus && !item.toStatus) return null;
            return { created: String(created), from: String(from), to: String(to) };
        })
        .filter((transition): transition is StatusTransition => !!transition)
        .filter((transition) => !Number.isNaN(Date.parse(transition.created)))
        .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
}

export function getStatusTransitions(changelog: any): StatusTransition[] {
    if (!changelog) return [];

    if (Array.isArray(changelog?.statusHistory)) {
        return fromNormalizedHistory(changelog.statusHistory);
    }

    const histories: any[] = Array.isArray(changelog)
        ? changelog
        : Array.isArray(changelog?.histories)
            ? changelog.histories
            : Array.isArray(changelog?.values)
                ? changelog.values
                : [];

    if (
        histories.length > 0 &&
        histories.some((entry) => entry && ("fromStatus" in entry || "toStatus" in entry) && !entry.items)
    ) {
        return fromNormalizedHistory(histories);
    }

    return histories
        .flatMap((history: any): StatusTransition[] => {
            const items = Array.isArray(history?.items) ? history.items : [];
            const created = history?.created || history?.timestamp;
            if (!created) return [];
            return items
                .filter((entry: any) => normalize(entry?.field) === "status")
                .map((item: any) => ({
                    created: String(created),
                    from: item.fromString || item.from || "",
                    to: item.toString || item.to || "",
                }));
        })
        .filter((transition) => !Number.isNaN(Date.parse(transition.created)))
        .filter((transition) => !Number.isNaN(Date.parse(transition.created)))
        .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
}

const EXTERNAL_APPROVERS: { name: string; markers: string[] }[] = [
    { name: "NVIDIA", markers: ["nvidia", "vpu_orin", "vpu_thor"] },
    { name: "STMicroelectronics", markers: ["stmicroelectronics", "stxp"] },
    { name: "Onsemi", markers: ["onsemi", "lpdsp32"] },
    { name: "NXP", markers: ["nxp", "coolflux", "mrk3"] },
];

export function externalApproverName(product?: string | null): string | null {
    const label = normalize(product);
    const match = EXTERNAL_APPROVERS.find((approver) =>
        approver.markers.some((marker) => label.includes(marker))
    );
    return match?.name ?? null;
}

export function internalApprovalLabel(product?: string | null): string {
    const label = normalize(product);
    if (label.includes("asip programmer")) return "Internal approval (ASIP)";
    if (label.includes("metaware")) return "Internal approval (MetaWare)";
    return "Internal approval";
}

function isReworkStatus(status: string): boolean {
    return status.includes("rework") || status.includes("sent back");
}

function isDeclinedStatus(status: string): boolean {
    return status === "declined" || status === "rejected" || status === "cancelled" || status === "canceled";
}

const INTERNAL_OPEN_STATUSES = ["Pending BU Approval", "BU Approval", "Pending BU"];
const EXTERNAL_OPEN_STATUSES = [
    "Pending 3P Approval",
    "3P Approval",
    "Pending 3rd Party Approval",
    "3rd Party Approval",
];
const GTC_PENDING_STATUSES = [
    "Pending Trade Compliance Approval",
    "Trade Compliance Approval",
    "Pending GTC",
    "GTC Approval",
];
const GTC_AWAITING_STATUSES = ["GTC Awaiting Information", "More Info Req'd", "More Info Reqd"];

function statusIn(status: string, candidates: string[]): boolean {
    const value = normalize(status);
    return candidates.some((candidate) => value === normalize(candidate));
}

export function getApprovalStage(
    name: string,
    pendingStatuses: string[],
    transitions: StatusTransition[],
    currentStatus: string,
    awaitingStatuses: string[] = []
): ApprovalStage {
    const openStatuses = [...pendingStatuses, ...awaitingStatuses];
    const entries = transitions.filter((item) =>
        statusIn(item.to, openStatuses) && !statusIn(item.from, openStatuses)
    );
    const latestEntry = entries.at(-1);
    const waitingState: ApprovalState = statusIn(currentStatus, awaitingStatuses)
        ? "Awaiting information"
        : "Pending";

    if (!latestEntry) {
        if (statusIn(currentStatus, openStatuses)) {
            return { name, status: waitingState };
        }
        return { name, status: "Not started" };
    }

    if (statusIn(currentStatus, openStatuses)) {
        return {
            name,
            status: waitingState,
            since: latestEntry.created,
        };
    }

    const exit = [...transitions].reverse().find((item) =>
        statusIn(item.from, openStatuses) &&
        !statusIn(item.to, openStatuses) &&
        Date.parse(item.created) >= Date.parse(latestEntry.created)
    );

    if (!exit) {
        return { name, status: "Unavailable", since: latestEntry.created };
    }

    const nextStatus = normalize(exit.to);
    if (isReworkStatus(nextStatus)) {
        return { name, status: "Rework", since: latestEntry.created, completedAt: exit.created };
    }
    if (isDeclinedStatus(nextStatus)) {
        return { name, status: "Declined", since: latestEntry.created, completedAt: exit.created };
    }
    return { name, status: "Approved", since: latestEntry.created, completedAt: exit.created };
}

export function buildEvalApprovalStages(
    product: string | undefined,
    transitions: StatusTransition[],
    currentStatus: string
): ApprovalStage[] {
    const stages: ApprovalStage[] = [];
    const externalApprover = externalApproverName(product);
    if (externalApprover) {
        stages.push(getApprovalStage(
            `3rd party (${externalApprover})`,
            EXTERNAL_OPEN_STATUSES,
            transitions,
            currentStatus
        ));
    }
    stages.push(getApprovalStage(
        internalApprovalLabel(product),
        INTERNAL_OPEN_STATUSES,
        transitions,
        currentStatus
    ));
    stages.push(getApprovalStage(
        "GTC",
        GTC_PENDING_STATUSES,
        transitions,
        currentStatus,
        GTC_AWAITING_STATUSES
    ));
    return stages;
}

export function formatApprovalDuration(start?: string, end?: string): string {
    if (!start) return "Duration unavailable";
    const startMs = Date.parse(start);
    const endMs = end ? Date.parse(end) : Date.now();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
        return "Duration unavailable";
    }
    const totalSeconds = Math.floor((endMs - startMs) / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m ${seconds}s`;
    return `${seconds}s`;
}
