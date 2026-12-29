"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import { Checkbox, Input, Label, Select, Text } from "../../ui";
import { COUNTRY_OPTIONS, isHighlightedCountry } from "@/utils/evaluation/countries";
import type { Organization, Party } from "@/types/evaluation";

export function FieldError({ message }: { message?: string }) {
    if (!message) return null;
    return <Text size="xs" className="text-red-600 dark:text-red-400" role="alert">{message}</Text>;
}

export function HighlightedCountryNotice({ code }: { code?: string | null }) {
    if (!isHighlightedCountry(code)) return null;
    return (
        <div className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" aria-hidden />
            <span>This country is subject to additional U.S. export restrictions and will be highlighted for GTC review.</span>
        </div>
    );
}

export function CountrySelect({
    id,
    label,
    value,
    onChange,
    required = true,
    error,
}: {
    id: string;
    label: string;
    value: string;
    onChange: (code: string) => void;
    required?: boolean;
    error?: string;
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id} required={required}>{label}</Label>
            <Select
                id={id}
                placeholder="Select a country"
                value={value}
                onValueChange={onChange}
                options={COUNTRY_OPTIONS}
                searchable
                additionalClassName="w-full"
                error={error}
            />
            <HighlightedCountryNotice code={value} />
        </div>
    );
}

export function TextField({
    id,
    label,
    value,
    onChange,
    required = true,
    error,
    type = "text",
    placeholder,
    maxLength = 255,
    hint,
}: {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    required?: boolean;
    error?: string;
    type?: string;
    placeholder?: string;
    maxLength?: number;
    hint?: string;
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id} required={required}>{label}</Label>
            <Input
                id={id}
                type={type}
                value={value || ""}
                placeholder={placeholder}
                maxLength={maxLength}
                onChange={(e) => onChange(e.target.value)}
                error={error}
            />
            {hint && !error && <Text size="xs" color="neutral-500">{hint}</Text>}
        </div>
    );
}

type ErrorLookup = (field: string) => string | undefined;

/** Organization with separate address fields, as GTC requested. */
export function OrganizationFields({
    idPrefix,
    value,
    onChange,
    errorFor,
    showLocalName = true,
}: {
    idPrefix: string;
    value: Organization;
    onChange: (next: Organization) => void;
    errorFor: ErrorLookup;
    showLocalName?: boolean;
}) {
    const set = (key: keyof Organization) => (v: string) => onChange({ ...value, [key]: v });
    const err = (key: keyof Organization) => errorFor(`${idPrefix}.${key}`);
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TextField id={`${idPrefix}-legalName`} label="Legal name (in English)" value={value.legalName} onChange={set("legalName")} error={err("legalName")} hint="No abbreviations or acronyms." />
            {showLocalName && (
                <TextField id={`${idPrefix}-legalNameLocal`} label="Legal name (official/local language)" required={false} value={value.legalNameLocal} onChange={set("legalNameLocal")} error={err("legalNameLocal")} hint="If different from the English name." />
            )}
            <div className="md:col-span-2">
                <TextField id={`${idPrefix}-street`} label="Street address" value={value.street} onChange={set("street")} error={err("street")} hint="PO Box addresses are not accepted." />
            </div>
            <TextField id={`${idPrefix}-city`} label="City" value={value.city} onChange={set("city")} error={err("city")} />
            <TextField id={`${idPrefix}-state`} label="State / province" required={false} value={value.state} onChange={set("state")} error={err("state")} />
            <TextField id={`${idPrefix}-postalCode`} label="ZIP / postal code" required={false} value={value.postalCode} onChange={set("postalCode")} error={err("postalCode")} />
            <CountrySelect id={`${idPrefix}-country`} label="Country" value={value.country} onChange={set("country")} error={err("country")} />
            <TextField id={`${idPrefix}-website`} label="Website" value={value.website} onChange={set("website")} error={err("website")} placeholder="https://" />
            <TextField id={`${idPrefix}-registrationNumber`} label="Business registration number / USCC" value={value.registrationNumber} onChange={set("registrationNumber")} error={err("registrationNumber")} />
        </div>
    );
}

export const emptyParty = (): Party => ({ legalName: "", street: "", city: "", state: "", postalCode: "", country: "" });

export function PartyFields({
    idPrefix,
    value,
    onChange,
    includeRole,
    includeWebsite,
}: {
    idPrefix: string;
    value: Party | undefined;
    onChange: (next: Party) => void;
    includeRole?: boolean;
    includeWebsite?: boolean;
}) {
    const party = value || emptyParty();
    const set = (key: keyof Party) => (v: string) => onChange({ ...party, [key]: v });
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TextField id={`${idPrefix}-legalName`} label="Legal name" value={party.legalName} onChange={set("legalName")} />
            {includeRole && <TextField id={`${idPrefix}-role`} label="Role" value={party.role || ""} onChange={set("role")} placeholder="e.g. distributor, subcontractor, test facility" />}
            <div className="md:col-span-2">
                <TextField id={`${idPrefix}-street`} label="Street address" value={party.street} onChange={set("street")} />
            </div>
            <TextField id={`${idPrefix}-city`} label="City" value={party.city} onChange={set("city")} />
            <TextField id={`${idPrefix}-state`} label="State / province" required={false} value={party.state || ""} onChange={set("state")} />
            <TextField id={`${idPrefix}-postalCode`} label="ZIP / postal code" required={false} value={party.postalCode || ""} onChange={set("postalCode")} />
            <CountrySelect id={`${idPrefix}-country`} label="Country" value={party.country} onChange={set("country")} />
            {includeWebsite && <TextField id={`${idPrefix}-website`} label="Website" required={false} value={party.website || ""} onChange={set("website")} />}
        </div>
    );
}

export function SameAsToggle({
    id,
    checked,
    onChange,
    label,
    disabled,
}: {
    id: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    label: string;
    disabled?: boolean;
}) {
    return <Checkbox id={id} checked={checked} disabled={disabled} onChange={onChange} label={label} />;
}
