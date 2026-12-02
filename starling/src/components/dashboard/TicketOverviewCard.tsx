"use client";

import React from 'react';
import { Card, CardContent } from "@/components/ui/Card/Card";
import { Flex, Text, Title, Grid, Spin } from '@/components/ui';
import { Users, AlertCircle, RotateCcw } from 'lucide-react';

import { useRouter } from 'next/navigation';

interface TicketOverviewData {
    unassigned: number;
    urgentTickets: number;
    inProgress: number;
}

interface TicketOverviewCardProps {
    data: TicketOverviewData;
    isInternal?: boolean;
    loading?: boolean;
}

export const TicketOverviewCard: React.FC<TicketOverviewCardProps> = ({ data, isInternal = false, loading = false }) => {
    const router = useRouter();
    const allMetrics = [
        {
            value: data.unassigned,
            label: 'Unassigned Requests',
            icon: Users,
            color: 'text-status-info dark:text-status-info',
            bg: 'bg-status-info/10',
            filter: 'unassigned',
            show: isInternal
        },
        {
            value: data.urgentTickets,
            label: 'Critical Requests',
            icon: AlertCircle,
            color: 'text-status-danger dark:text-status-danger',
            bg: 'bg-status-danger/10',
            filter: 'critical',
            show: true
        },
        {
            value: data.inProgress,
            label: 'In Progress Requests',
            icon: RotateCcw,
            color: 'text-status-success dark:text-status-success',
            bg: 'bg-status-success/10',
            filter: 'in-progress',
            show: true
        },
    ];

    const metrics = allMetrics.filter(m => m.show);

    return (
        <Grid cols={{ base: 1, md: 3 }} gap="1.5rem">
            {metrics.map((metric) => (
                <Card
                    key={metric.label}
                    className={`transition-shadow ${loading ? "cursor-default" : "cursor-pointer hover:shadow-xl"}`}
                    onClick={loading ? undefined : () => router.push(`/tickets?filter=${metric.filter}`)}
                >
                    <CardContent className="p-4">
                        <Flex justify="between" align="start" className="mb-2">
                            <div className={`p-4 rounded-full ${metric.bg}`}>
                                <metric.icon className={`w-6 h-6 ${metric.color}`} />
                            </div>
                            <Flex direction="column" gap="0" align="end" className="text-right">
                                {loading ? (
                                    <div className="h-[30px] flex items-center justify-end">
                                        <Spin size="sm" />
                                    </div>
                                ) : (
                                    <Text
                                        weight="bold"
                                        size="3xl"
                                        className={`text-neutral-900 ${metric.color
                                            .split(" ")
                                            .map((cls) => (cls.startsWith("dark:") ? cls : `dark:${cls}`))
                                            .join(" ")} leading-none`}
                                    >
                                        {metric.value.toLocaleString()}
                                    </Text>
                                )}
                                <Text variant="muted" size="sm" className="mt-1">
                                    {metric.label}
                                </Text>
                            </Flex>
                        </Flex>
                    </CardContent>
                </Card>
            ))}
        </Grid>
    );
};


