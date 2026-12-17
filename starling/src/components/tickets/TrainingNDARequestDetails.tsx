"use client";

import React, { useState } from "react";
import DOMPurify from "dompurify";
import { TicketData } from "./types";
import { Card, CardHeader, CardTitle, CardContent, Text, Space, Flex } from "../ui";
import { GraduationCap, CheckCircle2 } from "lucide-react";
import { TrainingNDAModal } from "./TrainingNDAModal";

interface TrainingNDARequestDetailsProps {
    ticket: TicketData;
    onUpdated?: () => void;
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

function Field({
    label,
    value,
}: {
    label: string;
    value?: string | null;
    fullWidth?: boolean;
}) {
    const isHtml = value && /<[a-z][\s\S]*>/i.test(value);

    return (
        <Space direction="vertical" size={4} fullWidth className="py-1 min-w-0">
            <Text size="xs" weight="medium" color="neutral-400" className="uppercase">
                {label}
            </Text>
            {isHtml ? (
                <div
                    className="text-sm text-neutral-900 leading-relaxed break-all"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(value || "") }}
                />
            ) : (
                <Text size="sm" color="neutral-900" className="whitespace-pre-wrap break-all leading-relaxed">
                    {value && value.trim() ? value : <span className="text-neutral-300 italic">—</span>}
                </Text>
            )}
        </Space>
    );
}

function getAnswer(formData: Record<string, any> = {}, searchTerms: string[]): string {
    const keys = Object.keys(formData);
    for (const term of searchTerms) {
        const lowerTerm = term.toLowerCase();
        // Exact match
        for (const k of keys) {
            if (k.toLowerCase() === lowerTerm) {
                const val = formData[k];
                if (val !== undefined && val !== null && String(val).trim()) {
                    return String(val).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
                }
            }
        }
        // Match stripped key (e.g. "[34] Full Legal Name...")
        for (const k of keys) {
            const stripped = k.replace(/^\[[^\]]+\]\s*/, "").toLowerCase();
            if (stripped === lowerTerm || stripped.includes(lowerTerm)) {
                const val = formData[k];
                if (val !== undefined && val !== null && String(val).trim()) {
                    return String(val).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
                }
            }
        }
    }
    return "";
}

export function TrainingNDARequestDetails({ ticket }: TrainingNDARequestDetailsProps) {
    const [isNdaModalOpen, setIsNdaModalOpen] = useState(false);
    const [ndaModalVersion, setNdaModalVersion] = useState<string | undefined>(undefined);

    const fd = (ticket.formData || {}) as Record<string, any>;

    const companyName = getAnswer(fd, [
        "Full Legal Name for Company/Institution",
        "company-name",
        "company name",
    ]);

    const street = getAnswer(fd, [
        "Company/Institution Street Address",
        "Street Address",
        "Street",
    ]);
    const city = getAnswer(fd, ["Company/Institution City", "City"]);
    const state = getAnswer(fd, ["Company/Institution State", "State"]);
    const zip = getAnswer(fd, [
        "Company/Institution Zip Code",
        "Zip Code",
        "Zip",
    ]);
    const country = getAnswer(fd, ["Company/Institution Country", "Country"]);
    const compositeAddress = getAnswer(fd, ["Company/Institution Address"]);

    const fullAddress = [street, city, state, zip, country].filter(Boolean).join(", ") || compositeAddress;

    const phone = getAnswer(fd, [
        "Company/Institution Phone Number",
        "Phone Number",
        "Phone",
    ]);
    const website = getAnswer(fd, [
        "Company/Institution Website",
        "Website",
    ]);
    const startDate = getAnswer(fd, [
        "Training Start Date",
        "Training Access Start Date",
        "Start Date",
    ]);
    const effectiveDate = getAnswer(fd, [
        "Effective Date",
    ]) || startDate;
    const expirationDate = getAnswer(fd, [
        "Expiration Date",
    ]);
    const comments = getAnswer(fd, ["Comments", "Comment"]);

    const trainingProduct =
        ticket.trainingProduct ||
        ticket.evalLicenseProduct ||
        getAnswer(fd, ["Training Request Product", "Product"]) ||
        "ASIP Designer Training";

    const agreementComment = ticket.messages?.find(
        (msg) =>
            msg.content &&
            (msg.content.includes("accepted the Non-Disclosure Agreement on") ||
                msg.content.includes("accepted the Training Non-Disclosure Agreement on"))
    );

    const renderAgreementComment = (content: string) => {
        const stripHtml = (html: string) => {
            if (typeof window === "undefined") return html;
            const doc = new DOMParser().parseFromString(html, "text/html");
            return doc.body?.textContent || "";
        };

        const cleanText = stripHtml(content);
        const matchWithVersion = cleanText.match(
            /^([^\s]+)\s+accepted the (?:Training\s+)?Non-Disclosure Agreement on\s+(.+?)\s*\(Agreement Version:\s*(.+?)\)$/i
        );
        const matchWithoutVersion = cleanText.match(
            /^([^\s]+)\s+accepted the (?:Training\s+)?Non-Disclosure Agreement on\s+(.+)$/i
        );

        if (matchWithVersion) {
            const email = matchWithVersion[1];
            const dateTime = matchWithVersion[2];
            const ver = matchWithVersion[3];
            return (
                <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                    <span>
                        <span className="font-semibold text-neutral-800 dark:text-neutral-200">{email}</span> accepted the{" "}
                        <button
                            type="button"
                            onClick={() => {
                                setNdaModalVersion(ver);
                                setIsNdaModalOpen(true);
                            }}
                            className="underline text-brand-primary font-bold hover:text-brand-primary/80 transition-colors focus:outline-none"
                        >
                            Non-Disclosure Agreement
                        </button>{" "}
                        on {dateTime} (Agreement Version: {ver})
                    </span>
                </span>
            );
        } else if (matchWithoutVersion) {
            const email = matchWithoutVersion[1];
            const dateTime = matchWithoutVersion[2];
            return (
                <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                    <span>
                        <span className="font-semibold text-neutral-800 dark:text-neutral-200">{email}</span> accepted the{" "}
                        <button
                            type="button"
                            onClick={() => {
                                setNdaModalVersion(undefined);
                                setIsNdaModalOpen(true);
                            }}
                            className="underline text-brand-primary font-bold hover:text-brand-primary/80 transition-colors focus:outline-none"
                        >
                            Non-Disclosure Agreement
                        </button>{" "}
                        on {dateTime}
                    </span>
                </span>
            );
        }

        return <span dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(content) }} />;
    };

    return (
        <>
            <Card>
                <CardHeader withBorder>
                    <Flex align="center" justify="between" gap="sm" wrap="wrap">
                        <CardTitle className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950/40 flex items-center justify-center flex-shrink-0 text-amber-600 dark:text-amber-400">
                                <GraduationCap className="w-4 h-4" />
                            </div>
                            <span>On-Line Training Request Details</span>
                        </CardTitle>
                    </Flex>
                </CardHeader>
                <CardContent>
                    {/* ── On-Line Training Request ── */}
                    <Section title="On-Line Training Request">
                        <Field label="Summary" value={ticket.summary} fullWidth />
                        <Field label="Training Product" value={trainingProduct} />
                        <Field label="Training Start Date" value={startDate} />
                        <Field label="Effective Date" value={effectiveDate} />
                        <Field label="Expiration Date" value={expirationDate} />
                    </Section>

                    {/* ── Company / Institution Details ── */}
                    <Section title="Company / Institution Information">
                        <Field label="Full Legal Name for Company/Institution" value={companyName} fullWidth />
                        {compositeAddress && !street ? (
                            <Field label="Company/Institution Address" value={compositeAddress} fullWidth />
                        ) : (
                            <>
                                <Field label="Street Address" value={street} fullWidth />
                                <Field label="City" value={city} />
                                <Field label="State / Province" value={state} />
                                <Field label="Zip / Postal Code" value={zip} />
                                <Field label="Country" value={country} />
                            </>
                        )}
                        <Field label="Company/Institution Phone Number" value={phone} />
                        <Field label="Company/Institution Website" value={website} />
                    </Section>

                    {/* ── Comments ── */}
                    {comments && (
                        <Section title="Comments">
                            <Field label="Comments" value={comments} fullWidth />
                        </Section>
                    )}

                    {/* ── Non-Disclosure Agreement Acceptance Comment ── */}
                    {agreementComment && (
                        <div className="mt-8 pt-6 border-t border-border">
                            <Text size="sm" weight="bold" className="uppercase tracking-wide mb-3 block">
                                Agreement Acceptance Record
                            </Text>
                            <div className="bg-neutral-50 dark:bg-neutral-900/50 border border-border rounded-xl p-4 text-sm text-neutral-600 dark:text-neutral-400">
                                {renderAgreementComment(agreementComment.content)}
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Non-Disclosure Agreement Modal (view mode) */}
            <TrainingNDAModal
                isOpen={isNdaModalOpen}
                onClose={() => setIsNdaModalOpen(false)}
                version={ndaModalVersion}
            />
        </>
    );
}
