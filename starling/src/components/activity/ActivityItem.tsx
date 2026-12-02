"use client";

import React from 'react';
import { Flex, Avatar, Text, Divider } from '@/components/ui';

interface ActivityItemProps {
    initials: string;
    userName: string;
    description: string;
    metadata?: string;
    timestamp: string;
    colorClass?: string;
}

export function ActivityItem({
    initials,
    userName,
    description,
    metadata,
    timestamp,
    colorClass
}: ActivityItemProps) {
    return (
        <>
            <Flex
                align="center"
                justify="between"
                className="px-6 py-5 hover:bg-neutral-50 transition-colors cursor-pointer group"
            >
                <Flex align="center" gap="md">
                    <Avatar
                        initials={initials}
                        backgroundColor={colorClass?.startsWith('bg-') ? undefined : colorClass} // Fallback if it's not a tailwind class
                        variant={colorClass === 'bg-teal-900' ? 'teal' : 'neutral'}
                        size="md"
                    />
                    <Flex direction="row" align="center" gap="xs" wrap="wrap">
                        <Text weight="bold" size="sm" color="neutral-900">
                            {userName}:
                        </Text>
                        <Text size="sm" color="neutral-500">
                            {description}
                        </Text>
                        {metadata && (
                            <Flex align="center" gap="xs">
                                <Text color="neutral-300" size="xs">•</Text>
                                <Text size="sm" color="neutral-500">
                                    {metadata}
                                </Text>
                            </Flex>
                        )}
                    </Flex>
                </Flex>
                <Text size="xs" weight="medium" color="neutral-400" className="whitespace-nowrap">
                    {timestamp}
                </Text>
            </Flex>
            <Divider />
        </>
    );
}
