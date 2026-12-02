"use client";

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle, ListItem, Flex, Button } from '../ui';
import { IconComponent } from './IconComponent';
import { LayoutGrid, Edit2 } from 'lucide-react';

interface PinnedProjectItem {
    title: string;
    icon: string;
}

interface PinnedProjectsCardProps {
    items: PinnedProjectItem[];
}

export const PinnedProjectsCard: React.FC<PinnedProjectsCardProps> = ({ items }) => {
    return (
        <Card>
            <CardHeader withBorder>
                <Flex align="center" gap="sm">
                    <LayoutGrid className="w-5 h-5 text-violet-500" />
                    <CardTitle>Pinned projects</CardTitle>
                </Flex>
                <Button variant='ghost' size='sm' icon={Edit2} pill title='Edit' />
            </CardHeader>
            <CardContent noPadding>
                <Flex direction="column" gap="1">
                    {items.map((item, index) => (
                        <ListItem
                            key={index}
                            icon={(props: { className?: string }) => <IconComponent name={item.icon} className={props.className} />}
                            iconColor="text-violet-500"
                            iconBgColor="bg-violet-500/10"
                            title={item.title}
                        />
                    ))}
                </Flex>
            </CardContent>
        </Card>
    );
};
