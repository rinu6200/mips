"use client";

import React, { useState } from "react";
import { TicketData } from "./types";
import { Card, CardHeader, CardTitle, CardContent, Text, Space, Badge, Flex } from "../ui";
import { useTicketOptions } from "@/hooks/useTicketOptions";

interface GFEvalRequestDetailsProps {
    ticket: TicketData;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <Space direction="vertical" size="md" fullWidth className="mb-8">
            <Text size="sm" weight="bold" className="uppercase tracking-wide">
                {title}
            </Text>
            <Space direction="vertical" size="sm" fullWidth className="pl-1">
                {children}
            </Space>
        </Space>
    );
}

function Field({ label, value, numbered }: { label: string; value?: string | number | null | string[] | unknown[]; numbered?: boolean }) {
    let items: string[] = [];
    if (Array.isArray(value)) {
        items = (value as unknown[]).map(v => typeof v === 'object' && v !== null ? ((v as any).value || (v as any).label || (v as any).name || JSON.stringify(v)) : String(v)).filter(Boolean);
    } else if (typeof value === 'string' && value.trim()) {
        if (numbered && value.includes(',')) {
            items = value.split(',').map(v => v.trim()).filter(Boolean);
        } else if (numbered) {
            items = [value.trim()];
        }
    }

    if (numbered && items.length > 0) {
        return (
            <Space direction="vertical" size={4} fullWidth className="py-1">
                <Text size="xs" weight="medium" color="neutral-400" className="uppercase">{label}</Text>
                <ol className="list-decimal list-inside text-sm text-neutral-900 leading-relaxed space-y-1">
                    {items.map((item, idx) => (
                        <li key={idx} className="whitespace-pre-wrap">{item}</li>
                    ))}
                </ol>
            </Space>
        );
    }

    const stringVal = value !== undefined && value !== null ? (Array.isArray(value) ? value.join(", ") : String(value)) : "";
    const isHtml = stringVal && /<[a-z][\s\S]*>/i.test(stringVal);

    return (
        <Space direction="vertical" size={4} fullWidth className="py-1">
            <Text size="xs" weight="medium" color="neutral-400" className="uppercase">{label}</Text>
            {isHtml ? (
                <div
                    className="text-sm text-neutral-900 leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: stringVal }}
                />
            ) : (
                <Text size="sm" color="neutral-900" className="whitespace-pre-wrap leading-relaxed">
                    {stringVal && stringVal.trim() ? stringVal : <span className="text-neutral-300 italic">—</span>}
                </Text>
            )}
        </Space>
    );
}

/* Dead/unused AckField commented out for coverage:
function AckField({
    num,
    label,
    value,
}: {
    num: string;
    label: string;
    value: string;
}) {
    const isYes = value.trim().toLowerCase() === "yes";
    const isNo = value.trim().toLowerCase() === "no";
    const answered = isYes || isNo;

    return (
        <Flex align="start" gap="lg" className="py-1">
            <div className="mt-0.5 flex-shrink-0">
                <Badge variant={answered ? (isYes ? "success" : "danger") : "neutral"}>
                    {answered ? (isYes ? "Yes" : "No") : "?"}
                </Badge>
            </div>
            <div className="flex-1 min-w-0">
                <Text size="xs" weight="semibold" color="neutral-500" className="mr-1">{num}</Text>
                <Text size="sm" color="neutral-600" className="leading-snug">{label}</Text>
            </div>
        </Flex>
    );
}
*/

export function GFEvalRequestDetails({ ticket }: GFEvalRequestDetailsProps) {
    const { fetchEvalFormDesign } = useTicketOptions();
    const [formDesign, setFormDesign] = React.useState<any>(null);

    React.useEffect(() => {
        if (ticket.requestTypeId) {
            fetchEvalFormDesign(ticket.requestTypeId).then(setFormDesign);
        }
    }, [ticket.requestTypeId, fetchEvalFormDesign]);

/* Dead/unused layoutLabels calculation commented out for coverage:
    const layoutLabels = React.useMemo(() => {
        const doc = formDesign?.layout?.[0];
        if (!doc || !doc.content || !formDesign.questions) return [];

        const labels: string[] = [];
        const extractLabels = (content: any[]) => {
            content.forEach((node: any) => {
                if (node.type === 'extension' && node.attrs?.extensionKey === 'question' && node.attrs?.parameters?.id) {
                    const qId = node.attrs.parameters.id.toString();
                    const q = formDesign.questions[qId];
                    if (q && q.label) {
                        labels.push(q.label);
                    }
                }
                if (node.content) extractLabels(node.content);
            });
        };
        extractLabels(doc.content);
        return labels;
    }, [formDesign]);
*/

    const fd = (ticket.formData || {}) as Record<string, any>;
    const fields = (ticket as any).fields || {};

    const getVal = (labels: string[]): string | undefined => {
        // 1. Direct ticket property lookup (e.g. ticket.evalLicenseProduct, ticket.gfEvalProducts)
        for (const label of labels) {
            const camel = label.replace(/(?:^\w|[A-Z]|\b\w)/g, (w, i) => i === 0 ? w.toLowerCase() : w.toUpperCase()).replace(/\s+/g, '');
            const directVal = (ticket as any)[label] ?? (ticket as any)[camel];
            if (directVal !== undefined && directVal !== null && directVal !== "") {
                if (Array.isArray(directVal)) return directVal.map(v => typeof v === 'object' ? (v.value || v.label || v.name || JSON.stringify(v)) : String(v)).join(", ");
                if (typeof directVal === 'object') return directVal.value || directVal.label || directVal.name || JSON.stringify(directVal);
                return String(directVal);
            }
        }

        // 2. ticket.formData lookup (exact, bracketed, or case-insensitive partial match)
        if (fd && typeof fd === 'object') {
            const entries = Object.entries(fd);
            for (const label of labels) {
                const lowerLabel = label.toLowerCase().trim();
                const found = entries.find(([k]) => {
                    const lowerK = k.toLowerCase().replace(/\[|\]/g, "").trim();
                    return lowerK === lowerLabel || lowerK.includes(lowerLabel) || lowerLabel.includes(lowerK);
                });
                if (found && found[1] !== undefined && found[1] !== null && found[1] !== "") {
                    const v = found[1];
                    if (Array.isArray(v)) return v.map(item => typeof item === 'object' ? (item.value || item.label || item.name || JSON.stringify(item)) : String(item)).join(", ");
                    if (typeof v === 'object') return v.value || v.label || v.name || JSON.stringify(v);
                    return String(v);
                }
            }
        }

        // 3. Jira ticket.fields customfield lookup
        if (fields && typeof fields === 'object') {
            const entries = Object.entries(fields);
            for (const label of labels) {
                const lowerLabel = label.toLowerCase().trim();
                const found = entries.find(([k, val]) => {
                    if (!val) return false;
                    if (typeof val === 'object') {
                        const str = ((val as any).value || (val as any).label || (val as any).name || "").toString().toLowerCase();
                        return str.includes(lowerLabel);
                    }
                    return k.toLowerCase().includes(lowerLabel);
                });
                if (found && found[1] !== undefined && found[1] !== null && found[1] !== "") {
                    const v = found[1];
                    if (Array.isArray(v)) return v.map(item => typeof item === 'object' && item !== null ? ((item as any).value || (item as any).label || (item as any).name || JSON.stringify(item)) : String(item)).join(", ");
                    if (typeof v === 'object') return (v as any).value || (v as any).label || (v as any).name || JSON.stringify(v);
                    return String(v);
                }
            }
        }

        return undefined;
    };

    const gfProductRaw = (ticket as any).gfEvalProduct || (ticket as any).gfEvalProducts || ticket.evalLicenseProduct || getVal(["GF Evaluation Product", "GF Eval Product", "product"]);
    const gfProduct = Array.isArray(gfProductRaw) ? gfProductRaw.join(", ") : gfProductRaw;

    const licenseType = (ticket as any).licenseType || getVal(["License Type", "license_type"]);
    const durationRaw = (ticket as any).duration ?? getVal(["License Duration (Days)", "License Duration", "duration"]);
    const duration = durationRaw !== undefined && durationRaw !== null ? String(durationRaw) : undefined;
    const licenseStartDate = getVal(["License Start Date", "license_start_date"]) || (ticket as any).licenseStartDate || ticket.timeline?.createdAt;
    const hostId = (ticket as any).hostId || getVal(["Host ID", "host_id"]);
    const customerName = getVal(["Customer Name", "customer_name"]) || (ticket as any).customerName;
    const customerEmail = getVal(["Customer Email", "customer_email"]) || (ticket as any).customerEmail;
    const siteId = ticket.siteId || getVal(["Site ID", "site_id"]);
    const d365Opportunity = getVal(["D365 Opportunity#", "D365 Opportunity", "d365_opportunity"]) || (ticket as any).d365Opportunity;

    return (
        <Card>
            <CardHeader withBorder>
                <CardTitle level={3}>GF-initiated Evaluation License Request Details</CardTitle>
            </CardHeader>
            <CardContent>
                {/* ── GF License Request Section ───────────────────────────── */}
                <Section title="License Request">
                    <Field label="GF-initiated Evaluation Product" value={gfProductRaw} numbered />
                    <Field label="License Type" value={licenseType} />
                    <Field label="License Duration (Days)" value={duration} />
                    <Field label="License Start Date" value={licenseStartDate} />
                    <Field label="Host ID" value={hostId} numbered />
                    <Field label="Customer Name" value={customerName} />
                    <Field label="Customer Email" value={customerEmail} />
                    <Field label="D365 Opportunity" value={d365Opportunity} />
                </Section>
            </CardContent>
        </Card>
    );
}
