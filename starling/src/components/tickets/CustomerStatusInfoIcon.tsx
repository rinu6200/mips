"use client";

import React from "react";
import { Info } from "lucide-react";
import { RichTooltip } from "@/components/ui";

const nr = (who: string) => (
    <><br /><strong>Next Response: {who}</strong></>
);

export const STATUS_EXPLANATIONS: Record<string, React.ReactNode> = {
    // Standard Support Case Statuses
    new: <>The case has been submitted and is awaiting initial review and assignment by the Customer Success Team.{nr("Customer Success Team")}</>,
    open: <>The case is open and queued for investigation by the Customer Success Team.{nr("Customer Success Team")}</>,
    "in progress": <>The Customer Success Team is actively investigating the issue and working toward a resolution.{nr("Customer Success Team")}</>,
    "waiting for customer": "The Customer Success Team has asked a question and needs the customer's response before proceeding.",
    "waiting on customer": "The Customer Success Team has asked a question and needs the customer's response before proceeding.",
    "waiting for customer ack": "The Customer Success Team believes the issue is resolved and is waiting for the customer's confirmation before closing the case.",
    "waiting on customer ack": "The Customer Success Team believes the issue is resolved and is waiting for the customer's confirmation before closing the case.",
    "waiting on engineering": <>The case has been escalated to internal engineering for investigation or a fix.{nr("Engineering / Customer Success Team")}</>,
    "waiting for engineering": <>The case has been escalated to internal engineering for investigation or a fix.{nr("Engineering / Customer Success Team")}</>,
    reopen: <>The case has been reopened and is awaiting further investigation by the Customer Success Team.{nr("Customer Success Team")}</>,
    reopened: <>The case has been reopened and is awaiting further investigation by the Customer Success Team.{nr("Customer Success Team")}</>,
    resolved: "The Customer Success Team has provided a resolution for the issue, awaiting customer confirmation or closure.",
    fixed: "The Customer Success Team has provided a fix for the issue, awaiting customer confirmation or closure.",
    closed: "The case is resolved and closed. No further response is needed unless reopened.",
    done: "The case is resolved and closed. No further response is needed unless reopened.",
    completed: "The case is completed and closed. No further response is needed unless reopened.",
    rejected: "The case has been reviewed and declined or closed without implementation. No further response is needed.",
    declined: "The case has been reviewed and declined or closed without implementation. No further response is needed.",
    canceled: "The case has been canceled. No further response is needed.",
    cancelled: "The case has been canceled. No further response is needed.",

    // Evaluation & Compliance Workflow Statuses
    "pending trade compliance approval": <>The request is awaiting Trade Compliance review and approval.{nr("Trade Compliance")}</>,
    "trade compliance approval": <>The request is awaiting Trade Compliance review and approval.{nr("Trade Compliance")}</>,
    "trade compliance approved": <>Trade compliance approval has been granted.{nr("Customer Success Team / Operations")}</>,
    "gtc awaiting information": <>The Trade Compliance team requires additional information before proceeding.{nr("Requester")}</>,
    "more info req'd": <>The Trade Compliance team requires additional information before proceeding.{nr("Requester")}</>,
    "more info reqd": <>The Trade Compliance team requires additional information before proceeding.{nr("Requester")}</>,
    "more info required": <>The Trade Compliance team requires additional information before proceeding.{nr("Requester")}</>,
    "pending bu approval": <>The request is awaiting Business Unit review and approval.{nr("BU Approver")}</>,
    "bu approval": <>The request is awaiting Business Unit review and approval.{nr("BU Approver")}</>,
    "pending 3p approval": <>The request is awaiting third-party review and approval.{nr("Approver")}</>,
    "pending product approval": <>The request is awaiting product management approval.{nr("Product Approver")}</>,
    "sent back to requestor for rework": <>The request has been sent back to the requester for rework or updates.{nr("Requester")}</>,
    "resubmitted for review": <>The request has been updated and resubmitted for review.{nr("Reviewer")}</>,

    // Online Training Workflow Statuses
    "pending online-training approval": <>The request is awaiting Online Training Business Unit review and approval.{nr("BU Approver")}</>,
    "online-training approved": <>The Online Training request has been approved and access provisioning is underway.{nr("Customer Success Team / Operations")}</>,
    "waiting for info": <>Additional information has been requested from the requester before proceeding.{nr("Requester")}</>,
};

/** Plain-text version of STATUS_EXPLANATIONS for use in non-JSX contexts (e.g. data models). */
export const STATUS_EXPLANATIONS_TEXT: Record<string, string> = {
    new: "The case has been submitted and is awaiting initial review and assignment by the Customer Success Team. Next Response: Customer Success Team",
    open: "The case is open and queued for investigation by the Customer Success Team. Next Response: Customer Success Team",
    "in progress": "The Customer Success Team is actively investigating the issue and working toward a resolution. Next Response: Customer Success Team",
    "waiting for customer": "The Customer Success Team has asked a question and needs the customer's response before proceeding.",
    "waiting on customer": "The Customer Success Team has asked a question and needs the customer's response before proceeding.",
    "waiting for customer ack": "The Customer Success Team believes the issue is resolved and is waiting for the customer's confirmation before closing the case.",
    "waiting on customer ack": "The Customer Success Team believes the issue is resolved and is waiting for the customer's confirmation before closing the case.",
    "waiting on engineering": "The case has been escalated to internal engineering for investigation or a fix. Next Response: Engineering / Customer Success Team",
    "waiting for engineering": "The case has been escalated to internal engineering for investigation or a fix. Next Response: Engineering / Customer Success Team",
    reopen: "The case has been reopened and is awaiting further investigation by the Customer Success Team. Next Response: Customer Success Team",
    reopened: "The case has been reopened and is awaiting further investigation by the Customer Success Team. Next Response: Customer Success Team",
    resolved: "The Customer Success Team has provided a resolution for the issue, awaiting customer confirmation or closure.",
    fixed: "The Customer Success Team has provided a fix for the issue, awaiting customer confirmation or closure.",
    closed: "The case is resolved and closed. No further response is needed unless reopened.",
    done: "The case is resolved and closed. No further response is needed unless reopened.",
    completed: "The case is completed and closed. No further response is needed unless reopened.",
    rejected: "The case has been reviewed and declined or closed without implementation. No further response is needed.",
    declined: "The case has been reviewed and declined or closed without implementation. No further response is needed.",
    canceled: "The case has been canceled. No further response is needed.",
    cancelled: "The case has been canceled. No further response is needed.",
    "pending trade compliance approval": "The request is awaiting Trade Compliance review and approval. Next Response: Trade Compliance",
    "trade compliance approval": "The request is awaiting Trade Compliance review and approval. Next Response: Trade Compliance",
    "trade compliance approved": "Trade compliance approval has been granted. Next Response: Customer Success Team / Operations",
    "gtc awaiting information": "The Trade Compliance team requires additional information before proceeding. Next Response: Requester",
    "more info req'd": "The Trade Compliance team requires additional information before proceeding. Next Response: Requester",
    "more info reqd": "The Trade Compliance team requires additional information before proceeding. Next Response: Requester",
    "more info required": "The Trade Compliance team requires additional information before proceeding. Next Response: Requester",
    "pending bu approval": "The request is awaiting Business Unit review and approval. Next Response: BU Approver",
    "bu approval": "The request is awaiting Business Unit review and approval. Next Response: BU Approver",
    "pending 3p approval": "The request is awaiting third-party review and approval. Next Response: Approver",
    "pending product approval": "The request is awaiting product management approval. Next Response: Product Approver",
    "sent back to requestor for rework": "The request has been sent back to the requester for rework or updates. Next Response: Requester",
    "resubmitted for review": "The request has been updated and resubmitted for review. Next Response: Reviewer",
    "pending online-training approval": "The request is awaiting Online Training Business Unit review and approval. Next Response: BU Approver",
    "online-training approved": "The Online Training request has been approved and access provisioning is underway. Next Response: Customer Success Team / Operations",
    "waiting for info": "Additional information has been requested from the requester before proceeding. Next Response: Requester",
};

function lookupByKey<T>(map: Record<string, T>, status: string): T | undefined {
    if (map[status]) return map[status];
    for (const [statusKey, value] of Object.entries(map)) {
        if (status === statusKey || status.startsWith(statusKey)) return value;
    }
    return undefined;
}

/** Returns plain text — safe to assign to `string | undefined` fields. */
export function getCustomerStatusExplanationText(status?: string | null): string | undefined {
    if (!status) return undefined;
    const key = status.trim().toLowerCase().replace(/\s+/g, " ");
    if (key.includes("customer ack")) return STATUS_EXPLANATIONS_TEXT["waiting for customer ack"];
    if (key === "waiting for customer" || key === "waiting on customer") return STATUS_EXPLANATIONS_TEXT["waiting for customer"];
    return lookupByKey(STATUS_EXPLANATIONS_TEXT, key);
}

export function getCustomerStatusExplanation(status?: string | null): React.ReactNode | undefined {
    if (!status) return undefined;
    const key = status.trim().toLowerCase().replace(/\s+/g, " ");
    if (key.includes("customer ack")) {
        return STATUS_EXPLANATIONS["waiting for customer ack"];
    }
    if (key === "waiting for customer" || key === "waiting on customer") {
        return STATUS_EXPLANATIONS["waiting for customer"];
    }
    return lookupByKey(STATUS_EXPLANATIONS, key);
}

export function CustomerStatusInfoIcon({
    status,
    className,
    wrapperClassName,
}: {
    status: string;
    className?: string;
    wrapperClassName?: string;
}) {
    const explanation = getCustomerStatusExplanation(status);
    if (!explanation) return null;

    return (
        <RichTooltip
            content={explanation}
            position="top"
            wrapperClassName={`inline-flex shrink-0 ${wrapperClassName || ""}`}
        >
            <span
                data-testid="status-info-icon"
                className={`inline-flex shrink-0 text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 ${className || ""}`}
                aria-label={`What ${status} means`}
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                }}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <Info className="h-4 w-4" aria-hidden />
            </span>
        </RichTooltip>
    );
}

export { CustomerStatusInfoIcon as TicketStatusInfoIcon };
export { getCustomerStatusExplanation as getTicketStatusExplanation };
