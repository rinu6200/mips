import type { QuestionnaireId } from "@/types/evaluation";

// Keep in sync with Starling-Backend/features/jira/services/evaluation/routing.py.

export const US_PERSON_TEMPLATE_ID: QuestionnaireId = "us_person_v0_0";
export const FULL_TEMPLATE_ID: QuestionnaireId = "full_epci_v4_0";

export const US_PERSON_QUESTION =
    "Is your organization a juridical person organized under the laws of the United States or any jurisdiction within the United States, including foreign branches?";

export type RoutingReason =
    | "organization_country_missing"
    | "geolocation_unavailable"
    | "us_person_answer_missing"
    | "us_person"
    | "not_us_person"
    | "outside_united_states";

export interface RoutingDecision {
    templateId: QuestionnaireId | null;
    requiresUsPersonAnswer: boolean;
    reason: RoutingReason;
}

/** A missing U.S.-person answer is never treated as "No". */
export function determineQuestionnaire(
    organizationCountry?: string | null,
    ipCountry?: string | null,
    usPersonAnswer?: string | null,
): RoutingDecision {
    const org = (organizationCountry || "").trim().toUpperCase();
    const ip = (ipCountry || "").trim().toUpperCase();
    if (!org) return { templateId: null, requiresUsPersonAnswer: false, reason: "organization_country_missing" };
    if (!ip) return { templateId: null, requiresUsPersonAnswer: false, reason: "geolocation_unavailable" };
    if (org === "US" && ip === "US") {
        if (usPersonAnswer === "yes") return { templateId: US_PERSON_TEMPLATE_ID, requiresUsPersonAnswer: true, reason: "us_person" };
        if (usPersonAnswer === "no") return { templateId: FULL_TEMPLATE_ID, requiresUsPersonAnswer: true, reason: "not_us_person" };
        return { templateId: null, requiresUsPersonAnswer: true, reason: "us_person_answer_missing" };
    }
    return { templateId: FULL_TEMPLATE_ID, requiresUsPersonAnswer: false, reason: "outside_united_states" };
}
