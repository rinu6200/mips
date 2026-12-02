"use client";

import React, { useState } from 'react';
import {
    Button,
    Checkbox,
    Flex,
    Grid,
    Text,
    Title
} from '@/components/ui';

interface NotificationOption {
    id: string;
    label: string;
}

const notificationOptions: NotificationOption[] = [
    { id: 'ticket_creation', label: 'Ticket creation' },
    { id: 'ticket_escalation', label: 'Ticket escalation' },
    { id: 'ticket_mentions', label: 'Ticket mentions' },
    { id: 'ticket_updates', label: 'Ticket updates' },
    { id: 'package_changes', label: 'Package changes' },
    { id: 'deliverable_changes', label: 'Deliverable changes' },
    { id: 'system_announcements', label: 'System announcements' },
    { id: 'expiring_products', label: 'Expiring products' },
];

export function NotificationSettings() {
    const [settings, setSettings] = useState<{
        email: Record<string, boolean>;
        push: Record<string, boolean>;
        phone: Record<string, boolean>;
    }>({
        email: { ticket_creation: true, ticket_escalation: true, ticket_updates: true, package_changes: true, system_announcements: true },
        push: { ticket_escalation: true, ticket_mentions: true, package_changes: true },
        phone: { ticket_escalation: true },
    });

    const toggleSetting = (type: 'email' | 'push' | 'phone', id: string) => {
        setSettings(prev => ({
            ...prev,
            [type]: {
                ...prev[type],
                [id]: !prev[type][id]
            }
        }));
    };

    const Column = ({ title, type, data }: { title: string; type: 'email' | 'push' | 'phone'; data: Record<string, boolean> }) => (
        <div className="flex-1">
            <Title level={4} className="mb-1">{title}</Title>
            <Text size="sm" color="neutral-500" weight="medium" className="mb-6 block">
                Receive {type === 'email' ? 'emails' : type === 'push' ? 'push notifications' : 'calls/texts'} about recent activity
            </Text>
            <Flex direction="column" gap="md" className="pl-1">
                {notificationOptions.map((opt) => (
                    <Checkbox
                        key={opt.id}
                        label={opt.label}
                        checked={!!data[opt.id]}
                        onChange={() => toggleSetting(type, opt.id)}
                    />
                ))}
            </Flex>
        </div>
    );

    return (
        <Flex direction="column">
            <div className="p-8">
                <Grid cols={{ base: 1, md: 3 }} gap="40">
                    <Column title="Email Notifications" type="email" data={settings.email} />
                    <Column title="Push Notifications" type="push" data={settings.push} />
                    <Column title="Phone Notifications" type="phone" data={settings.phone} />
                </Grid>
            </div>

            {/* Footer */}
            <Flex justify="end" className="px-8 py-5 border-t border-border bg-neutral-10">
                <Button size="md">
                    Save Changes
                </Button>
            </Flex>
        </Flex>
    );
}
