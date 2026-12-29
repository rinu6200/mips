"use client";

import React from "react";
import { Info, Plus, Trash2 } from "lucide-react";
import { Alert, Button, Checkbox, Input, Label, Select, Text, Textarea } from "../../../ui";
import { RadioGroup } from "../../../ui/Radio/Radio";
import { DatePicker } from "../../../ui/DatePicker/DatePicker";
import type { AnswerValue, FormBlock, JiraFormField, RepeatEntry, RichSpan } from "@/types/evaluation";
import {
    displayNumber,
    entryTitle,
    isCountryField,
    isValidIsoDate,
    JIRA_TEXT_MAX,
    JIRA_TEXTAREA_MAX,
    MAX_GROUP_ENTRIES,
    repeatFieldId,
    resolveCountryCode,
    type RepeatableGroup,
} from "@/utils/evaluation/jiraFormEngine";
import { COUNTRY_OPTIONS } from "@/utils/evaluation/countries";
import { FieldError, HighlightedCountryNotice } from "../fields";
import { fromDate } from "./QuestionField";

// Content and labels come from Jira and are treated as untrusted text: everything is rendered
// through React text nodes (never as HTML) and only http(s)/mailto links are kept by the backend.

const toDate = (value: string) => {
    if (!isValidIsoDate(value)) return undefined;
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d);
};

export function RichText({ spans }: { spans: RichSpan[] }) {
    return (
        <>
            {spans.map((span, i) => {
                const parts = span.text.split("\n");
                let node: React.ReactNode = parts.map((part, j) => (
                    <React.Fragment key={j}>{j > 0 && <br />}{part}</React.Fragment>
                ));
                const marks = span.marks || [];
                if (marks.includes("code")) node = <code className="rounded bg-neutral-100 px-1 text-[0.9em]">{node}</code>;
                if (marks.includes("strong")) node = <strong>{node}</strong>;
                if (marks.includes("em")) node = <em>{node}</em>;
                if (marks.includes("underline")) node = <u>{node}</u>;
                if (marks.includes("strike")) node = <s>{node}</s>;
                if (span.href) {
                    node = <a href={span.href} target="_blank" rel="noopener noreferrer" className="underline text-brand-primary">{node}</a>;
                }
                return <React.Fragment key={i}>{node}</React.Fragment>;
            })}
        </>
    );
}

const plain = (spans: RichSpan[]) => spans.map((s) => s.text).join("").trim();

const HEADING_CLASS: Record<number, string> = {
    1: "text-xl font-semibold text-[#272525] dark:text-neutral-900",
    2: "text-lg font-semibold text-[#272525] dark:text-neutral-900",
    3: "text-base font-semibold text-[#272525] dark:text-neutral-900",
};

interface BlocksProps {
    blocks: FormBlock[];
    renderField: (fieldId: string) => React.ReactNode;
}

/** Renders normalized Jira Form content (headings, text, lists, columns, tables) and fields in order. */
export function JiraBlocks({ blocks, renderField }: BlocksProps) {
    return (
        <>
            {blocks.map((block, i) => {
                switch (block.type) {
                    case "field":
                        return <React.Fragment key={`f-${block.fieldId}`}>{renderField(block.fieldId)}</React.Fragment>;
                    case "heading": {
                        const Tag = (`h${Math.min(Math.max(block.level + 1, 3), 6)}`) as "h3";
                        return <Tag key={i} className={HEADING_CLASS[block.level] || "text-sm font-semibold"}><RichText spans={block.content} /></Tag>;
                    }
                    case "paragraph":
                        return <p key={i} className="text-sm text-neutral-700 dark:text-neutral-600 leading-relaxed"><RichText spans={block.content} /></p>;
                    case "list": {
                        const items = block.items.map((item, j) => (
                            <li key={j} className="pl-1"><div className="flex flex-col gap-4"><JiraBlocks blocks={item} renderField={renderField} /></div></li>
                        ));
                        return block.ordered
                            ? <ol key={i} start={block.start} className="list-decimal pl-6 flex flex-col gap-3 text-sm">{items}</ol>
                            : <ul key={i} className="list-disc pl-6 flex flex-col gap-3 text-sm">{items}</ul>;
                    }
                    case "divider":
                        return <hr key={i} className="border-border" />;
                    case "columns": {
                        const template = block.columns.map((c) => `minmax(0,${c.width || 1}fr)`).join(" ");
                        return (
                            <div
                                key={i}
                                data-testid="jira-columns"
                                className="grid grid-cols-1 gap-4 md:[grid-template-columns:var(--jira-columns)]"
                                style={{ "--jira-columns": template } as React.CSSProperties}
                            >
                                {block.columns.map((column, j) => (
                                    <div key={j} className="flex flex-col gap-4 min-w-0">
                                        <JiraBlocks blocks={column.content} renderField={renderField} />
                                    </div>
                                ))}
                            </div>
                        );
                    }
                    case "table":
                        return (
                            <div key={i} className="overflow-x-auto">
                                <table className="min-w-full border border-border text-sm">
                                    <tbody>
                                        {block.rows.map((row, r) => (
                                            <tr key={r}>
                                                {row.map((cell, c) => {
                                                    const Cell = cell.header ? "th" : "td";
                                                    return (
                                                        <Cell key={c} className={`border border-border px-3 py-2 align-top text-left ${cell.header ? "bg-[#f7f8fa] font-semibold" : ""}`}>
                                                            <div className="flex flex-col gap-2"><JiraBlocks blocks={cell.content} renderField={renderField} /></div>
                                                        </Cell>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        );
                    case "panel":
                        return (
                            <div key={i} className="rounded-lg border border-border bg-[#f7f8fa] dark:bg-neutral-100 p-4 flex gap-3">
                                <Info className="w-4 h-4 mt-0.5 text-[#ff6012] flex-shrink-0" aria-hidden />
                                <div className="flex flex-col gap-3 min-w-0"><JiraBlocks blocks={block.content} renderField={renderField} /></div>
                            </div>
                        );
                    case "quote":
                        return <blockquote key={i} className="border-l-4 border-border pl-4 flex flex-col gap-2"><JiraBlocks blocks={block.content} renderField={renderField} /></blockquote>;
                    case "code":
                        return <pre key={i} className="rounded bg-neutral-100 p-3 text-xs overflow-x-auto">{block.text}</pre>;
                    case "unsupported":
                        return block.text
                            ? <p key={i} className="text-sm text-neutral-700 leading-relaxed" data-unsupported={block.adfType}>{block.text}</p>
                            : null;
                    default:
                        return null;
                }
            })}
        </>
    );
}

export function headingText(blocks: FormBlock[]) {
    const first = blocks[0];
    return first && first.type === "heading" ? plain(first.content) : "";
}

interface FieldProps {
    field: JiraFormField;
    value: AnswerValue;
    onChange: (value: AnswerValue) => void;
    error?: string;
    /** Identifies a repeated copy of the field (entry #2…); defaults to the field key. */
    instanceId?: string;
}

export function JiraFieldControl({ field, value, onChange, error, instanceId }: FieldProps) {
    const questionId = instanceId || field.key;
    const id = `jq-${questionId.replace(/[^A-Za-z0-9_-]/g, "-")}`;
    const stringValue = typeof value === "string" ? value : "";
    const number = displayNumber(field);
    const choices = field.choices.map((c) => ({ value: c.id, label: c.label }));
    const maxLength = field.validation.maxLength || (field.type === "textarea" ? JIRA_TEXTAREA_MAX : JIRA_TEXT_MAX);

    const isGroupLabel = field.type === "radio" || field.type === "checkbox" || field.type === "multiselect";
    const labelId = `${id}-label`;
    const label = (
        <Label id={labelId} htmlFor={isGroupLabel ? undefined : id} required={field.required} className="leading-snug">
            {number && <span className="text-neutral-500 mr-1">{number}</span>}
            {field.label}
            {!field.required && <span className="ml-1 text-xs font-normal text-neutral-500">(optional)</span>}
        </Label>
    );

    let control: React.ReactNode;
    switch (field.type) {
        case "textarea":
            control = (
                <div className="flex flex-col gap-1">
                    <Textarea id={id} rows={4} value={stringValue} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
                    <Text size="xs" color="neutral-400" className="self-end">{stringValue.length}/{maxLength}</Text>
                </div>
            );
            break;
        case "date":
            control = <DatePicker id={id} value={stringValue ? toDate(stringValue) : undefined} onChange={(d) => onChange(fromDate(d))} onClear={() => onChange("")} />;
            break;
        case "radio":
            control = choices.length
                ? <RadioGroup name={id} ariaLabelledBy={labelId} options={choices} value={stringValue} onChange={onChange} direction={choices.length <= 3 && choices.every((c) => c.label.length <= 12) ? "horizontal" : "vertical"} />
                : null;
            break;
        case "dropdown":
            control = choices.length
                ? <Select id={id} options={choices} value={stringValue} onValueChange={onChange} placeholder="Select…" />
                : null;
            break;
        case "checkbox":
        case "multiselect": {
            const selected = Array.isArray(value) ? (value as string[]) : [];
            const toggle = (option: string, checked: boolean) =>
                onChange(checked ? [...selected.filter((v) => v !== option), option] : selected.filter((v) => v !== option));
            control = choices.length ? (
                <div role="group" aria-labelledby={labelId} className={`grid gap-2 ${choices.length > 8 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
                    {choices.map((o) => (
                        <Checkbox key={o.value} id={`${id}-${o.value}`} checked={selected.includes(o.value)} onChange={(checked) => toggle(o.value, checked)} label={o.label} />
                    ))}
                </div>
            ) : null;
            break;
        }
        case "unsupported":
            control = <Alert variant="warning">This question type ({field.jiraType}) can&apos;t be answered in Atlas Portal yet. Contact Atlas Portal support.</Alert>;
            break;
        default:
            control = isCountryField(field) ? (
                <div className="flex flex-col gap-1.5">
                    <Select
                        id={id}
                        placeholder="Select a country"
                        value={resolveCountryCode(stringValue) || ""}
                        onValueChange={onChange}
                        options={COUNTRY_OPTIONS}
                        searchable
                        additionalClassName="w-full"
                    />
                    <HighlightedCountryNotice code={resolveCountryCode(stringValue)} />
                </div>
            ) : (
                <Input
                    id={id}
                    type={field.type === "email" ? "email" : field.type === "number" ? "number" : field.type === "url" ? "url" : "text"}
                    maxLength={field.type === "number" ? undefined : maxLength}
                    value={stringValue}
                    onChange={(e) => onChange(e.target.value)}
                />
            );
    }
    if (control === null) {
        control = <Alert variant="warning">This question has no answer options configured in Jira. Contact Atlas Portal support.</Alert>;
    }

    return (
        <div className="flex flex-col gap-2" data-question-id={questionId}>
            {label}
            {field.help && <Text size="xs" color="neutral-500" className="leading-relaxed">{field.help}</Text>}
            {field.note && <Text size="xs" color="neutral-400" className="leading-relaxed italic">{field.note}</Text>}
            {control}
            <FieldError message={error} />
        </div>
    );
}

function blockFieldIds(block: FormBlock): string[] {
    switch (block.type) {
        case "field": return [block.fieldId];
        case "list": return block.items.flatMap((item) => item.flatMap(blockFieldIds));
        case "columns": return block.columns.flatMap((c) => c.content.flatMap(blockFieldIds));
        case "table": return block.rows.flatMap((row) => row.flatMap((cell) => cell.content.flatMap(blockFieldIds)));
        case "panel":
        case "quote": return block.content.flatMap(blockFieldIds);
        default: return [];
    }
}

/**
 * Splits a section's blocks around the contiguous run that holds a repeatable group's questions, so
 * the run (with its Jira column layout) can be repeated per entry. Null when the questions are
 * interleaved with other questions.
 */
export function splitGroupBlocks(blocks: FormBlock[], group: RepeatableGroup) {
    const own = new Set(group.fields.map((f) => f.id));
    const members = new Set([...own, ...(group.overflowField ? [group.overflowField.id] : [])]);
    const ids = blocks.map(blockFieldIds);
    const first = ids.findIndex((list) => list.some((id) => own.has(id)));
    const last = ids.length - 1 - [...ids].reverse().findIndex((list) => list.some((id) => own.has(id)));
    if (first < 0) return null;
    const run = ids.slice(first, last + 1);
    if (!run.every((list) => list.every((id) => members.has(id)))) return null;
    if (run.flat().filter((id) => own.has(id)).length !== own.size) return null;
    return { before: blocks.slice(0, first), group: blocks.slice(first, last + 1), after: blocks.slice(last + 1) };
}

interface RepeatableGroupProps {
    group: RepeatableGroup;
    blocks: FormBlock[];
    /** Entries #2…n. */
    entries: RepeatEntry[];
    onEntriesChange: (entries: RepeatEntry[]) => void;
    /** Renders entry #1, which answers the Jira questions themselves. */
    renderField: (fieldId: string) => React.ReactNode;
    errorFor: (id: string) => string | undefined;
}

/** A Jira question group repeated per entry, like the JSON questionnaire's party lists. */
export function JiraRepeatableGroup({ group, blocks, entries, onEntriesChange, renderField, errorFor }: RepeatableGroupProps) {
    const byId = new Map(group.fields.map((f) => [f.id, f]));
    const empty = (): RepeatEntry => Object.fromEntries(group.fields.map((f) => [f.key, ""]));
    const renderEntryField = (index: number, fieldId: string) => {
        const field = byId.get(fieldId);
        if (!field) return null;
        return (
            <JiraFieldControl
                field={field}
                instanceId={repeatFieldId(group, index, field.key)}
                value={entries[index][field.key]}
                onChange={(v) => onEntriesChange(entries.map((e, i) => (i === index ? { ...e, [field.key]: typeof v === "string" ? v : "" } : e)))}
                error={errorFor(repeatFieldId(group, index, field.key))}
            />
        );
    };
    const card = (number: number, content: React.ReactNode, onRemove?: () => void) => (
        <div key={number} role="group" aria-label={entryTitle(group, number)} data-repeat-entry={number} className="rounded-lg border border-border p-4 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
                <Text size="sm" weight="semibold">{entryTitle(group, number)}</Text>
                {onRemove && (
                    <Button type="button" variant="ghost" size="xs" icon={Trash2} onClick={onRemove} aria-label={`Remove ${entryTitle(group, number)}`}>
                        Remove
                    </Button>
                )}
            </div>
            {content}
        </div>
    );
    return (
        <div className="flex flex-col gap-4" data-repeatable-group={group.key}>
            {card(1, <JiraBlocks blocks={blocks} renderField={renderField} />)}
            {entries.map((_, i) => card(i + 2, <JiraBlocks blocks={blocks} renderField={(fieldId) => renderEntryField(i, fieldId)} />, () => onEntriesChange(entries.filter((_, j) => j !== i))))}
            {entries.length + 1 < MAX_GROUP_ENTRIES && (
                <Button type="button" variant="outline" size="sm" icon={Plus} className="self-start" onClick={() => onEntriesChange([...entries, empty()])}>
                    Add another {group.itemLabel.toLowerCase()}
                </Button>
            )}
            <FieldError message={errorFor(group.answerKey)} />
        </div>
    );
}
