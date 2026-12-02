"use client";

import React, { useState, useEffect, useRef } from "react";
import DOMPurify from "dompurify";
import { Modal, Button, Tooltip } from "../ui";
import { http } from "@/lib/http";

interface EvaluationAgreementModalProps {
    isOpen: boolean;
    onClose: () => void;
    onAccept?: () => void; // If provided, shows Accept button. If not, only Close button.
    version?: string; // Optional version to load
}

export function EvaluationAgreementModal({
    isOpen,
    onClose,
    onAccept,
    version,
}: EvaluationAgreementModalProps) {
    const [content, setContent] = useState<string>("");
    const [agreementVersion, setAgreementVersion] = useState<string>("");
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [hasScrolledToBottom, setHasScrolledToBottom] = useState(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (isOpen) {
            setHasScrolledToBottom(false);
            setContent(""); // Clear previous content

            // Fetch agreement content
            setIsLoading(true);
            const url = version
                ? `/api/jira/evaluation-agreement?version=${encodeURIComponent(version)}`
                : `/api/jira/evaluation-agreement`;

            http.get(url)
                .then((res) => {
                    if (!res.ok) throw new Error("Failed to fetch agreement");
                    return res.json();
                })
                .then((data) => {
                    const cleanHtml = DOMPurify.sanitize(data.content || "");
                    setContent(cleanHtml);
                    setAgreementVersion(data.version || "");
                })
                .catch((err) => {
                    console.error("Failed to load evaluation agreement:", err);
                })
                .finally(() => {
                    setIsLoading(false);
                });
        }
    }, [isOpen, version]);

    useEffect(() => {
        if (isOpen && !isLoading && content) {
            const checkScroll = () => {
                if (scrollContainerRef.current) {
                    const target = scrollContainerRef.current;
                    const isBottom = target.scrollHeight - target.scrollTop <= target.clientHeight + 10;
                    if (isBottom) {
                        setHasScrolledToBottom(true);
                    }
                }
            };
            const timer = setTimeout(checkScroll, 100);
            return () => clearTimeout(timer);
        }
    }, [isOpen, isLoading, content]);

    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
        const target = e.currentTarget;
        const isBottom = target.scrollHeight - target.scrollTop <= target.clientHeight + 10;
        if (isBottom) {
            setHasScrolledToBottom(true);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Software Evaluation Agreement"
            maxWidth="max-w-3xl"
        >
            <div className="p-6 space-y-6">
                <div
                    ref={scrollContainerRef}
                    onScroll={handleScroll}
                    className="max-h-[50vh] overflow-y-auto pr-2 space-y-4 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed"
                >
                    {isLoading ? (
                        <div className="flex items-center justify-center py-12">
                            <span className="text-neutral-500">Loading agreement content...</span>
                        </div>
                    ) : (
                        <div
                            className="prose dark:prose-invert max-w-none text-neutral-800"
                            dangerouslySetInnerHTML={{ __html: content }}
                        />
                    )}
                </div>

                <div className="flex justify-between items-center gap-3 pt-4 border-t border-border">
                    <div className="text-xs text-neutral-500 italic">
                        Agreement Version: {agreementVersion || "Loading..."}.
                    </div>
                    <div className="flex gap-2">
                        {onAccept ? (
                            !hasScrolledToBottom ? (
                                <Tooltip content="Please scroll down and read the agreement fully to enable." position="left">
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
                                    onClick={onAccept}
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
