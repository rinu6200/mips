"use client";

import React from "react";
import { Check } from "lucide-react";

export interface StepState {
    title: string;
    description: string;
    complete: boolean;
}

/** Steps are freely navigable; status shows which still need information. */
export function StepIndicator({ steps, current, onSelect }: { steps: StepState[]; current: number; onSelect: (index: number) => void }) {
    return (
        <nav aria-label="Evaluation request steps">
            <ol className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {steps.map((step, index) => {
                    const active = index === current;
                    return (
                        <li key={step.title}>
                            <button
                                type="button"
                                onClick={() => onSelect(index)}
                                aria-current={active ? "step" : undefined}
                                className={`w-full h-full text-left rounded-xl border px-3 py-2.5 flex items-start gap-3 transition-colors ${active
                                    ? "border-brand-primary bg-brand-primary/5"
                                    : "border-border hover:border-neutral-300 dark:hover:border-neutral-600"}`}
                            >
                                <span
                                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 ${step.complete
                                        ? "bg-status-success text-white"
                                        : active ? "bg-brand-primary text-white" : "bg-neutral-100 dark:bg-neutral-800 text-neutral-500"}`}
                                >
                                    {step.complete ? <Check className="w-4 h-4" aria-label="Complete" /> : index + 1}
                                </span>
                                <span className="flex flex-col min-w-0">
                                    <span className={`text-sm font-semibold ${active ? "text-brand-primary" : ""}`}>{step.title}</span>
                                    <span className="text-xs text-neutral-500 hidden sm:block">{step.complete ? "Complete" : step.description}</span>
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
