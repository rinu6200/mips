"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { X, Search, Loader2, XCircle } from "lucide-react";
import { Checkbox } from "@/components/ui/Checkbox/Checkbox";
import { IssueTypeIcon } from "./issueTypeUtils";
import { isPortalOrUnKey } from "@/hooks/useLinkedRequests";
import { http } from "@/lib/http";

export interface LinkableIssue {
    id?: string;
    key: string;
    summary: string;
    issueType: string;
    status?: string;
    priority?: string;
    organization?: string;
}

interface JiraIssuePickerProps {
    ticketKey: string;
    project?: string;
    organization?: string;
    selectedIssues: LinkableIssue[];
    onChange: (issues: LinkableIssue[]) => void;
    placeholder?: string;
    disabled?: boolean;
    excludeKeys?: string[];
    singleLineSelected?: boolean;
}

const sortIssuesByRelevance = (issues: LinkableIssue[], query: string): LinkableIssue[] => {
    const trimmed = (query || "").trim().toUpperCase();
    if (!trimmed) return issues;

    const urlMatch = trimmed.match(/[A-Za-z][A-Za-z0-9_]+-\d+/);
    const target = urlMatch ? urlMatch[0].toUpperCase() : trimmed;

    return [...issues].sort((a, b) => {
        const keyA = (a.key || "").toUpperCase();
        const keyB = (b.key || "").toUpperCase();

        const getTier = (k: string) => {
            if (k === target) return 0;
            if (k.startsWith(target + "-") || k.startsWith(target)) return 1;
            if (k.includes(target)) return 2;
            return 3;
        };

        const tierA = getTier(keyA);
        const tierB = getTier(keyB);

        if (tierA !== tierB) {
            return tierA - tierB;
        }

        const [prefixA, numStrA] = keyA.split("-");
        const [prefixB, numStrB] = keyB.split("-");
        const numA = parseInt(numStrA, 10);
        const numB = parseInt(numStrB, 10);

        if (prefixA === prefixB && !isNaN(numA) && !isNaN(numB)) {
            return numA - numB;
        }

        return keyA.localeCompare(keyB);
    });
};

export const JiraIssuePicker: React.FC<JiraIssuePickerProps> = ({
    ticketKey,
    project,
    organization,
    selectedIssues,
    onChange,
    placeholder = "Search by ticket ID (e.g. NEWSCRUM-8) or URL...",
    disabled = false,
    excludeKeys = [],
    singleLineSelected = false,
}) => {
    const [searchTerm, setSearchTerm] = useState("");
    const [isOpen, setIsOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [options, setOptions] = useState<LinkableIssue[]>([]);
    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const abortControllerRef = useRef<AbortController | null>(null);

    const normalizedExcludeKeys = useMemo(() => {
        const set = new Set<string>();
        if (ticketKey) set.add(ticketKey.toUpperCase().trim());
        (excludeKeys || []).forEach((k) => {
            if (k) set.add(k.toUpperCase().trim());
        });
        return set;
    }, [ticketKey, excludeKeys]);

    // Fetch issues from backend search API
    const fetchIssues = useCallback(async (query: string) => {
        if (!ticketKey) return;

        // Cancel previous pending request to prevent race conditions
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }
        const controller = new AbortController();
        abortControllerRef.current = controller;

        setIsLoading(true);
        try {
            let url = `/api/jira/tickets/${ticketKey}/search-linkable-issues?query=${encodeURIComponent(query)}`;
            if (project && project !== "all") {
                url += `&project=${encodeURIComponent(project)}`;
            }
            if (organization && organization.trim() !== "" && organization !== "—") {
                url += `&organization=${encodeURIComponent(organization)}`;
            }
            const res = await http.get(url, { signal: controller.signal });
            const data = await res.json();
            if (controller.signal.aborted) return;

            if (data.success && Array.isArray(data.issues)) {
                const targetOrg = (organization || "").trim().toLowerCase();
                const filtered = data.issues.filter((issue: LinkableIssue) => {
                    if (normalizedExcludeKeys.has(issue.key.toUpperCase())) return false;
                    // Client-side guard: enforce same organization and only Support Request type for portal tickets
                    if (isPortalOrUnKey(issue.key)) {
                        const t = (issue.issueType || "").trim().toLowerCase();
                        const isExplicitSupport = t === "support request" || t === "submit a request or incident";
                        if (!isExplicitSupport && (t.includes("eval") || t.includes("access") || t.includes("license") || t.includes("gf"))) {
                            return false;
                        }
                        if (targetOrg && targetOrg !== "—") {
                            if (issue.organization) {
                                const issueOrg = issue.organization.trim().toLowerCase();
                                const normTarget = targetOrg.replace(/[^a-z0-9]/g, "");
                                const normIssue = issueOrg.replace(/[^a-z0-9]/g, "");
                                if (normIssue && normTarget && !normIssue.includes(normTarget) && !normTarget.includes(normIssue)) {
                                    return false;
                                }
                            }
                        }
                    }
                    return true;
                });
                setOptions(sortIssuesByRelevance(filtered, query));
            } else {
                setOptions([]);
            }
        } catch (err: any) {
            if (err.name === "AbortError" || controller.signal.aborted) {
                return;
            }
            console.error("Failed to search linkable Jira issues:", err);
            setOptions([]);
        } finally {
            if (!controller.signal.aborted) {
                setIsLoading(false);
            }
        }
    }, [ticketKey, project, organization, normalizedExcludeKeys]);

    // Initial fetch for recently viewed on focus / open
    const handleFocus = () => {
        if (disabled) return;
        setIsOpen(true);
        if (options.length === 0 && !isLoading) {
            fetchIssues(searchTerm);
        }
    };

    // Debounced search when searchTerm changes
    useEffect(() => {
        if (!isOpen) return;
        const timer = setTimeout(() => {
            fetchIssues(searchTerm);
        }, 250);
        return () => clearTimeout(timer);
    }, [searchTerm, isOpen, fetchIssues]);

    // Close dropdown on click outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const isSelected = (key: string) => {
        return selectedIssues.some((issue) => issue.key.toUpperCase() === key.toUpperCase());
    };

    const toggleIssue = (issue: LinkableIssue) => {
        if (isSelected(issue.key)) {
            onChange(selectedIssues.filter((i) => i.key.toUpperCase() !== issue.key.toUpperCase()));
        } else {
            onChange([...selectedIssues, issue]);
        }
        setSearchTerm("");
        inputRef.current?.focus();
    };

    const removeIssue = (key: string, e?: React.MouseEvent) => {
        e?.stopPropagation();
        onChange(selectedIssues.filter((i) => i.key.toUpperCase() !== key.toUpperCase()));
        inputRef.current?.focus();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Backspace" && !searchTerm && selectedIssues.length > 0) {
            // Remove last chip
            const last = selectedIssues[selectedIssues.length - 1];
            removeIssue(last.key);
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (options.length > 0) {
                toggleIssue(options[0]);
            }
        } else if (e.key === "Escape") {
            setIsOpen(false);
        }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
        const text = e.clipboardData.getData("text");
        if (text) {
            const keyMatch = text.match(/[A-Za-z][A-Za-z0-9_]*-\d+/);
            const ticketUrlMatch = text.match(/\/tickets\/([A-Za-z0-9_-]+)/);
            if (text.includes("http") || text.includes("/browse/") || text.includes("/tickets/") || keyMatch) {
                let queryVal = text.trim();
                if (keyMatch) {
                    queryVal = keyMatch[0].toUpperCase();
                } else if (ticketUrlMatch) {
                    queryVal = ticketUrlMatch[1].toUpperCase();
                }
                setSearchTerm(queryVal);
                fetchIssues(queryVal);
                e.preventDefault();
            }
        }
    };

    const clearSearch = (e: React.MouseEvent) => {
        e.stopPropagation();
        setSearchTerm("");
        inputRef.current?.focus();
    };

    return (
        <div className="relative w-full" ref={containerRef}>
            {/* Input Box with Tag Chips */}
            <div
                onClick={() => {
                    if (!disabled) {
                        setIsOpen(true);
                        inputRef.current?.focus();
                    }
                }}
                className={`flex items-center gap-1.5 min-h-[42px] px-3 py-1.5 border rounded-lg bg-card transition-all cursor-text ${singleLineSelected
                    ? "flex-nowrap overflow-x-auto scrollbar-thin scrollbar-thumb-neutral-300 dark:scrollbar-thumb-neutral-600 custom-scrollbar"
                    : "flex-wrap"
                    } ${isOpen
                        ? "border-brand-primary ring-2 ring-brand-primary/20"
                        : "border-neutral-200 hover:border-neutral-300"
                    } ${disabled ? "opacity-60 cursor-not-allowed bg-neutral-50" : ""}`}
            >
                {/* Selected Issue Chips */}
                {selectedIssues.map((issue) => {
                    const isSupport = isPortalOrUnKey(issue.key);
                    return (
                        <div
                            key={issue.key}
                            className={`inline-flex items-center gap-1.5 ${isSupport ? "bg-sky-50 text-sky-900 border-sky-200/90" : "bg-neutral-50 text-neutral-800 border-neutral-200/80"} border rounded px-2 py-0.5 text-xs font-medium max-w-[220px] ${singleLineSelected ? "shrink-0" : ""
                                }`}
                        >
                            <IssueTypeIcon issueType={isSupport ? "Support Request" : issue.issueType} className="w-3.5 h-3.5 flex-shrink-0" />
                            <span className="font-semibold truncate">{issue.key}</span>
                            <button
                                type="button"
                                onClick={(e) => removeIssue(issue.key, e)}
                                className="text-neutral-400 hover:text-neutral-700 transition-colors p-0.5 rounded-full hover:bg-neutral-200"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </div>
                    );
                })}

                {/* Search Text Input */}
                <input
                    ref={inputRef}
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onFocus={handleFocus}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    disabled={disabled}
                    placeholder={selectedIssues.length === 0 ? placeholder : "Add more..."}
                    className={`min-w-[140px] text-sm text-neutral-800 placeholder:text-neutral-400 bg-transparent border-none outline-none py-1 ${singleLineSelected ? "shrink-0 flex-1" : "flex-1"
                        }`}
                />

                {/* Search / Clear Controls on right */}
                <div className={`flex items-center gap-1 ml-auto text-neutral-400 ${singleLineSelected ? "shrink-0 sticky right-0 bg-card pl-1.5" : ""
                    }`}>
                    {searchTerm && (
                        <button
                            type="button"
                            onClick={clearSearch}
                            className="p-1 hover:text-neutral-600 transition-colors"
                        >
                            <XCircle className="w-4 h-4" />
                        </button>
                    )}
                    {isLoading && <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />}
                </div>
            </div>

            {/* Dropdown Menu */}
            {isOpen && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-card border border-neutral-200 rounded-lg shadow-xl overflow-hidden animate-in fade-in-50 duration-100">
                    {/* Header: Recently viewed / Matching issues */}
                    <div className="px-3 py-1.5 text-xs font-semibold text-neutral-500 bg-neutral-50 border-b border-neutral-100 flex items-center justify-between">
                        <span>{searchTerm.trim() ? "Search results" : "Recently viewed"}</span>
                        {options.filter((item) => !normalizedExcludeKeys.has(item.key.toUpperCase())).length > 0 && (
                            <span className="text-[11px] text-neutral-400">
                                {options.filter((item) => !normalizedExcludeKeys.has(item.key.toUpperCase())).length} found
                            </span>
                        )}
                    </div>

                    {/* Results List */}
                    <div className="max-h-52 overflow-y-auto divide-y divide-neutral-50 custom-scrollbar">
                        {isLoading && options.length === 0 ? (
                            <div className="flex items-center justify-center p-5 text-xs text-neutral-500 gap-2">
                                <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
                                <span>Searching issues...</span>
                            </div>
                        ) : options.filter((item) => !normalizedExcludeKeys.has(item.key.toUpperCase())).length === 0 ? (
                            <div className="p-5 text-center text-xs text-neutral-400">
                                {searchTerm.trim() ? `No issues matching "${searchTerm}"` : "No recent issues found"}
                            </div>
                        ) : (
                            options
                                .filter((item) => !normalizedExcludeKeys.has(item.key.toUpperCase()))
                                .map((item) => {
                                    const checked = isSelected(item.key);
                                    const isSupport = isPortalOrUnKey(item.key);
                                    return (
                                        <div
                                            key={item.key}
                                            onClick={() => toggleIssue(item)}
                                            className={`flex items-center gap-2.5 px-3 py-2.5 cursor-pointer transition-colors text-sm select-none ${checked ? "bg-brand-primary/5 hover:bg-brand-primary/10" : "hover:bg-neutral-50"
                                                }`}
                                        >
                                            <div onClick={(e) => e.stopPropagation()}>
                                                <Checkbox
                                                    checked={checked}
                                                    onChange={() => toggleIssue(item)}
                                                    className="cursor-pointer"
                                                />
                                            </div>
                                            <IssueTypeIcon issueType={isSupport ? "Support Request" : item.issueType} className="w-4 h-4 flex-shrink-0" />
                                            <span className="font-semibold text-neutral-900 whitespace-nowrap">
                                                {item.key}
                                            </span>
                                            <span
                                                className="text-neutral-600 text-xs truncate flex-1"
                                                title={item.summary}
                                            >
                                                {item.summary}
                                            </span>
                                            {item.status && (
                                                <span className="text-[11px] text-neutral-400 shrink-0">
                                                    {item.status}
                                                </span>
                                            )}
                                        </div>
                                    );
                                })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
