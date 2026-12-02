"use client";
import React from 'react';
import { LucideIcon } from 'lucide-react';

export const IconBadge: React.FC<{ icon: LucideIcon; color: string; bgColor: string; className?: string }> = ({
    icon: Icon,
    color,
    bgColor,
    className = ""
}) => (
    <div className={`p-2 rounded-lg ${bgColor} ${className}`}>
        <Icon className={`w-4 h-4 m-auto ${color}`} />
    </div>
);
