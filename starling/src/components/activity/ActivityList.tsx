"use client";

import React from 'react';
import { ActivityItem } from './ActivityItem';
import { Flex } from '@/components/ui';

const mockActivities = [
    {
        id: '1',
        initials: 'MJ',
        userName: 'Me',
        description: 'Ticket created',
        metadata: 'Priority: Urgent',
        timestamp: 'Apr 29, 2025 - 14:15',
        colorClass: 'bg-teal-900'
    },
    {
        id: '2',
        initials: 'MJ',
        userName: 'Me',
        description: 'Ticket created',
        metadata: 'Priority: Urgent',
        timestamp: 'Apr 29, 2025 - 14:15',
        colorClass: 'bg-teal-900'
    }
];

export function ActivityList() {
    return (
        <Flex direction="column" className="max-h-[600px] overflow-y-auto scrollbar-thin scrollbar-thumb-neutral-200">
            {mockActivities.map((activity) => (
                <ActivityItem key={activity.id} {...activity} />
            ))}
        </Flex>
    );
}
