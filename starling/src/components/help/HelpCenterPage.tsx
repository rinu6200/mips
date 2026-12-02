"use client";

import React, { useState } from 'react';
import { DashboardLayout } from '../layout/DashboardLayout';
import { PageHeader } from '../layout/PageHeader';
import { PageContent } from '../layout/PageContent';
import { HelpSearch } from './HelpSearch';
import { HelpAccordion } from './HelpAccordion';
import { Title, Card, CardContent, Empty, Flex } from '@/components/ui';

const helpSections = [
    {
        id: '1',
        title: 'Training Documents',
        content: '<p>Access all internal training materials, including deck presentations, video recordings, and quick-start guides for new team members.</p>'
    },
    {
        id: '2',
        title: 'MIPS Internal Processes',
        content: '<p>Detailed documentation on our SOPs, ticket handling procedures, escalation paths, and department-specific workflows.</p>'
    },
    {
        id: '3',
        title: 'Common Tools',
        content: '<p>Guides and troubleshooting for our core software stack: JIRA, Confluence, Slack integration, and our internal configuration portal.</p>'
    },
    {
        id: '4',
        title: 'Support Resources',
        content: '<p>Contact directories, on-call schedules, and external partner support links for rapid issue resolution.</p>'
    },
    {
        id: '5',
        title: 'Latest Updates',
        content: '<p>Stay informed about recent system changes, platform releases, and upcoming maintenance windows across all environments.</p>'
    }
];

export function HelpCenterPage() {
    const [searchQuery, setSearchQuery] = useState('');

    const filteredSections = helpSections.filter(section =>
        section.title.toLowerCase().includes(searchQuery.toLowerCase())
    );

    return (
        <DashboardLayout>
            <Flex direction="column" className="bg-neutral-50/30 min-h-[calc(100vh-80px)]">
                <PageHeader className="px-6 sm:px-8 py-4 md:py-6">
                    <Title level={1}>Help Center</Title>
                </PageHeader>

                <PageContent className="px-4 sm:px-8 py-4 md:py-8">
                    <div className="lg:w-3/4">
                        <Card shadow="sm" className="overflow-hidden border-border">
                            <CardContent noPadding>
                                <div className="px-6 py-4 border-b border-border bg-neutral-50/50">
                                    <HelpSearch searchQuery={searchQuery} setSearchQuery={setSearchQuery} />
                                </div>

                                {filteredSections.length > 0 ? (
                                    <HelpAccordion sections={filteredSections} />
                                ) : (
                                    <Empty
                                        message={`No documentation found matching "${searchQuery}"`}
                                        heading="No Results"
                                        containerClassName="p-12 min-h-[300px]"
                                    />
                                )}
                            </CardContent>
                        </Card>
                    </div>
                </PageContent>
            </Flex>
        </DashboardLayout>
    );
}
