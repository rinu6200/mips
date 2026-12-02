"use client";

import React, { useState } from 'react';
import {
    Check,
    X,
    ChevronDown,
    Milestone,
    Send,
    Activity,
    MessageSquareQuote,
    CheckCircle2,
    Archive,
    ClipboardCheck,
    Building2,
    ShieldCheck,
    Cpu,
    RotateCcw,
    Info,
} from 'lucide-react';
import { TicketData, StatusTransition } from './types';
import { resolveLifecycle, ResolvedLifecycleStage } from './lifecycleConfig';
import { Card, CardHeader, CardTitle, CardContent, Text, Badge, Flex } from '@/components/ui';
import { cn } from '@/lib/utils';

interface TicketLifecycleTrackerProps {
    ticket: TicketData;
    daysInStatus?: number | null;
    statusHistory?: StatusTransition[];
    changelog?: any;
    evalRequestTypeId?: string;
    gfEvalRequestTypeId?: string;
    className?: string;
}

function getStageIcon(iconName: string) {
    switch (iconName) {
        case 'send':
            return Send;
        case 'activity':
            return Activity;
        case 'message':
            return MessageSquareQuote;
        case 'check':
            return CheckCircle2;
        case 'archive':
            return Archive;
        case 'clipboard':
            return ClipboardCheck;
        case 'building':
            return Building2;
        case 'shield':
            return ShieldCheck;
        case 'cpu':
            return Cpu;
        default:
            return Milestone;
    }
}

export const TicketLifecycleTracker: React.FC<TicketLifecycleTrackerProps> = ({
    ticket,
    daysInStatus,
    statusHistory,
    changelog,
    evalRequestTypeId,
    gfEvalRequestTypeId,
    className,
}) => {
    // Accordion is collapsed by default per requirements
    const [isExpanded, setIsExpanded] = useState(false);

    const lifecycle = resolveLifecycle({
        ticket,
        daysInStatus,
        statusHistory,
        changelog,
        evalRequestTypeId,
        gfEvalRequestTypeId,
    });

    // Hidden for unsupported request types (e.g. Access Request)
    if (!lifecycle) {
        return null;
    }

    const { stages, currentStageLabel, isReopened, isUnsuccessful, terminalReason } = lifecycle;

    // Badge styling for summary in collapsed state
    const getSummaryBadgeVariant = () => {
        if (isReopened) return 'warning-light';
        if (isUnsuccessful) return 'danger-light';
        const label = currentStageLabel.toLowerCase();
        if (label.includes('awaiting') || label.includes('response')) return 'info-light';
        if (label.includes('resolved') || label.includes('fixed')) return 'teal-light';
        if (label.includes('closed') || label.includes('done')) return 'neutral';
        if (label.includes('approval') || label.includes('review')) return 'amber-light';
        if (label.includes('progress') || label.includes('evaluation')) return 'success-light';
        return 'primary-light';
    };

    return (
        <Card className={cn('transition-all', className)}>
            <CardHeader className="py-2.5 px-3">
                <button
                    type="button"
                    className="flex items-center justify-between w-full gap-2 text-left bg-transparent border-0 p-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary rounded"
                    aria-expanded={isExpanded}
                    aria-label={`Ticket Lifecycle. Currently ${currentStageLabel}. Click to ${isExpanded ? 'collapse' : 'expand'}.`}
                    onClick={() => setIsExpanded((prev) => !prev)}
                >
                    <CardTitle className="flex items-center gap-2 min-w-0 pointer-events-none">
                        <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                            <Milestone className="w-3.5 h-3.5 text-brand-primary" />
                        </div>
                        <span className="truncate">Ticket Lifecycle</span>
                    </CardTitle>

                    <Flex align="center" gap="xs" className="flex-shrink-0">
                        {/* Compact summary when collapsed */}
                        {!isExpanded && (
                            <Badge variant={getSummaryBadgeVariant()} size="sm" className="max-w-[170px] truncate">
                                {currentStageLabel}
                            </Badge>
                        )}
                        <ChevronDown
                            className={cn(
                                'w-4 h-4 text-neutral-400 transition-transform duration-200',
                                isExpanded && 'rotate-180'
                            )}
                            aria-hidden="true"
                        />
                    </Flex>
                </button>
            </CardHeader>

            {isExpanded && (
                <CardContent className="pt-2 pb-4">
                    <div className="flex flex-col">
                        {stages.map((stage: ResolvedLifecycleStage, index: number) => {
                            const isLast = index === stages.length - 1;
                            const StageIcon = getStageIcon(stage.iconName);
                            const isCompleted = stage.state === 'completed';
                            const isCurrent = stage.state === 'current';
                            const isUpcoming = stage.state === 'upcoming';

                            return (
                                <div key={stage.id} className="relative flex items-start gap-3">
                                    {/* Left: Indicator & connecting line */}
                                    <div className="flex flex-col items-center flex-shrink-0 pt-0.5">
                                        {/* Indicator circle */}
                                        <div
                                            className={cn(
                                                'w-5 h-5 rounded-full flex items-center justify-center transition-all',
                                                isCompleted && 'bg-emerald-500 text-white shadow-xs',
                                                isCurrent &&
                                                !stage.isUnsuccessful &&
                                                'bg-amber-500 text-white ring-4 ring-amber-100 dark:ring-amber-900/40 shadow-xs',
                                                isCurrent &&
                                                stage.isUnsuccessful &&
                                                'bg-rose-500 text-white ring-4 ring-rose-100 dark:ring-rose-900/40 shadow-xs',
                                                isUpcoming &&
                                                'bg-neutral-50 dark:bg-neutral-10 border-1 border-neutral-300 dark:border-neutral-700 text-neutral-500'
                                            )}
                                        >
                                            {isCompleted ? (
                                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                            ) : isCurrent && stage.isUnsuccessful ? (
                                                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                                            ) : isCurrent && stage.isReopened ? (
                                                <RotateCcw className="w-3 h-3 stroke-[2.5]" />
                                            ) : (
                                                <StageIcon
                                                    className={cn(
                                                        'w-3.5 h-3.5',
                                                        isCurrent ? 'stroke-[2.5]' : 'stroke-[1.8]'
                                                    )}
                                                />
                                            )}
                                        </div>

                                        {/* Connecting vertical line */}
                                        {!isLast && (
                                            <div
                                                className={cn(
                                                    'w-0.5 my-1.5 flex-1 min-h-[24px] transition-colors',
                                                    isCompleted
                                                        ? 'bg-emerald-500 dark:bg-emerald-600'
                                                        : 'bg-neutral-200 dark:bg-neutral-500'
                                                )}
                                            />
                                        )}
                                    </div>

                                    {/* Right: Stage content */}
                                    <div
                                        className={cn(
                                            'flex-1 min-w-0 pb-4',
                                            isCurrent &&
                                            'p-2.5 rounded-xl border border-amber-200/80 dark:border-amber-800/50 bg-amber-50/50 dark:bg-amber-950/20 mb-2 -mt-2'
                                        )}
                                    >
                                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                            <Text
                                                size="sm"
                                                weight={isCurrent ? 'bold' : isCompleted ? 'semibold' : 'medium'}
                                                color={isUpcoming ? 'neutral-400' : 'neutral-900'}
                                                className="truncate"
                                            >
                                                {stage.label}
                                            </Text>

                                            {stage.isReopened && (
                                                <Badge variant="warning-light" size="sm">
                                                    Reopened
                                                </Badge>
                                            )}

                                            {stage.isUnsuccessful && (
                                                <Badge variant="danger-light" size="sm">
                                                    {stage.terminalReason || terminalReason || 'Declined'}
                                                </Badge>
                                            )}

                                            {isCurrent && !stage.isReopened && !stage.isUnsuccessful && (
                                                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 bg-amber-100/90 dark:bg-amber-900/60 px-1.5 py-0.5 rounded">
                                                    Active
                                                </span>
                                            )}
                                        </div>

                                        {/* Line 2: Standardized duration label / fallback (two-line layout per stage) */}
                                        {stage.durationText && (
                                            <Text
                                                size="xs"
                                                color="neutral-400"
                                                className="mt-0.5 block text-neutral-400 dark:text-neutral-500 leading-relaxed font-normal"
                                            >
                                                {stage.durationText}
                                            </Text>
                                        )}

                                        {/* Contextual notice if user action is needed */}
                                        {isCurrent && stage.contextualInfo && (
                                            <div className="mt-2 p-2 rounded-lg bg-sky-50 dark:bg-sky-950/30 border border-sky-100 dark:border-sky-900/40 text-xs text-sky-800 dark:text-sky-300 flex items-start gap-1.5">
                                                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                                                <span className="leading-relaxed">{stage.contextualInfo}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </CardContent>
            )}
        </Card>
    );
};
