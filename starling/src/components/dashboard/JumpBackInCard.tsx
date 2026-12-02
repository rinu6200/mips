"use client";

import React from 'react';
import { Flex, Button, Card, CardHeader, CardContent, CardTitle, IconComponent, ListItem } from '../ui';
import { Zap, Edit2 } from 'lucide-react';

interface JumpBackInItem {
    title: string;
    lastVisited: string;
    icon: string;
}

interface JumpBackInCardProps {
    items: JumpBackInItem[];
}

export const JumpBackInCard: React.FC<JumpBackInCardProps> = ({ items }) => {
    return (
        <Card>
            <CardHeader withBorder>
                <Flex align="center" gap="sm">
                    <Zap className="w-5 h-5 text-blue-500" />
                    <CardTitle>Jump Back In</CardTitle>
                </Flex>
                <Button variant='ghost' size='sm' icon={Edit2} pill title='Edit' />
            </CardHeader>
            <CardContent noPadding>
                <Flex direction="column" gap="1">
                    {items.map((item, index) => (
                        <ListItem
                            key={index}
                            icon={(props: { className?: string }) => <IconComponent name={item.icon} className={props.className} />}
                            iconColor="text-blue-500"
                            iconBgColor="bg-blue-500/10"
                            title={item.title}
                            description={`Last visited: ${item.lastVisited}`}
                        />
                    ))}
                </Flex>
            </CardContent>
        </Card>
    );
};
