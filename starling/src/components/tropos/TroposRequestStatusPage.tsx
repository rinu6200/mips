"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
    CalendarClock,
    Copy,
    Download,
    ExternalLink,
    FileArchive,
    FileQuestion,
    FolderGit2,
    Hash,
    History,
    Layers,
    LayoutList,
    MessageSquareText,
    XCircle,
} from 'lucide-react';
import { PageHeader, TitleMain, ActionRight } from '@/components/layout/PageHeader';
import { PageContent } from '@/components/layout/PageContent';
import {
    Alert,
    Badge,
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbSeparator,
    Button,
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    ConfirmModal,
    Empty,
    Grid,
    InfoRow,
    Skeleton,
    Text,
    Title,
    Tooltip,
    useToast,
} from '@/components/ui';
import { TroposStatusTracker } from './TroposStatusTracker';
import {
    TROPOS_NEW_REQUEST_PATH,
    TROPOS_REQUESTS_PATH,
    formatTroposDateTime,
    getRepoDisplayName,
    getTroposStatusVariant,
    isCancelableStatus,
    isFinalStatus,
} from './troposStatus';
import { useCancelTroposRequest, useDownloadTroposArtifact, useTroposRequest } from '@/hooks/useTropos';

interface TroposRequestStatusPageProps {
    sessionId: string;
}

/** Details column width matches the support request details page. */
const DETAILS_LAYOUT = { base: '1fr', lg: '320px minmax(0, 1fr)' };

function DetailsCardHeader() {
    return (
        <CardHeader withBorder>
            <CardTitle level={4} className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                    <LayoutList className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                Request details
            </CardTitle>
        </CardHeader>
    );
}

/** Placeholder for the title row while the request loads: repository name, status badge, mode and date. */
function HeaderSkeleton() {
    return (
        <div className="space-y-2 pt-1" aria-hidden="true">
            <div className="flex flex-wrap items-center gap-3">
                <Skeleton width={220} height={26} />
                <Skeleton width={84} height={22} className="rounded-full" />
            </div>
            <Skeleton width={200} height={12} />
        </div>
    );
}

/**
 * Mirrors the loaded layout: the same cards, headers and field labels, with
 * placeholders only where the request's own values go. The request ID is
 * already known from the URL, so it is shown as is.
 */
function StatusPageSkeleton({ sessionId }: { sessionId: string }) {
    const valueRows = [
        { label: 'Repository', icon: FolderGit2, width: '70%' },
        { label: 'Mode', icon: Layers, width: '35%' },
        { label: 'Submitted', icon: CalendarClock, width: '60%' },
        { label: 'Last updated', icon: History, width: '60%' },
    ];

    return (
        <Grid template={DETAILS_LAYOUT} gap="1.5rem" align="start" aria-busy="true" aria-label="Loading request">
            <Card className="order-2 lg:order-1">
                <DetailsCardHeader />
                <CardContent className="p-6 space-y-5">
                    <InfoRow label="Request ID" icon={Hash}>
                        <Text size="sm" className="font-mono text-foreground break-all">
                            {sessionId}
                        </Text>
                    </InfoRow>
                    {valueRows.map((row) => (
                        <InfoRow key={row.label} label={row.label} icon={row.icon}>
                            <Skeleton width={row.width} height={14} className="mt-0.5" />
                        </InfoRow>
                    ))}
                </CardContent>
            </Card>

            <div className="order-1 lg:order-2 min-w-0">
                <Card>
                    <CardHeader withBorder>
                        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                            <CardTitle level={4}>Progress</CardTitle>
                            <Skeleton width={120} height={12} />
                        </div>
                    </CardHeader>
                    <CardContent className="p-6">
                        {/* Pending → In Progress → Success, as TroposStatusTracker draws them */}
                        <ol className="flex flex-col" aria-hidden="true">
                            {[0, 1, 2].map((i) => {
                                const isLast = i === 2;
                                const withProgress = i === 1;
                                return (
                                    <li key={i} className="flex items-stretch gap-4">
                                        <div className="flex flex-col items-center">
                                            <Skeleton circle width={32} height={32} />
                                            {!isLast && (
                                                <span className="w-0.5 flex-1 my-1.5 min-h-[24px] rounded-full bg-border" />
                                            )}
                                        </div>
                                        <div className={isLast ? 'flex-1 min-w-0' : 'flex-1 min-w-0 pb-6'}>
                                            <div className="flex items-center gap-2 min-h-8">
                                                <Skeleton width={90} height={14} />
                                                <Skeleton width={64} height={18} className="rounded-full" />
                                            </div>
                                            <Skeleton width={withProgress ? '55%' : '40%'} height={12} className="mt-1" />
                                            {withProgress && (
                                                <div className="mt-3 space-y-2">
                                                    <Skeleton width="100%" height={8} className="rounded-full" />
                                                    <div className="flex items-center justify-between gap-4">
                                                        <Skeleton width={140} height={10} />
                                                        <Skeleton width={80} height={10} />
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </li>
                                );
                            })}
                        </ol>
                    </CardContent>
                </Card>
            </div>
        </Grid>
    );
}

export function TroposRequestStatusPage({ sessionId }: TroposRequestStatusPageProps) {
    const router = useRouter();
    const { showToast } = useToast();
    const { request, isLoading, notFound, hasError, lastCheckedAt, refresh } = useTroposRequest(sessionId);
    const { mutateAsync: cancelRequest, isPending: isCanceling } = useCancelTroposRequest(sessionId);
    const { mutateAsync: downloadArtifact, isPending: isDownloading } = useDownloadTroposArtifact(sessionId);
    const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

    const handleCancel = async () => {
        try {
            await cancelRequest();
            showToast('Request canceled.', 'success');
        } catch {
            showToast("We couldn't cancel the request. Please try again.", 'error');
        } finally {
            setConfirmCancelOpen(false);
        }
    };

    const handleDownload = async () => {
        try {
            await downloadArtifact();
            showToast('Download started.', 'success');
        } catch {
            showToast("We couldn't download the file. Please try again.", 'error');
        }
    };

    const handleCopyId = async () => {
        try {
            await navigator.clipboard.writeText(sessionId);
            showToast('Request ID copied.', 'success');
        } catch {
            showToast("We couldn't copy the request ID.", 'error');
        }
    };

    const isFinal = request ? isFinalStatus(request.status) : false;
    const canCancel = request ? isCancelableStatus(request.status) : false;

    return (
        <>
            <PageHeader>
                <TitleMain>
                    <Breadcrumb className="mb-1">
                        <BreadcrumbItem href={TROPOS_REQUESTS_PATH}>Tropos</BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem active>Request status</BreadcrumbItem>
                    </Breadcrumb>
                    {isLoading ? (
                        <HeaderSkeleton />
                    ) : (
                        <>
                            <div className="flex flex-wrap items-center gap-3">
                                <Title level={3} className="font-bold text-foreground break-all">
                                    {request?.github_url ? getRepoDisplayName(request.github_url) : 'Translation request'}
                                </Title>
                                {request && (
                                    <Badge variant={getTroposStatusVariant(request.status)} size="md">
                                        {request.status}
                                    </Badge>
                                )}
                            </div>
                            {request && (
                                <Text size="xs" className="text-muted-foreground">
                                    {request.mode ? `${request.mode} mode · ` : ''}Submitted{' '}
                                    {formatTroposDateTime(request.created_at)}
                                </Text>
                            )}
                        </>
                    )}
                    {/* Announce status changes to screen readers */}
                    <span className="sr-only" aria-live="polite">
                        {request ? `Status: ${request.status}` : ''}
                    </span>
                </TitleMain>
                {canCancel && (
                    <ActionRight>
                        <Button
                            variant="danger"
                            size="sm"
                            icon={XCircle}
                            onClick={() => setConfirmCancelOpen(true)}
                            disabled={isCanceling}
                        >
                            Cancel request
                        </Button>
                    </ActionRight>
                )}
            </PageHeader>

            <PageContent>
                {isLoading ? (
                    <StatusPageSkeleton sessionId={sessionId} />
                ) : !request && !notFound ? (
                    <div className="space-y-3">
                        <Alert variant="danger" description="We couldn't load this request." />
                        <Button variant="outline" size="sm" onClick={() => refresh()}>
                            Try again
                        </Button>
                    </div>
                ) : notFound || !request ? (
                    <Card>
                        <CardContent className="p-8">
                            <Empty
                                icon={FileQuestion}
                                heading="Request not found"
                                message="This request doesn't exist, or you don't have access to it."
                                action={
                                    <div className="flex flex-wrap justify-center gap-3">
                                        <Button variant="primary" onClick={() => router.push(TROPOS_REQUESTS_PATH)}>
                                            View all requests
                                        </Button>
                                        <Button variant="ghost" onClick={() => router.push(TROPOS_NEW_REQUEST_PATH)}>
                                            Submit a request
                                        </Button>
                                    </div>
                                }
                            />
                        </CardContent>
                    </Card>
                ) : (
                    <Grid template={DETAILS_LAYOUT} gap="1.5rem" align="start">
                        {/* Details: left on desktop, below the progress on small screens */}
                        <Card className="order-2 lg:order-1">
                            <DetailsCardHeader />
                            <CardContent className="p-6 space-y-5">
                                <InfoRow label="Request ID" icon={Hash}>
                                    <div className="flex items-start gap-1">
                                        <Text size="sm" className="font-mono text-foreground break-all min-w-0">
                                            {request.session_id}
                                        </Text>
                                        <Tooltip content="Copy request ID">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                icon={Copy}
                                                onClick={handleCopyId}
                                                aria-label="Copy request ID"
                                                className="shrink-0 -mt-1"
                                            />
                                        </Tooltip>
                                    </div>
                                </InfoRow>
                                {request.github_url && (
                                    <InfoRow label="Repository" icon={FolderGit2}>
                                        <a
                                            href={request.github_url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            title={request.github_url}
                                            className="hyperlink inline-flex items-center gap-1 text-sm break-all"
                                        >
                                            {getRepoDisplayName(request.github_url)}
                                            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                            <span className="sr-only">(opens in a new tab)</span>
                                        </a>
                                    </InfoRow>
                                )}
                                {request.mode && (
                                    <InfoRow label="Mode" icon={Layers}>
                                        <Text size="sm" className="text-foreground">
                                            {request.mode}
                                        </Text>
                                    </InfoRow>
                                )}
                                {request.prompt && (
                                    <InfoRow label="Prompt" icon={MessageSquareText}>
                                        <Text
                                            size="sm"
                                            className="text-foreground whitespace-pre-wrap break-words block rounded-lg border border-border bg-neutral-10 px-3 py-2"
                                        >
                                            {request.prompt}
                                        </Text>
                                    </InfoRow>
                                )}
                                <InfoRow label="Submitted" icon={CalendarClock}>
                                    <Text size="sm" className="text-foreground">
                                        {formatTroposDateTime(request.created_at)}
                                    </Text>
                                </InfoRow>
                                <InfoRow label="Last updated" icon={History}>
                                    <Text size="sm" className="text-foreground">
                                        {formatTroposDateTime(request.updated_at)}
                                    </Text>
                                </InfoRow>
                            </CardContent>
                        </Card>

                        {/* Main column: the outcome first, then how it got there */}
                        <div className="order-1 lg:order-2 min-w-0 space-y-6">
                            {request.status === 'Success' && (
                                <Card>
                                    <CardContent className="p-5 sm:p-6">
                                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
                                            <div className="flex items-center gap-4 min-w-0">
                                                <span className="w-12 h-12 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                                                    <FileArchive className="w-6 h-6" aria-hidden="true" />
                                                </span>
                                                <div className="min-w-0 space-y-0.5">
                                                    <Text size="base" weight="semibold" className="text-foreground block">
                                                        Translation complete
                                                    </Text>
                                                    <Text size="xs" className="text-muted-foreground block break-all">
                                                        translation-{request.session_id}.zip
                                                    </Text>
                                                </div>
                                            </div>
                                            <Button
                                                variant="primary"
                                                icon={Download}
                                                onClick={handleDownload}
                                                isLoading={isDownloading}
                                                className="shrink-0"
                                            >
                                                Download artifact
                                            </Button>
                                        </div>
                                    </CardContent>
                                </Card>
                            )}

                            {request.status === 'Error' && request.error_message && (
                                <Alert variant="danger" title="Translation failed" description={request.error_message} />
                            )}

                            {hasError && (
                                <Alert
                                    variant="warning"
                                    description="We couldn't get the latest status. The details below may be out of date."
                                />
                            )}

                            <Card>
                                <CardHeader withBorder>
                                    <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                                        <CardTitle level={4}>Progress</CardTitle>
                                        {/* Live indicator: only while the page is still checking for updates */}
                                        {!isFinal && (
                                            <div className="flex items-center gap-2">
                                                <span
                                                    className="w-2 h-2 rounded-full bg-brand-primary animate-pulse motion-reduce:animate-none"
                                                    aria-hidden="true"
                                                />
                                                <Text size="xs" className="text-muted-foreground">
                                                    <span className="sr-only">Updating automatically. </span>
                                                    {lastCheckedAt
                                                        ? `Last checked ${lastCheckedAt.toLocaleTimeString()}`
                                                        : 'Checking…'}
                                                </Text>
                                            </div>
                                        )}
                                    </div>
                                </CardHeader>
                                <CardContent className="p-6">
                                    <TroposStatusTracker request={request} />
                                </CardContent>
                            </Card>
                        </div>
                    </Grid>
                )}
            </PageContent>

            <ConfirmModal
                isOpen={confirmCancelOpen}
                onClose={() => !isCanceling && setConfirmCancelOpen(false)}
                onConfirm={handleCancel}
                type="danger"
                title="Cancel this request?"
                message="Tropos will stop working on this request. You can't undo this."
                confirmText="Cancel request"
                cancelText="Keep request"
                isLoading={isCanceling}
            />
        </>
    );
}
