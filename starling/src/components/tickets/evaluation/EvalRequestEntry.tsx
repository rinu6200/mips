"use client";

import React from "react";
import { Loader2 } from "lucide-react";
import { useFeatureFlag } from "@/hooks/useFeatureFlag";
import CreateEvalTicketClient from "../CreateEvalTicketClient";
import CreateEvaluationWizard from "./CreateEvaluationWizard";

export const EVAL_REQUEST_WIZARD_FLAG = "EVAL_REQUEST_WIZARD";

/**
 * APINTAKE-49 rollout switch: the multi-step intake replaces the legacy short questionnaire
 * once the EVAL_REQUEST_WIZARD feature flag is enabled. Amendments of intake-based requests
 * always use the wizard.
 */
export default function EvalRequestEntry({ amendTicketKey }: { amendTicketKey?: string }) {
    const { enabled, loading } = useFeatureFlag(EVAL_REQUEST_WIZARD_FLAG);

    if (amendTicketKey) return <CreateEvaluationWizard amendTicketKey={amendTicketKey} />;
    if (loading) {
        return (
            <div className="min-h-[100dvh] bg-neutral-10 flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-neutral-500" aria-label="Loading" />
            </div>
        );
    }
    return enabled ? <CreateEvaluationWizard /> : <CreateEvalTicketClient />;
}
