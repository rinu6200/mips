/**
 * Tropos code-translation request, in the shape Nova returns it through
 * Starling's `/api/tropos/requests` (see `useTropos`).
 */

export type TroposStatus = 'Pending' | 'In Progress' | 'Success' | 'Error' | 'Canceled';

export type TroposMode = 'Repo' | 'Kernel';

export interface TroposWorkflowDetails {
    current_workflow_stage: string;
    /** Empty at the last stage. */
    next_workflow_stage: string;
    /** 0–100 */
    percentage_complete: number;
}

export interface TroposRequest {
    session_id: string;
    created_at: string;
    updated_at: string;
    status: TroposStatus;
    /** Empty unless status is Error. */
    error_message: string;
    /** Empty until status is Success. */
    artifact_path: string;
    workflow_details: TroposWorkflowDetails;
    /** Not in Nova's response yet (open question 18); shown when present. */
    github_url?: string;
    mode?: TroposMode;
    prompt?: string;
}

export interface TroposSubmitInput {
    github_url: string;
    mode: TroposMode;
    prompt: string;
}
