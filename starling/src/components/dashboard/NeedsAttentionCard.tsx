"use client";

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle, ListItem, Flex, Button } from "@/components/ui";
import { IconComponent } from './IconComponent';
import { Bell, Edit2 } from 'lucide-react';

interface NeedsAttentionItem {
    title: string;
    description: string;
    icon: string;
}

interface NeedsAttentionCardProps {
    items: NeedsAttentionItem[];
}

export const NeedsAttentionCard: React.FC<NeedsAttentionCardProps> = ({ items }) => {
    return (
        <Card variant='warning'>
            <CardHeader withBorder>
                <Flex align="center" gap="sm">
                    <Bell className="w-5 h-5 text-amber-500" />
                    <CardTitle>Needs Attention</CardTitle>
                </Flex>
                <Button variant='ghost' size='sm' icon={Edit2} pill title='Edit' />
            </CardHeader>
            <CardContent noPadding>
                <Flex direction="column" gap="1">
                    {items.map((item, index) => (
                        <ListItem
                            key={index}
                            icon={(props: { className?: string }) => <IconComponent name={item.icon} className={props.className} />}
                            iconColor="text-amber-500"
                            iconBgColor="bg-amber-500/10"
                            title={item.title}
                            description={item.description}
                        />
                    ))}
                </Flex>
            </CardContent>
        </Card>
    );
};
