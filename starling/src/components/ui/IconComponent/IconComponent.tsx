"use client";
import React from 'react';
import {
    Cpu,
    Smartphone,
    Link,
    FileText,
    Box,
    Package,
    TrendingUp,
    Book,
    Video,
    Cloud,
    Ticket,
    HelpCircle,
    Shield,
    Terminal,
    Zap,
    BookOpen,
    Play,
    Database,
    Binary,
    Activity,
    Lock,
    Settings,
    Layers
} from 'lucide-react';

const iconMap: Record<string, React.ElementType> = {
    Cpu,
    Smartphone,
    Link,
    FileText,
    Box,
    Package,
    TrendingUp,
    Book,
    Video,
    Cloud,
    Ticket,
    HelpCircle,
    Shield,
    Terminal,
    Zap,
    BookOpen,
    Play,
    Database,
    Binary,
    Activity,
    Lock,
    Settings,
    Layers
};

interface IconComponentProps {
    name: string;
    className?: string;
}

export const IconComponent: React.FC<IconComponentProps> = ({ name, className }) => {
    // case-insensitive lookup
    const resolvedName = Object.keys(iconMap).find(
        key => key.toLowerCase() === name.toLowerCase()
    );
    const Icon = (resolvedName ? iconMap[resolvedName] : null) || HelpCircle;
    return <Icon className={className} />;
};
