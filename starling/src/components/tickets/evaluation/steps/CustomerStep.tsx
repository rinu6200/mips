"use client";

import React from "react";
import { Alert, Label, Select, Text } from "../../../ui";
import { RadioGroup } from "../../../ui/Radio/Radio";
import { PhoneNumberInput } from "../../PhoneNumberInput";
import type { CustomerInfo, EndUserSameAs, TradeComplianceContact, YesNo } from "@/types/evaluation";
import { ORGANIZATION_TYPES } from "@/utils/evaluation/intake";
import { FieldError, OrganizationFields, SameAsToggle, TextField } from "../fields";

interface Props {
    customer: CustomerInfo;
    onChange: (next: CustomerInfo) => void;
    errorFor: (field: string) => string | undefined;
}

function Block({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
    return (
        <section className="flex flex-col gap-4 rounded-xl border border-border p-5 bg-white dark:bg-neutral-50">
            <div>
                <Text as="div" size="base" weight="semibold">{title}</Text>
                {description && <Text size="sm" color="neutral-500">{description}</Text>}
            </div>
            {children}
        </section>
    );
}

export function CustomerStep({ customer, onChange, errorFor }: Props) {
    const update = (patch: Partial<CustomerInfo>) => onChange({ ...customer, ...patch });
    const requestor = customer.requestor;
    const contact = customer.tradeComplianceContact;
    const setRequestor = (key: keyof CustomerInfo["requestor"]) => (v: string) => update({ requestor: { ...requestor, [key]: v } });
    const setContact = (key: keyof TradeComplianceContact) => (v: string) => update({ tradeComplianceContact: { ...contact, [key]: v } });
    const secondary = customer.receivesAndUses === "no";

    const endUserOptions = [
        ...(secondary ? [] : [{ value: "requesting", label: "Same as the requesting organization" }]),
        ...(customer.receivingOrgSameAsRequesting ? [] : [{ value: "receiving", label: "Same as the receiving organization" }]),
        { value: "other", label: "A different organization" },
    ];

    return (
        <div className="flex flex-col gap-6">
            <Block title="Requestor" description="The person submitting this request.">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <TextField id="requestor-firstName" label="First name" value={requestor.firstName} onChange={setRequestor("firstName")} error={errorFor("requestor.firstName")} />
                    <TextField id="requestor-lastName" label="Last name" value={requestor.lastName} onChange={setRequestor("lastName")} error={errorFor("requestor.lastName")} />
                    <TextField id="requestor-email" type="email" label="Email" value={requestor.email} onChange={setRequestor("email")} error={errorFor("requestor.email")} />
                    <PhoneNumberInput label="Phone number" required value={requestor.phone} onChange={setRequestor("phone")} error={errorFor("requestor.phone")} />
                    <TextField id="requestor-jobTitle" label="Job title" required={false} value={requestor.jobTitle} onChange={setRequestor("jobTitle")} />
                </div>
            </Block>

            <Block title="Requesting organization" description="Your organization's legal details.">
                <div className="flex flex-col gap-1.5 md:w-1/2">
                    <Label htmlFor="organization-type" required>Organization type</Label>
                    <Select id="organization-type" placeholder="Select organization type" value={customer.organizationType} onValueChange={(v) => update({ organizationType: v })} options={ORGANIZATION_TYPES} additionalClassName="w-full" />
                    <FieldError message={errorFor("organizationType")} />
                </div>
                <OrganizationFields idPrefix="requestingOrg" value={customer.requestingOrg} onChange={(org) => update({ requestingOrg: org })} errorFor={errorFor} />
                <div className="flex flex-col gap-2">
                    <Label required>Will your organization receive and actually use or incorporate the GF MIPS items?</Label>
                    <RadioGroup
                        options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No – another organization will receive and use them" }]}
                        value={customer.receivesAndUses}
                        onChange={(v: YesNo) => update({
                            receivesAndUses: v,
                            ...(v === "no" ? { receivingOrgSameAsRequesting: false } : {}),
                            ...(v === "no" && customer.endUserSameAs === "requesting" ? { endUserSameAs: "" as EndUserSameAs } : {}),
                        })}
                        direction="vertical"
                    />
                    <FieldError message={errorFor("receivesAndUses")} />
                    {secondary && (
                        <Alert variant="info">
                            The receiving organization will complete its own GTC questionnaire. You will download it, send it to them and upload the completed PDF in the questionnaire step.
                        </Alert>
                    )}
                </div>
            </Block>

            <Block title="Receiving organization" description="The organization that will receive the GF MIPS items.">
                <SameAsToggle
                    id="receiving-same-as-requesting"
                    checked={customer.receivingOrgSameAsRequesting}
                    disabled={secondary}
                    onChange={(checked) => update({
                        receivingOrgSameAsRequesting: checked,
                        ...(checked && customer.endUserSameAs === "receiving" ? { endUserSameAs: "requesting" as EndUserSameAs } : {}),
                    })}
                    label="Same as the requesting organization"
                />
                <FieldError message={errorFor("receivingOrgSameAsRequesting")} />
                {!customer.receivingOrgSameAsRequesting && (
                    <OrganizationFields idPrefix="receivingOrg" value={customer.receivingOrg} onChange={(org) => update({ receivingOrg: org })} errorFor={errorFor} />
                )}
            </Block>

            <Block title="Ultimate end user" description="The organization that will own and operate the end item.">
                <RadioGroup options={endUserOptions} value={customer.endUserSameAs} onChange={(v: EndUserSameAs) => update({ endUserSameAs: v })} direction="vertical" />
                <FieldError message={errorFor("endUserSameAs")} />
                {customer.endUserSameAs === "other" && (
                    <OrganizationFields idPrefix="endUser" value={customer.endUser} onChange={(org) => update({ endUser: org })} errorFor={errorFor} />
                )}
            </Block>

            <Block title="Trade Compliance contact" description="Required for every request: the requesting organization's trade compliance contact.">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <TextField id="tc-name" label="Name" value={contact.name} onChange={setContact("name")} error={errorFor("tradeComplianceContact.name")} />
                    <TextField id="tc-title" label="Title" value={contact.title} onChange={setContact("title")} error={errorFor("tradeComplianceContact.title")} />
                    <PhoneNumberInput label="Phone number" required value={contact.phone} onChange={setContact("phone")} error={errorFor("tradeComplianceContact.phone")} />
                    <TextField id="tc-email" type="email" label="Email" value={contact.email} onChange={setContact("email")} error={errorFor("tradeComplianceContact.email")} />
                </div>
            </Block>
        </div>
    );
}
