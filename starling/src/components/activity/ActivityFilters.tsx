"use client";

import React from 'react';
import { Download } from 'lucide-react';
import { Flex, Select, Button } from '@/components/ui';

export function ActivityFilters() {
    return (
        <Flex
            align="center"
            justify="between"
            wrap="wrap"
            gap="md"
            className="px-6 py-4 border-b border-border bg-neutral-50/30"
        >
            <Flex align="center" gap="sm">
                <Select
                    variant="compact"
                    defaultValue="all"
                    clearable={false}
                    searchable={false}
                    options={[
                        { value: 'all', label: 'All Activity' }
                    ]}
                    className="w-40"
                />
                <Select
                    variant="compact"
                    defaultValue="all"
                    clearable={false}
                    searchable={false}
                    options={[
                        { value: 'all', label: 'All Users' }
                    ]}
                    className="w-36"
                />
                <Select
                    variant="compact"
                    defaultValue="oldest"
                    clearable={false}
                    searchable={false}
                    options={[
                        { value: 'oldest', label: 'Oldest First' },
                        { value: 'newest', label: 'Newest First' }
                    ]}
                    className="w-36"
                />
            </Flex>
            <Button
                variant="default"
                size="sm"
                icon={Download}
                className="font-bold border-border"
            >
                Export Activity Log
            </Button>
        </Flex>
    );
}
