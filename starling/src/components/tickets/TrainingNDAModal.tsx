"use client";

import React, { useState, useEffect, useRef } from "react";
import DOMPurify from "dompurify";
import { Modal, Button, Tooltip } from "../ui";
import { http } from "@/lib/http";

interface TrainingNDAModalProps {
    isOpen: boolean;
    onClose: () => void;
    onAccept?: (acceptedVersion?: string) => void;
    version?: string;
}

export function TrainingNDAModal({
    isOpen,
    onClose,
    onAccept,
    version,
}: TrainingNDAModalProps) {
    const [content, setContent] = useState<string>("");
    const [agreementVersion, setAgreementVersion] = useState<string>("");
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [retryCount, setRetryCount] = useState<number>(0);
    const [hasScrolledToBottom, setHasScrolledToBottom] = useState(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;

        setHasScrolledToBottom(false);
        setContent("");
        setAgreementVersion("");
        setLoadError(null);
        setIsLoading(true);

        const url = version
            ? `/api/jira/training-nda-agreement?version=${encodeURIComponent(version)}`
            : `/api/jira/training-nda-agreement`;

        http.get(url)
            .then(async (res) => {
                if (!res.ok) {
                    const errData = await res.json().catch(() => ({}));
                    throw new Error(errData.detail || errData.error || "Failed to load Non-Disclosure Agreement.");
                }
                return res.json();
            })
            .then((data) => {
                if (cancelled) return;
                const cleanHtml = DOMPurify.sanitize(data.content || "");
                const resolvedVersion = String(data.version || version || "").trim();
                if (!cleanHtml || !resolvedVersion) {
                    throw new Error("Non-Disclosure Agreement content is currently unavailable.");
                }
                setContent(cleanHtml);
                setAgreementVersion(resolvedVersion);
            })
            .catch((err) => {
                if (cancelled) return;
                console.error("Failed to load NDA agreement:", err);
                setLoadError(err?.message || "Failed to load Non-Disclosure Agreement. Please try again.");
            })
            .finally(() => {
                if (!cancelled) {
                    setIsLoading(false);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [isOpen, version, retryCount]);

    useEffect(() => {
        if (isOpen && !isLoading && !loadError && content) {
            const checkScroll = () => {
                if (scrollContainerRef.current) {
                    const target = scrollContainerRef.current;
                    const isBottom = target.scrollHeight - target.scrollTop <= target.clientHeight + 25;
                    if (isBottom) {
                        setHasScrolledToBottom(true);
                    }
                }
            };
            const timer = setTimeout(checkScroll, 100);
            return () => clearTimeout(timer);
        }
    }, [isOpen, isLoading, loadError, content]);

    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
        const target = e.currentTarget;
        const isBottom = target.scrollHeight - target.scrollTop <= target.clientHeight + 25;
        if (isBottom) {
            setHasScrolledToBottom(true);
        }
    };

    const canAccept = !isLoading && !loadError && Boolean(content) && Boolean(agreementVersion) && hasScrolledToBottom;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Non-Disclosure Agreement"
            maxWidth="max-w-3xl"
        >
            <div className="p-6 space-y-6">
                {/* ── Agreement Text Container with Scroll Detection ── */}
                <div
                    ref={scrollContainerRef}
                    onScroll={handleScroll}
                    className="max-h-[50vh] overflow-y-auto pr-2 space-y-4 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed"
                >
                    {isLoading ? (
                        <div className="flex items-center justify-center py-12">
                            <span className="text-neutral-500">Loading agreement content...</span>
                        </div>
                    ) : loadError ? (
                        <div role="alert" className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                            <p className="text-sm text-red-600 font-medium">{loadError}</p>
                            <Button
                                variant="default"
                                size="sm"
                                onClick={() => setRetryCount((c) => c + 1)}
                            >
                                Retry
                            </Button>
                        </div>
                    ) : (
                        <div
                            className="prose dark:prose-invert max-w-none text-neutral-800"
                            dangerouslySetInnerHTML={{ __html: content }}
                        />
                    )}
                </div>

                {/* ── Modal Footer ── */}
                <div className="flex justify-between items-center gap-3 pt-4 border-t border-border">
                    <div className="text-xs text-neutral-500 italic">
                        Agreement Version: {agreementVersion || (loadError ? "Unavailable" : version || "Loading...")}.
                    </div>
                    <div className="flex gap-2">
                        {onAccept ? (
                            !canAccept ? (
                                <Tooltip
                                    content={
                                        loadError
                                            ? "Agreement failed to load. Please retry before accepting."
                                            : "Please scroll down and read the agreement fully to enable."
                                    }
                                    position="left"
                                >
                                    <div className="inline-block">
                                        <Button
                                            variant="primary"
                                            disabled
                                            className="pointer-events-none"
                                        >
                                            Accept
                                        </Button>
                                    </div>
                                </Tooltip>
                            ) : (
                                <Button
                                    variant="primary"
                                    onClick={() => onAccept(agreementVersion)}
                                >
                                    Accept
                                </Button>
                            )
                        ) : (
                            <Button variant="primary" onClick={onClose}>
                                Close
                            </Button>
                        )}
                    </div>
                </div>
            </div>
        </Modal>
    );
}
