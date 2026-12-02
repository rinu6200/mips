import React from 'react';
import { LucideIcon, Bug, Zap, Star, BookOpen, CheckSquare, LifeBuoy, KeyRound, FileCheck } from 'lucide-react';

export interface IssueTypeConfig {
    Icon: LucideIcon;
    colorClass: string;
}

export const getIssueTypeConfig = (issueType?: string): IssueTypeConfig => {
    const type = (issueType || '').toLowerCase();
    if (type.includes('bug')) {
        return { Icon: Bug, colorClass: 'text-red-500' };
    }
    if (type.includes('epic')) {
        return { Icon: Zap, colorClass: 'text-purple-500' };
    }
    if (type.includes('feature')) {
        return { Icon: Star, colorClass: 'text-amber-500' };
    }
    if (type.includes('story')) {
        return { Icon: BookOpen, colorClass: 'text-green-500' };
    }
    if (type.includes('eval') || type.includes('license')) {
        return { Icon: FileCheck, colorClass: 'text-indigo-500' };
    }
    if (type.includes('access')) {
        return { Icon: KeyRound, colorClass: 'text-teal-500' };
    }
    if (type.includes('support') || type.includes('service') || type.includes('portal') || type.includes('desk') || type.includes('request')) {
        return { Icon: LifeBuoy, colorClass: 'text-sky-500' };
    }
    return { Icon: CheckSquare, colorClass: 'text-blue-500' };
};

interface IssueTypeIconProps {
    issueType?: string;
    className?: string;
}

export const IssueTypeIcon: React.FC<IssueTypeIconProps> = ({ issueType, className = 'w-4 h-4' }) => {
    const { Icon, colorClass } = getIssueTypeConfig(issueType);
    return <Icon className={`${className} ${colorClass}`} />;
};

export const getRelatedRequestStatusVariant = (status: string): any => {
    switch (status?.toLowerCase()) {
        case "to do": return "neutral";
        case "done": return "amber-light";
        case "in progress": return "success-light";
        default: return "neutral";
    }
};
