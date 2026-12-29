"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Cpu, ListChecks, Plus } from 'lucide-react';
import { PageHeader, TitleMain, ActionRight } from '@/components/layout/PageHeader';
import { PageContent } from '@/components/layout/PageContent';
import { Alert, Badge, Button, DataTable, Text, Title, type Column } from '@/components/ui';
import {
    TROPOS_NEW_REQUEST_PATH,
    TROPOS_PAGE_SIZE,
    TROPOS_REQUESTS_PATH,
    formatTroposDateTime,
    getRepoDisplayName,
    getTroposRequestPath,
    getTroposStatusVariant,
} from './troposStatus';
import { useTroposRequests } from '@/hooks/useTropos';
import { TroposNewRequestModal } from './TroposNewRequestModal';
import type { TroposRequest } from './types';

type RequestRow = TroposRequest & { id: string };

/**
 * Keeps the address bar in step with the modal without a navigation, so the list
 * stays mounted: /tropos while the New request modal is open, /tropos/requests
 * otherwise. Both routes render this component, so either URL reloads correctly.
 */
function syncUrl(path: string) {
    if (window.location.pathname !== path) window.history.replaceState(null, '', path);
}

interface TroposRequestsListPageProps {
    /** Open the New request modal on load (the /tropos route). */
    openNewRequest?: boolean;
}

export function TroposRequestsListPage({ openNewRequest = false }: TroposRequestsListPageProps) {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(TROPOS_PAGE_SIZE);
    const [isModalOpen, setIsModalOpen] = useState(openNewRequest);
    const [modalKey, setModalKey] = useState(0);
    const { items, totalItems, totalPages, isLoading, hasData, hasError, refresh } = useTroposRequests(
        page,
        pageSize,
    );

    const openModal = () => {
        setModalKey((key) => key + 1);
        setIsModalOpen(true);
        syncUrl(TROPOS_NEW_REQUEST_PATH);
    };

    const closeModal = () => {
        setIsModalOpen(false);
        syncUrl(TROPOS_REQUESTS_PATH);
    };

    const handleSubmitted = () => {
        // Newest first: show page 1 so the new row is visible behind the modal.
        setPage(1);
        // After a submit, Back from the status page should land on the list, not a fresh form.
        syncUrl(TROPOS_REQUESTS_PATH);
    };

    const rows: RequestRow[] = items.map((item) => ({ ...item, id: item.session_id }));

    const columns: Column<RequestRow>[] = [
        {
            label: 'Request ID',
            key: 'session_id',
            minWidth: 300,
            render: (item) => (
                <Link
                    href={getTroposRequestPath(item.session_id)}
                    className="hyperlink font-mono text-xs whitespace-nowrap"
                >
                    {item.session_id}
                </Link>
            ),
        },
        {
            label: 'GitHub URL',
            key: 'github_url',
            minWidth: 220,
            render: (item) =>
                item.github_url ? (
                    <a
                        href={item.github_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={item.github_url}
                        className="hyperlink text-sm block max-w-[260px] truncate"
                    >
                        {getRepoDisplayName(item.github_url)}
                        <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                ) : (
                    <Text size="sm" className="text-muted-foreground">
                        —
                    </Text>
                ),
        },
        {
            label: 'Mode',
            key: 'mode',
            minWidth: 90,
            render: (item) => (
                <Text size="sm" className="text-foreground">
                    {item.mode ?? '—'}
                </Text>
            ),
        },
        {
            label: 'Status',
            key: 'status',
            minWidth: 120,
            render: (item) => (
                <Badge variant={getTroposStatusVariant(item.status)} size="sm">
                    {item.status}
                </Badge>
            ),
        },
        {
            label: 'Submitted',
            key: 'created_at',
            minWidth: 170,
            render: (item) => (
                <span className="whitespace-nowrap text-sm text-foreground">
                    {formatTroposDateTime(item.created_at)}
                </span>
            ),
        },
        {
            label: 'Last updated',
            key: 'updated_at',
            minWidth: 170,
            render: (item) => (
                <span className="whitespace-nowrap text-sm text-foreground">
                    {formatTroposDateTime(item.updated_at)}
                </span>
            ),
        },
    ];

    return (
        <>
            <PageHeader>
                <TitleMain>
                    <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-brand-primary/10 text-brand-primary">
                            <Cpu className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div>
                            <Title level={3} className="font-bold text-foreground">
                                Tropos
                            </Title>
                            <Text size="xs" className="text-muted-foreground">
                                Translate GitHub repositories to RISC-V.
                            </Text>
                        </div>
                    </div>
                </TitleMain>
                <ActionRight>
                    <Button variant="primary" size="sm" icon={Plus} onClick={openModal}>
                        New request
                    </Button>
                </ActionRight>
            </PageHeader>

            <PageContent>
                {hasError && (
                    <div className="mb-4 space-y-3">
                        <Alert
                            variant={hasData ? 'warning' : 'danger'}
                            description={
                                hasData
                                    ? "We couldn't update the list. The statuses below may be out of date."
                                    : "We couldn't load your requests."
                            }
                        />
                        <Button variant="outline" size="sm" onClick={() => refresh()}>
                            Try again
                        </Button>
                    </div>
                )}
                {(isLoading || hasData) && (
                    <DataTable<RequestRow>
                        data={rows}
                        columns={columns}
                        loading={isLoading}
                        fixedHeader={false}
                        actions={null}
                        pagination={{
                            currentPage: page,
                            totalPages,
                            totalItems,
                            itemsPerPage: pageSize,
                            setPage,
                            setItemsPerPage: (size) => {
                                setPageSize(size);
                                setPage(1);
                            },
                        }}
                        emptyState={{
                            heading: 'No requests yet',
                            message: 'Requests you submit appear here.',
                            icon: ListChecks,
                            action: (
                                <Button variant="primary" size="sm" onClick={openModal}>
                                    Submit a request
                                </Button>
                            ),
                        }}
                    />
                )}
            </PageContent>

            <TroposNewRequestModal
                key={modalKey}
                isOpen={isModalOpen}
                onClose={closeModal}
                onSubmitted={handleSubmitted}
            />
        </>
    );
}
