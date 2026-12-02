"use client";

import React from 'react';
import { Flex, Tabs } from '@/components/ui';
import { useUserSession } from '@/hooks/useUserSession';
import { ACCOUNT_TYPE_CUSTOMER } from '@/config/constants';

interface SettingsTabsProps {
    activeTab: 'general' | 'site_id'  | 'download_hub';
    setActiveTab: (tab: 'general' | 'site_id' | 'download_hub') => void;
}

const BASE_TABS = [
    { id: 'general', label: 'General' },
    { id: 'site_id', label: 'Site ID' },
    { id: 'download_hub', label: 'Download Hub' },
] as const;

export function SettingsTabs({ activeTab, setActiveTab }: SettingsTabsProps) {
    const { user } = useUserSession();
    
    const tabs = user?.accountType === ACCOUNT_TYPE_CUSTOMER
        ? BASE_TABS.filter((t) => t.id !== 'download_hub')
        : [...BASE_TABS];


    return (
        <Flex justify="between" align="center" className="px-6 border-b border-border bg-card">
            <Tabs
                tabs={tabs}
                activeTab={activeTab}
                onTabChange={setActiveTab as any}
                variant="underline"
                containerClassName="!mb-0 !mt-0 border-none"
                className="!py-5"
            />
        </Flex>
    );
}
