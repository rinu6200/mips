import type { TroposMode, TroposRequest, TroposStatus, TroposSubmitInput } from './types';

type BadgeVariant = 'warning-light' | 'info-light' | 'success-light' | 'danger-light' | 'neutral';

/** Statuses after which the request never changes again; status checks stop here. */
export const TROPOS_FINAL_STATUSES: readonly TroposStatus[] = ['Success', 'Error', 'Canceled'];

/** Statuses in which the request can still be canceled. */
export const TROPOS_CANCELABLE_STATUSES: readonly TroposStatus[] = ['Pending', 'In Progress'];

export const TROPOS_MODE_OPTIONS: { value: TroposMode; label: string }[] = [
    { value: 'Repo', label: 'Repo' },
    { value: 'Kernel', label: 'Kernel' },
];

const STATUS_BADGE_VARIANT: Record<TroposStatus, BadgeVariant> = {
    Pending: 'warning-light',
    'In Progress': 'info-light',
    Success: 'success-light',
    Error: 'danger-light',
    Canceled: 'neutral',
};

/** All Requests list: requests per page (requirements: 20). */
export const TROPOS_PAGE_SIZE = 20;

/** Tropos home: the requests list with the New request modal open. */
export const TROPOS_NEW_REQUEST_PATH = '/tropos';

/** The same requests list, modal closed. */
export const TROPOS_REQUESTS_PATH = '/tropos/requests';

export function getTroposRequestPath(sessionId: string): string {
    return `/tropos/requests/${encodeURIComponent(sessionId)}`;
}

export function isFinalStatus(status: TroposStatus): boolean {
    return TROPOS_FINAL_STATUSES.includes(status);
}

export function isCancelableStatus(status: TroposStatus): boolean {
    return TROPOS_CANCELABLE_STATUSES.includes(status);
}

export function getTroposStatusVariant(status: TroposStatus): BadgeVariant {
    return STATUS_BADGE_VARIANT[status] ?? 'neutral';
}

/**
 * Same rule Nova applies (`invalid_github_url`): https://github.com/<owner>/<repo>,
 * with an optional trailing `.git` or `/`.
 */
const GITHUB_REPO_URL = /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/;

export function isValidGithubRepoUrl(value: string): boolean {
    const match = GITHUB_REPO_URL.exec(value.trim());
    if (!match) return false;
    const repo = match[2];
    return repo !== '.' && repo !== '..';
}

/** `owner/repo` for display, or the input unchanged if it isn't a GitHub repo URL. */
export function getRepoDisplayName(url: string): string {
    const match = GITHUB_REPO_URL.exec(url.trim());
    return match ? `${match[1]}/${match[2]}` : url;
}

export type TroposFormField = 'github_url' | 'mode' | 'prompt';
export type TroposFormErrors = Partial<Record<TroposFormField, string>>;

export interface TroposFormValues {
    github_url: string;
    mode: TroposMode | '';
    prompt: string;
}

export function validateTroposForm(values: TroposFormValues): TroposFormErrors {
    const errors: TroposFormErrors = {};
    const url = values.github_url.trim();

    if (!url) {
        errors.github_url = 'Enter the GitHub repository URL.';
    } else if (!isValidGithubRepoUrl(url)) {
        errors.github_url = 'Enter a URL in the form https://github.com/owner/repository.';
    }

    if (!values.mode) {
        errors.mode = 'Select a mode.';
    }

    if (values.mode === 'Kernel' && !values.prompt.trim()) {
        errors.prompt = 'Enter a prompt. It is required for Kernel mode.';
    }

    return errors;
}

/** Nova validation errors that belong next to a field, by lowercase `error_id`. */
const FIELD_BY_ERROR_ID: Record<string, { field: TroposFormField; message: string }> = {
    invalid_github_url: {
        field: 'github_url',
        message: 'Enter a URL in the form https://github.com/owner/repository.',
    },
    repo_not_accessible: {
        field: 'github_url',
        message: "We can't access this repository. Check that it exists and is public.",
    },
    invalid_mode: { field: 'mode', message: 'Select a mode.' },
    prompt_required: { field: 'prompt', message: 'Enter a prompt. It is required for Kernel mode.' },
};

const BANNER_BY_ERROR_ID: Record<string, string> = {
    repo_check_failed: "We couldn't check the repository with GitHub. Please try again.",
    forbidden: "You don't have access to the translation service.",
};

export const TROPOS_SUBMIT_FAILED = "We couldn't submit your request. Please try again.";

/** Where to show a failed submit: next to a field, or as a banner above the form. */
export function getSubmitErrors(errorId: string): { fields: TroposFormErrors; banner: string | null } {
    const match = FIELD_BY_ERROR_ID[errorId];
    if (match) return { fields: { [match.field]: match.message }, banner: null };
    return { fields: {}, banner: BANNER_BY_ERROR_ID[errorId] ?? TROPOS_SUBMIT_FAILED };
}

export function toSubmitInput(values: TroposFormValues): TroposSubmitInput {
    return {
        github_url: values.github_url.trim(),
        mode: values.mode as TroposMode,
        prompt: values.prompt.trim(),
    };
}

export function formatTroposDateTime(iso: string | undefined): string {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
}

// ---------------------------------------------------------------------------
// Tracker steps: Pending → In Progress → Success, with Error or Canceled
// replacing Success as the end step (status values, question 19).
// ---------------------------------------------------------------------------

export type TrackerStepState =
    | 'completed'
    | 'current'
    | 'upcoming'
    /** In Progress step that ended because of an Error or a cancel. */
    | 'stopped'
    | 'failed'
    | 'canceled';

export interface TrackerStep {
    id: 'pending' | 'in-progress' | 'end';
    label: string;
    state: TrackerStepState;
    description: string;
}

export function buildTrackerSteps(request: TroposRequest): TrackerStep[] {
    const { status, workflow_details: wf } = request;
    const stage = wf.current_workflow_stage;

    const pending: TrackerStep = {
        id: 'pending',
        label: 'Pending',
        state: status === 'Pending' ? 'current' : 'completed',
        description:
            status === 'Pending'
                ? 'Request received. Waiting to be processed.'
                : 'Request received.',
    };

    const inProgress: TrackerStep = {
        id: 'in-progress',
        label: 'In Progress',
        state: 'upcoming',
        description: 'The translation runs through its workflow stages.',
    };

    const end: TrackerStep = {
        id: 'end',
        label: 'Success',
        state: 'upcoming',
        description: 'The translated code will be ready to download.',
    };

    switch (status) {
        case 'Pending':
            break;
        case 'In Progress':
            inProgress.state = 'current';
            inProgress.description = stage ? `Current stage: ${stage}` : 'The translation is running.';
            break;
        case 'Success':
            inProgress.state = 'completed';
            inProgress.description = 'All workflow stages finished.';
            end.state = 'completed';
            end.description = 'The translated code is ready to download.';
            break;
        case 'Error':
            inProgress.state = 'stopped';
            inProgress.description = stage ? `Stopped during: ${stage}` : 'Stopped.';
            end.label = 'Error';
            end.state = 'failed';
            end.description = 'Processing failed.';
            break;
        case 'Canceled':
            // Canceled before any progress: the In Progress step never started.
            if (wf.percentage_complete > 0) {
                inProgress.state = 'stopped';
                inProgress.description = stage ? `Stopped during: ${stage}` : 'Stopped.';
            } else {
                inProgress.description = 'Not started.';
            }
            end.label = 'Canceled';
            end.state = 'canceled';
            end.description = 'The request was canceled.';
            break;
    }

    return [pending, inProgress, end];
}
