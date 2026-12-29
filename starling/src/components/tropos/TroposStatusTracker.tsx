"use client";

import React from 'react';
import { Check, Clock, Loader2, PackageCheck, X, Ban, CircleSlash } from 'lucide-react';
import { Badge, Progress, Text } from '@/components/ui';
import { cn } from '@/lib/utils';
import { buildTrackerSteps, type TrackerStep, type TrackerStepState } from './troposStatus';
import type { TroposRequest } from './types';

interface TroposStatusTrackerProps {
    request: TroposRequest;
    className?: string;
}

const STATE_TEXT: Record<TrackerStepState, string> = {
    completed: 'Done',
    current: 'In progress',
    upcoming: 'Not started',
    stopped: 'Stopped',
    failed: 'Failed',
    canceled: 'Canceled',
};

const STATE_BADGE: Partial<Record<TrackerStepState, 'success-light' | 'primary-light' | 'warning-light' | 'danger-light' | 'neutral'>> = {
    completed: 'success-light',
    current: 'primary-light',
    stopped: 'warning-light',
    failed: 'danger-light',
    canceled: 'neutral',
};

function StepIcon({ step }: { step: TrackerStep }) {
    const base = 'w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors';
    switch (step.state) {
        case 'completed':
            return (
                <span className={cn(base, 'bg-status-success text-white')}>
                    <Check className="w-4 h-4 stroke-[2.5]" />
                </span>
            );
        case 'current':
            return (
                <span className={cn(base, 'bg-brand-primary text-white ring-4 ring-brand-primary/15')}>
                    {step.id === 'pending' ? (
                        <Clock className="w-4 h-4" />
                    ) : (
                        <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                    )}
                </span>
            );
        case 'failed':
            return (
                <span className={cn(base, 'bg-status-danger text-white')}>
                    <X className="w-4 h-4 stroke-[2.5]" />
                </span>
            );
        case 'canceled':
            return (
                <span className={cn(base, 'bg-neutral-200 text-neutral-700')}>
                    <Ban className="w-4 h-4" />
                </span>
            );
        case 'stopped':
            return (
                <span className={cn(base, 'bg-card border-2 border-dashed border-neutral-300 text-neutral-500')}>
                    <CircleSlash className="w-4 h-4" />
                </span>
            );
        case 'upcoming':
        default:
            return (
                <span className={cn(base, 'bg-card border-2 border-border text-neutral-400')}>
                    {step.id === 'end' ? <PackageCheck className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                </span>
            );
    }
}

/**
 * Request progress as vertical steps: Pending → In Progress → Success, with
 * Error or Canceled as the alternative end. While In Progress, the current
 * workflow stage and the percentage are shown inside that step.
 */
export function TroposStatusTracker({ request, className }: TroposStatusTrackerProps) {
    const steps = buildTrackerSteps(request);
    const { workflow_details: wf } = request;

    return (
        <ol aria-label="Request progress" className={cn('flex flex-col', className)}>
            {steps.map((step, index) => {
                const isLast = index === steps.length - 1;
                const isCurrent = step.state === 'current';
                const isUpcoming = step.state === 'upcoming';
                const showWorkflow = step.id === 'in-progress' && isCurrent;
                const badgeVariant = STATE_BADGE[step.state];

                return (
                    <li
                        key={step.id}
                        aria-current={isCurrent ? 'step' : undefined}
                        className="relative flex items-stretch gap-4"
                    >
                        {/* Indicator and connector */}
                        <div className="flex flex-col items-center" aria-hidden="true">
                            <StepIcon step={step} />
                            {!isLast && (
                                <span
                                    className={cn(
                                        'w-0.5 flex-1 my-1.5 min-h-[24px] rounded-full',
                                        step.state === 'completed' ? 'bg-status-success' : 'bg-border'
                                    )}
                                />
                            )}
                        </div>

                        {/* Content */}
                        <div
                            className={cn(
                                'flex-1 min-w-0',
                                isLast ? 'pb-0' : 'pb-6',
                                isCurrent && 'rounded-xl border border-brand-primary/20 bg-brand-primary/5 p-4 -mt-2 mb-4'
                            )}
                        >
                            <div className="flex flex-wrap items-center gap-2 min-h-8">
                                <Text
                                    size="sm"
                                    weight={isCurrent ? 'bold' : 'semibold'}
                                    className={isUpcoming ? 'text-muted-foreground' : 'text-foreground'}
                                >
                                    {step.label}
                                </Text>
                                {badgeVariant ? (
                                    <Badge variant={badgeVariant} size="sm">
                                        {STATE_TEXT[step.state]}
                                    </Badge>
                                ) : (
                                    <span className="sr-only">{STATE_TEXT[step.state]}</span>
                                )}
                            </div>

                            <Text size="sm" className="text-muted-foreground mt-0.5 block">
                                {step.description}
                            </Text>

                            {showWorkflow && (
                                <div className="mt-3 space-y-2">
                                    <Progress value={wf.percentage_complete} size="md" variant="primary" />
                                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                                        <Text size="xs" className="text-muted-foreground">
                                            {wf.next_workflow_stage
                                                ? `Next: ${wf.next_workflow_stage}`
                                                : 'Last stage'}
                                        </Text>
                                        <Text size="xs" weight="semibold" className="text-foreground">
                                            {wf.percentage_complete}% complete
                                        </Text>
                                    </div>
                                </div>
                            )}
                        </div>
                    </li>
                );
            })}
        </ol>
    );
}
