"use client";

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle, ListItem, Flex, Button, Avatar } from "@/components/ui";
import { UserCheck, Edit2 } from 'lucide-react';

interface PinnedCustomerItem {
    initials: string;
    name: string;
}

interface PinnedCustomersCardProps {
    items: PinnedCustomerItem[];
}

const AVATAR_VARIANTS = ["purple", "blue", "pink", "teal", "amber", "success", "info", "violet"];

export const PinnedCustomersCard: React.FC<PinnedCustomersCardProps> = ({ items }) => {
    return (
        <Card>
            <CardHeader withBorder>
                <Flex align="center" gap="sm">
                    <UserCheck className="w-5 h-5 text-indigo-500" />
                    <CardTitle>Pinned Customers</CardTitle>
                </Flex>
                <Button variant='ghost' size='sm' icon={Edit2} pill title='Edit' />
            </CardHeader>
            <CardContent noPadding>
                <Flex direction="column" gap="1">
                    {items.map((item, index) => {
                        const variant = AVATAR_VARIANTS[index % AVATAR_VARIANTS.length];
                        return (
                            <ListItem
                                key={index}
                                icon={<Avatar name={item.name} initials={item.initials} size="sm" variant={variant} />}
                                iconBgColor="bg-transparent"
                                title={item.name}
                            />
                        );
                    })}
                </Flex>
            </CardContent>
        </Card>
    );
};
