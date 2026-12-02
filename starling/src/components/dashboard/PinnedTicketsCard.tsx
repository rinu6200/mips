"use client";

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle, ListItem, Flex, Button } from "@/components/ui";
import { Ticket, Edit2 } from 'lucide-react';

interface PinnedTicketItem {
    id: string;
    title: string;
}

interface PinnedTicketsCardProps {
    items: PinnedTicketItem[];
}

const DotIcon = ({ className }: { className?: string }) => (
    <div className={`${className} !w-3 !h-3 rounded-full bg-current`} />
);

const TICKET_COLORS = [
    { text: 'text-pink-500' },
    { text: 'text-blue-500' },
    { text: 'text-violet-500' },
    { text: 'text-emerald-500' },
    { text: 'text-amber-500' },
    { text: 'text-indigo-500' },
];

export const PinnedTicketsCard: React.FC<PinnedTicketsCardProps> = ({ items }) => {
    return (
        <Card>
            <CardHeader withBorder>
                <Flex align="center" gap="sm">
                    <Ticket className="w-5 h-5 text-pink-500" />
                    <CardTitle>Pinned Requests</CardTitle>
                </Flex>
                <Button variant='ghost' size='sm' icon={Edit2} pill title='Edit' />
            </CardHeader>
            <CardContent noPadding>
                <Flex direction="column" gap="1">
                    {items.map((item, index) => {
                        const colorSet = TICKET_COLORS[index % TICKET_COLORS.length];
                        return (
                            <ListItem
                                key={index}
                                icon={DotIcon}
                                iconColor={colorSet.text}
                                iconBgColor="bg-transparent"
                                title={`${item.id.replace(/^[A-Z]+-/, "")}·${item.title}`}
                            />
                        );
                    })}
                </Flex>
            </CardContent>
        </Card>
    );
};
