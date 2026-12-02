"""EAR questionnaire routing for evaluation requests (APINTAKE-49).

When both the requesting organization's country and the IP-geolocation country are
the United States, the requestor must state whether the organization is a U.S.
juridical person. "Yes" selects the U.S.-person attestation; "No", or either location
outside the United States, selects the full questionnaire. A missing answer is never
treated as "No".
"""

from typing import Any, Dict, Optional

US_PERSON_TEMPLATE_ID = "us_person_v0_0"
FULL_TEMPLATE_ID = "full_epci_v4_0"
UNITED_STATES = "US"

US_PERSON_QUESTION = (
    "Is your organization a juridical person organized under the laws of the United States "
    "or any jurisdiction within the United States, including foreign branches?"
)


def _country(value: Optional[str]) -> str:
    return (value or "").strip().upper()


def determine_questionnaire(
    organization_country: Optional[str],
    ip_country: Optional[str],
    us_person_answer: Optional[str],
) -> Dict[str, Any]:
    """Return the routing decision.

    templateId is None while the decision cannot be made yet (missing organization
    country, failed geolocation, or unanswered U.S.-person question).
    """
    org = _country(organization_country)
    ip = _country(ip_country)
    answer = (us_person_answer or "").strip().lower()

    if not org:
        return {"templateId": None, "requiresUsPersonAnswer": False, "reason": "organization_country_missing"}
    if not ip:
        return {"templateId": None, "requiresUsPersonAnswer": False, "reason": "geolocation_unavailable"}

    if org == UNITED_STATES and ip == UNITED_STATES:
        if answer == "yes":
            return {"templateId": US_PERSON_TEMPLATE_ID, "requiresUsPersonAnswer": True, "reason": "us_person"}
        if answer == "no":
            return {"templateId": FULL_TEMPLATE_ID, "requiresUsPersonAnswer": True, "reason": "not_us_person"}
        return {"templateId": None, "requiresUsPersonAnswer": True, "reason": "us_person_answer_missing"}

    return {"templateId": FULL_TEMPLATE_ID, "requiresUsPersonAnswer": False, "reason": "outside_united_states"}
