"use client";

import React from 'react';
import { DashboardLayout } from '../layout/DashboardLayout';
import { PageHeader } from '../layout/PageHeader';
import { PageContent } from '../layout/PageContent';
import { ActivityFilters } from './ActivityFilters';
import { ActivityList } from './ActivityList';
import { Title, Card, CardContent } from '@/components/ui';

export function ActivityPage() {
    return (
        <DashboardLayout>
            <PageHeader className="px-6 sm:px-8 py-4 md:py-6">
                <Title level={1}>Activity</Title>
            </PageHeader>

            <PageContent className="px-4 sm:px-8 py-4 md:py-8">
                <div className="lg:w-3/4">
                    <Card shadow="sm" className="overflow-hidden border-border">
                        <CardContent noPadding>
                            <ActivityFilters />
                            <ActivityList />
                        </CardContent>
                    </Card>
                </div>
            </PageContent>
        </DashboardLayout>
    );
}
