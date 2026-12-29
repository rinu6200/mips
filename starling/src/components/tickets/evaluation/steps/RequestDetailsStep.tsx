"use client";

import React from "react";
import { HelpCircle } from "lucide-react";
import { Input, Label, Select, Text, Textarea, Tooltip } from "../../../ui";
import { DatePicker } from "../../../ui/DatePicker/DatePicker";
import type { RequestDetails } from "@/types/evaluation";
import type { LicenseSpecs } from "@/utils/licenseUtils";
import { OPERATING_SYSTEMS } from "@/utils/evaluation/intake";
import { isValidIsoDate } from "@/utils/evaluation/jiraFormEngine";
import { TEXTAREA_MAX } from "@/utils/evaluation/questionnaireEngine";
import { FieldError } from "../fields";
import { fromDate } from "../questionnaire/QuestionField";

interface Props {
    request: RequestDetails;
    onChange: (next: RequestDetails) => void;
    productOptions: { value: string; label: string }[];
    licenseSpecs: LicenseSpecs;
    licenseType: string;
    licenseTypeEditable: boolean;
    licenseTypeOptions: { value: string; label: string }[];
    durationEditable: boolean;
    restrictedOs: boolean;
    errorFor: (field: string) => string | undefined;
    onHostIdHelp: () => void;
}

export function RequestDetailsStep({
    request,
    onChange,
    productOptions,
    licenseSpecs,
    licenseType,
    licenseTypeEditable,
    licenseTypeOptions,
    durationEditable,
    restrictedOs,
    errorFor,
    onHostIdHelp,
}: Props) {
    const set = <K extends keyof RequestDetails>(key: K) => (value: RequestDetails[K]) => onChange({ ...request, [key]: value });
    const osOptions = OPERATING_SYSTEMS.filter((os) => !(restrictedOs && os === "Windows")).map((os) => ({ value: os, label: os }));
    const startDate = request.licenseStartDate && isValidIsoDate(request.licenseStartDate)
        ? new Date(`${request.licenseStartDate}T00:00:00`)
        : undefined;

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-5">
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="eval-product" required>Eval License Product</Label>
                <Select id="eval-product" placeholder="Select a product" value={request.productId} onValueChange={set("productId")} options={productOptions} searchable additionalClassName="w-full" />
                <FieldError message={errorFor("productId")} />
            </div>
            <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center">
                    <Label htmlFor="eval-summary" required>Summary</Label>
                    <span className={`text-xs ${request.summary.length > 255 ? "text-red-500 font-medium" : "text-neutral-500"}`}>{request.summary.length}/255</span>
                </div>
                <Input id="eval-summary" placeholder="Brief summary of your request" value={request.summary} onChange={(e) => set("summary")(e.target.value)} error={errorFor("summary")} />
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="eval-os" required>Operating System</Label>
                <Select id="eval-os" placeholder="Select Operating System" value={request.operatingSystem} onValueChange={set("operatingSystem")} options={osOptions} additionalClassName="w-full" />
                <FieldError message={errorFor("operatingSystem")} />
            </div>
            <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                        <Label htmlFor="eval-host-id" required>Host ID</Label>
                        <Tooltip content="Click to learn how to find your Host ID">
                            <button type="button" onClick={onHostIdHelp} className="text-neutral-400 hover:text-brand-primary p-0.5 rounded" aria-label="How to find Host ID">
                                <HelpCircle className="w-5 h-5" />
                            </button>
                        </Tooltip>
                    </span>
                    <span className={`text-xs ${request.hostId.length > 255 ? "text-red-500 font-medium" : "text-neutral-500"}`}>{request.hostId.length}/255</span>
                </div>
                <Input id="eval-host-id" placeholder="Enter Host ID" value={request.hostId} onChange={(e) => set("hostId")(e.target.value)} error={errorFor("hostId")} />
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="eval-start-date" required>License Start Date</Label>
                <DatePicker id="eval-start-date" value={startDate} onChange={(d) => set("licenseStartDate")(fromDate(d))} onClear={() => set("licenseStartDate")("")} error={errorFor("licenseStartDate")} />
            </div>
            <div className={`flex flex-col gap-1.5 ${durationEditable ? "" : "opacity-60"}`}>
                <Label htmlFor="eval-duration">License Duration</Label>
                <Input
                    id="eval-duration"
                    type={durationEditable ? "number" : "text"}
                    min={1}
                    value={durationEditable ? request.durationDays : licenseSpecs.duration}
                    onChange={(e) => set("durationDays")(e.target.value)}
                    disabled={!durationEditable}
                    error={errorFor("durationDays")}
                />
            </div>
            <div className="flex flex-col gap-1.5 opacity-60">
                <Label htmlFor="eval-quantity">License Quantity</Label>
                <Input id="eval-quantity" value={licenseSpecs.quantity} disabled />
            </div>
            <div className="flex flex-col gap-1.5">
                <Label htmlFor="eval-license-type">License Type</Label>
                {licenseTypeEditable ? (
                    <Select id="eval-license-type" placeholder="Select License Type" value={licenseType} onValueChange={set("licenseType")} options={licenseTypeOptions} additionalClassName="w-full" />
                ) : (
                    <Input id="eval-license-type" value={licenseSpecs.type} disabled />
                )}
                <FieldError message={errorFor("licenseType")} />
            </div>
            <div className="flex flex-col gap-1.5 opacity-60">
                <Label htmlFor="eval-license-use">License Use</Label>
                <Input id="eval-license-use" value={licenseSpecs.use} disabled />
            </div>
            <div className="flex flex-col gap-1.5 lg:col-span-2">
                <Label htmlFor="eval-comments">Comments</Label>
                <Textarea id="eval-comments" rows={3} maxLength={TEXTAREA_MAX} value={request.comments} onChange={(e) => set("comments")(e.target.value)} placeholder="Anything else GTC or the license team should know (optional)" />
                <Text size="xs" color="neutral-400" className="self-end">{request.comments.length}/{TEXTAREA_MAX}</Text>
            </div>
        </div>
    );
}
