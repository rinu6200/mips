"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, CheckCircle2, Send } from 'lucide-react';
import { Alert, Button, Input, Modal, Select, Text, Textarea, Title } from '@/components/ui';
import {
    TROPOS_MODE_OPTIONS,
    getSubmitErrors,
    getTroposRequestPath,
    toSubmitInput,
    validateTroposForm,
    type TroposFormErrors,
    type TroposFormField,
    type TroposFormValues,
} from './troposStatus';
import { TroposApiError, useSubmitTroposRequest } from '@/hooks/useTropos';
import type { TroposMode } from './types';

const EMPTY_FORM: TroposFormValues = { github_url: '', mode: '', prompt: '' };

/** Give it a new `key` on each opening so it starts from an empty form. */
interface TroposNewRequestModalProps {
    isOpen: boolean;
    onClose: () => void;
    /** Called with the new request ID once the request is accepted. */
    onSubmitted: (requestId: string) => void;
}

export function TroposNewRequestModal({ isOpen, onClose, onSubmitted }: TroposNewRequestModalProps) {
    const router = useRouter();
    const [values, setValues] = useState<TroposFormValues>(EMPTY_FORM);
    const [touched, setTouched] = useState<Partial<Record<TroposFormField, boolean>>>({});
    const [submitAttempted, setSubmitAttempted] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    /** Errors Nova reported for a field; cleared when that field changes. */
    const [serverErrors, setServerErrors] = useState<TroposFormErrors>({});
    const { mutateAsync: submitRequest, isPending: isSubmitting } = useSubmitTroposRequest();
    const [submittedId, setSubmittedId] = useState<string | null>(null);

    const errors: TroposFormErrors = validateTroposForm(values);
    const visibleError = (field: TroposFormField) =>
        serverErrors[field] ?? (submitAttempted || touched[field] ? errors[field] : undefined);

    const setField = <K extends TroposFormField>(field: K, value: TroposFormValues[K]) => {
        setValues((prev) => ({ ...prev, [field]: value }));
        setServerErrors((prev) => ({ ...prev, [field]: undefined }));
        setSubmitError(null);
    };

    const markTouched = (field: TroposFormField) => setTouched((prev) => ({ ...prev, [field]: true }));

    // Closing mid-submit would hide the result of a request that is still being sent.
    const handleClose = () => {
        if (!isSubmitting) onClose();
    };

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setSubmitAttempted(true);
        if (Object.keys(errors).length > 0 || isSubmitting) return;

        setSubmitError(null);
        setServerErrors({});
        try {
            const requestId = await submitRequest(toSubmitInput(values));
            setSubmittedId(requestId);
            onSubmitted(requestId);
        } catch (err) {
            const { fields, banner } = getSubmitErrors(err instanceof TroposApiError ? err.errorId : '');
            setServerErrors(fields);
            setSubmitError(banner);
        }
    };

    const isKernel = values.mode === 'Kernel';

    return (
        <Modal
            isOpen={isOpen}
            onClose={handleClose}
            title={submittedId ? 'Request submitted' : 'New translation request'}
            maxWidth="max-w-xl"
        >
            {submittedId ? (
                <>
                    <div className="p-6 space-y-5">
                        <div className="flex items-start gap-4">
                            <span className="w-11 h-11 shrink-0 rounded-full bg-status-success/10 text-status-success flex items-center justify-center">
                                <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
                            </span>
                            <div className="space-y-1">
                                <Title level={4} className="font-bold text-foreground">
                                    Your request is in the queue
                                </Title>
                                <Text size="sm" className="text-muted-foreground block">
                                    It now appears in your requests list. Open the status page to follow its
                                    progress.
                                </Text>
                            </div>
                        </div>

                        <div className="rounded-xl border border-border bg-neutral-10 px-4 py-3">
                            <Text size="xs" className="text-muted-foreground block">
                                Request ID
                            </Text>
                            <Link
                                href={getTroposRequestPath(submittedId)}
                                className="hyperlink font-mono text-sm break-all"
                            >
                                {submittedId}
                            </Link>
                        </div>
                    </div>

                    <div className="px-6 py-4 border-t border-border flex justify-end bg-muted/50">
                        <Button
                            variant="primary"
                            icon={ArrowRight}
                            iconPosition="right"
                            onClick={() => router.push(getTroposRequestPath(submittedId))}
                        >
                            View status
                        </Button>
                    </div>
                </>
            ) : (
                <form noValidate onSubmit={handleSubmit}>
                    <div className="p-6 space-y-5">
                        <Text size="sm" className="text-muted-foreground block">
                            Create a RISC-V compatible version of a GitHub repository.
                        </Text>

                        {submitError && <Alert variant="danger" description={submitError} />}

                        <div className="space-y-1.5">
                            <Input
                                id="tropos-github-url"
                                name="github_url"
                                type="url"
                                inputMode="url"
                                autoComplete="off"
                                spellCheck={false}
                                autoFocus
                                label="GitHub repository URL"
                                required
                                placeholder="https://github.com/owner/repository"
                                value={values.github_url}
                                onChange={(e) => setField('github_url', e.target.value)}
                                onBlur={() => markTouched('github_url')}
                                error={visibleError('github_url')}
                                aria-invalid={Boolean(visibleError('github_url'))}
                                disabled={isSubmitting}
                            />
                            {!visibleError('github_url') && (
                                <Text size="xs" className="text-muted-foreground ml-1 block">
                                    The repository must be public.
                                </Text>
                            )}
                        </div>

                        <Select
                            name="mode"
                            label="Mode"
                            required
                            placeholder="Select mode"
                            options={TROPOS_MODE_OPTIONS}
                            value={values.mode}
                            onValueChange={(value) => {
                                setField('mode', value as TroposMode | '');
                                markTouched('mode');
                            }}
                            searchable={false}
                            clearable={false}
                            error={visibleError('mode')}
                            disabled={isSubmitting}
                        />

                        <div className="space-y-1.5">
                            <Textarea
                                id="tropos-prompt"
                                name="prompt"
                                label="Prompt"
                                required={isKernel}
                                rows={4}
                                placeholder="Describe what Tropos should translate."
                                value={values.prompt}
                                onChange={(e) => setField('prompt', e.target.value)}
                                onBlur={() => markTouched('prompt')}
                                error={visibleError('prompt')}
                                aria-invalid={Boolean(visibleError('prompt'))}
                                disabled={isSubmitting}
                            />
                            {!visibleError('prompt') && (
                                <Text size="xs" className="text-muted-foreground ml-1 block">
                                    {isKernel ? 'Required for Kernel mode.' : 'Optional for Repo mode.'}
                                </Text>
                            )}
                        </div>
                    </div>

                    <div className="px-6 py-4 border-t border-border flex justify-end gap-3 bg-muted/50">
                        <Button type="button" variant="ghost" onClick={handleClose} disabled={isSubmitting}>
                            Cancel
                        </Button>
                        <Button type="submit" variant="primary" icon={Send} isLoading={isSubmitting}>
                            Submit
                        </Button>
                    </div>
                </form>
            )}
        </Modal>
    );
}
