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
    HelpCircle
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
};

interface IconComponentProps {
    name: string;
    className?: string;
}

export const IconComponent: React.FC<IconComponentProps> = ({ name, className }) => {
    const Icon = iconMap[name] || HelpCircle;
    return <Icon className={className} />;
};

