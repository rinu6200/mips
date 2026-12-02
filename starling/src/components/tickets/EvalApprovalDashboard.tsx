"use client";

import React from "react";
import { TicketData } from "./types";
import {
    ApprovalStage,
    ApprovalState,
    buildEvalApprovalStages,
    formatApprovalDuration,
    getStatusTransitions,
} from "@/utils/evalApproval";

interface EvalApprovalDashboardProps {
    ticket: TicketData;
    changelog: any;
}

function formatWhen(value?: string): string {
    if (!value) return "Unavailable";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    }).format(date);
}

function badgeClass(status: ApprovalState): string {
    if (status === "Approved") return "bg-green-100 text-green-800";
    if (status === "Pending" || status === "Awaiting information") return "bg-amber-100 text-amber-800";
    if (status === "Declined") return "bg-red-100 text-red-800";
    return "bg-muted text-muted-foreground";
}

function TimingRow({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="text-muted-foreground">{label}</span>
            <span className="text-right text-foreground">{value}</span>
        </div>
    );
}

function StageCard({ stage }: { stage: ApprovalStage }) {
    const started = formatWhen(stage.since);
    const ended = stage.completedAt ? formatWhen(stage.completedAt) : "Still waiting";
    const isWaiting = stage.status === "Pending" || stage.status === "Awaiting information";
    const isFinished = stage.status === "Approved" || stage.status === "Rework" || stage.status === "Declined";
    const durationLabel = isWaiting
        ? "Pending for"
        : stage.status === "Rework"
            ? "Time until rework"
            : "Time taken";

    return (
        <article className="rounded-lg border border-border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <h4 className="text-sm font-semibold text-foreground">{stage.name}</h4>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${badgeClass(stage.status)}`}>
                    {stage.status === "Pending" ? "Pending approval" : stage.status}
                </span>
            </div>

            {stage.status === "Not started" && (
                <div className="mt-3 space-y-1.5">
                    <TimingRow label="Started" value="Not started" />
                    <TimingRow label="Ended" value="Not started" />
                    <TimingRow label="Time taken" value="—" />
                    <p className="pt-1 text-xs text-muted-foreground">This approval has not started</p>
                </div>
            )}

            {stage.status === "Unavailable" && (
                <div className="mt-3 space-y-1.5">
                    <TimingRow label="Started" value={started} />
                    <TimingRow label="Ended" value="Unavailable" />
                    <TimingRow label="Time taken" value="Duration unavailable" />
                </div>
            )}

            {(isWaiting || isFinished) && (
                <div className="mt-3 space-y-1.5">
                    <TimingRow label="Started" value={started} />
                    <TimingRow label="Ended" value={isWaiting ? "Still waiting" : ended} />
                    <TimingRow
                        label={durationLabel}
                        value={formatApprovalDuration(stage.since, isWaiting ? undefined : stage.completedAt)}
                    />
                    {stage.status === "Declined" && (
                        <p className="pt-1 text-xs text-muted-foreground">Outcome: Declined</p>
                    )}
                    {stage.status === "Rework" && (
                        <p className="pt-1 text-xs text-muted-foreground">Outcome: Sent back for rework</p>
                    )}
                </div>
            )}
        </article>
    );
}

export function EvalApprovalDashboard({ ticket, changelog }: EvalApprovalDashboardProps) {
    const history = ticket.statusHistory?.length ? ticket.statusHistory : changelog;
    const stages = buildEvalApprovalStages(
        ticket.evalLicenseProduct,
        getStatusTransitions(history),
        ticket.status || ""
    );

    return (
        <section className="mb-6 rounded-xl border border-border bg-card p-4 text-foreground shadow-sm">
            <h3 className="mb-3 text-sm font-semibold">Approval stages</h3>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                {stages.map((stage) => (
                    <StageCard key={stage.name} stage={stage} />
                ))}
            </div>
        </section>
    );
}
