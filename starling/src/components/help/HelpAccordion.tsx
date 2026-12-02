"use client";

import React, { useState } from 'react';
import { AccordionItem } from './AccordionItem';
import { Accordion } from '@/components/ui';

interface Section {
    id: string;
    title: string;
    content: string;
}

interface HelpAccordionProps {
    sections: Section[];
}

export function HelpAccordion({ sections }: HelpAccordionProps) {
    const [openId, setOpenId] = useState<string | null>(null);

    const toggle = (id: string) => {
        setOpenId(openId === id ? null : id);
    };

    return (
        <Accordion className="border-t-0">
            {sections.map((section) => (
                <AccordionItem
                    key={section.id}
                    title={section.title}
                    isOpen={openId === section.id}
                    onClick={() => toggle(section.id)}
                >
                    <div
                        className="text-sm text-neutral-600 leading-relaxed"
                        dangerouslySetInnerHTML={{ __html: section.content }}
                    />
                </AccordionItem>
            ))}
        </Accordion>
    );
}
