"use client";

import React from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui';

interface HelpSearchProps {
    searchQuery: string;
    setSearchQuery: (query: string) => void;
}

export function HelpSearch({ searchQuery, setSearchQuery }: HelpSearchProps) {
    return (
        <Input
            icon={Search}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search help center"
            className="w-full md:w-80 h-[42px] border-border"
            containerClassName="mb-0"
        />
    );
}
