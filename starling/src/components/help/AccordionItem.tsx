"use client";

import React from 'react';
import { AccordionItem as UIAccordionItem } from '@/components/ui';

interface AccordionItemProps {
    title: string;
    isOpen: boolean;
    onClick: () => void;
    children: React.ReactNode;
}

export function AccordionItem({ title, isOpen, onClick, children }: AccordionItemProps) {
    return (
        <UIAccordionItem
            id={title}
            title={<span className="text-[15px] font-bold text-neutral-900">{title}</span>}
            isExpanded={isOpen}
            onToggle={onClick}
        >
            {children}
        </UIAccordionItem>
    );
}
