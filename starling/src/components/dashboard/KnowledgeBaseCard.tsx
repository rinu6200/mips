"use client";

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle, ListItem, Flex, Button, Text } from "@/components/ui";
import { IconComponent } from './IconComponent';
import { BookOpen, Edit2 } from 'lucide-react';

interface KnowledgeBaseItem {
    title: string;
    description: string;
    icon: string;
}

interface KnowledgeBaseCardProps {
    items: KnowledgeBaseItem[];
}

export const KnowledgeBaseCard: React.FC<KnowledgeBaseCardProps> = ({ items }) => {
    return (
        <Card className="col-span-1 lg:col-span-2">
            <CardHeader withBorder>
                <Flex align="center" gap="sm">
                    <BookOpen className="w-5 h-5 text-emerald-500" />
                    <CardTitle>Knowledge Base</CardTitle>
                </Flex>
                <Button variant='ghost' size='sm' icon={Edit2} pill title='Edit' />
            </CardHeader>
            <CardContent>
                <Flex direction='row' gap='4' className="grid md:grid-cols-2 gap-4">
                    {items.map((item, index) => (
                        <ListItem
                            key={index}
                            icon={(props: { className?: string }) => <IconComponent name={item.icon} className={props.className} />}
                            iconColor="text-emerald-500"
                            iconBgColor="bg-emerald-500/10"
                            title={item.title}
                            description={item.description}
                        />
                    ))}
                </Flex>
            </CardContent>
        </Card>
    );
};
