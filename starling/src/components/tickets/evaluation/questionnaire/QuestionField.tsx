"use client";

import React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Checkbox, Input, Label, Textarea, Text } from "../../../ui";
import { RadioGroup } from "../../../ui/Radio/Radio";
import { DatePicker } from "../../../ui/DatePicker/DatePicker";
import type { AnswerValue, Party, QuestionDefinition, QuestionnaireTemplate } from "@/types/evaluation";
import { isValidIsoDate } from "@/utils/evaluation/jiraFormEngine";
import { questionOptions, TEXT_MAX, TEXTAREA_MAX } from "@/utils/evaluation/questionnaireEngine";
import { emptyParty, FieldError, PartyFields } from "../fields";

const toDate = (value: string) => {
    if (!isValidIsoDate(value)) return undefined;
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d);
};

export const fromDate = (date?: Date) => {
    if (!date) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

interface QuestionFieldProps {
    template: QuestionnaireTemplate;
    question: QuestionDefinition;
    value: AnswerValue;
    onChange: (value: AnswerValue) => void;
    error?: string;
    number?: string;
}

export function QuestionField({ template, question, value, onChange, error, number }: QuestionFieldProps) {
    const id = `q-${question.id}`;
    const options = questionOptions(template, question);
    const label = (
        <Label htmlFor={id} required className="leading-snug">
            {number && <span className="text-neutral-500 mr-1">{number}</span>}
            {question.label}
        </Label>
    );
    const help = question.help ? <Text size="xs" color="neutral-500" className="leading-relaxed">{question.help}</Text> : null;
    const stringValue = typeof value === "string" ? value : "";

    let control: React.ReactNode;
    switch (question.type) {
        case "textarea":
            control = (
                <div className="flex flex-col gap-1">
                    <Textarea id={id} rows={4} value={stringValue} maxLength={TEXTAREA_MAX} onChange={(e) => onChange(e.target.value)} />
                    <Text size="xs" color="neutral-400" className="self-end">{stringValue.length}/{TEXTAREA_MAX}</Text>
                </div>
            );
            break;
        case "date":
            control = <DatePicker id={id} value={stringValue ? toDate(stringValue) : undefined} onChange={(d) => onChange(fromDate(d))} onClear={() => onChange("")} />;
            break;
        case "yes_no":
        case "certification":
        case "acknowledgement":
        case "single_choice":
            control = (
                <RadioGroup
                    name={id}
                    ariaLabel={question.label}
                    options={options}
                    value={stringValue}
                    onChange={onChange}
                    direction={question.type === "yes_no" ? "horizontal" : "vertical"}
                />
            );
            break;
        case "multi_choice": {
            const selected = Array.isArray(value) ? (value as string[]) : [];
            const toggle = (option: string, checked: boolean) =>
                onChange(checked ? [...selected, option] : selected.filter((v) => v !== option));
            control = (
                <div className={`grid gap-2 ${options.length > 8 ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" : "grid-cols-1"}`}>
                    {options.map((o) => (
                        <Checkbox
                            key={o.value}
                            id={`${id}-${o.value}`}
                            checked={selected.includes(o.value)}
                            onChange={(checked) => toggle(o.value, checked)}
                            label={o.label}
                        />
                    ))}
                </div>
            );
            break;
        }
        case "confirm":
            return (
                <div className="flex flex-col gap-1.5">
                    <Checkbox id={id} checked={value === true} onChange={(checked) => onChange(checked ? true : undefined)} label={question.label} />
                    <FieldError message={error} />
                </div>
            );
        case "party":
            control = <PartyFields idPrefix={id} value={value as Party | undefined} onChange={onChange} />;
            break;
        case "party_list": {
            const items = Array.isArray(value) && value.length ? (value as Party[]) : [emptyParty()];
            const update = (index: number, next: Party) => onChange(items.map((item, i) => (i === index ? next : item)));
            control = (
                <div className="flex flex-col gap-4">
                    {items.map((item, index) => (
                        <div key={index} className="rounded-lg border border-border p-4 flex flex-col gap-3">
                            <div className="flex items-center justify-between">
                                <Text size="sm" weight="semibold">{question.itemLabel || "Entry"} #{index + 1}</Text>
                                {items.length > 1 && (
                                    <Button type="button" variant="ghost" size="xs" icon={Trash2} onClick={() => onChange(items.filter((_, i) => i !== index))} aria-label={`Remove ${question.itemLabel || "entry"} ${index + 1}`}>
                                        Remove
                                    </Button>
                                )}
                            </div>
                            <PartyFields
                                idPrefix={`${id}-${index}`}
                                value={item}
                                onChange={(next) => update(index, next)}
                                includeRole={question.includeRole}
                                includeWebsite={question.includeWebsite}
                            />
                        </div>
                    ))}
                    <Button type="button" variant="outline" size="sm" icon={Plus} className="self-start" onClick={() => onChange([...items, emptyParty()])}>
                        Add another {(question.itemLabel || "entry").toLowerCase()}
                    </Button>
                </div>
            );
            break;
        }
        default:
            control = (
                <Input
                    id={id}
                    type={question.type === "email" ? "email" : question.type === "number" ? "number" : question.type === "phone" ? "tel" : "text"}
                    min={question.type === "number" ? 0 : undefined}
                    maxLength={TEXT_MAX}
                    value={stringValue}
                    onChange={(e) => onChange(e.target.value)}
                />
            );
    }

    return (
        <div className="flex flex-col gap-2" data-question-id={question.id}>
            {label}
            {help}
            {control}
            <FieldError message={error} />
        </div>
    );
}
