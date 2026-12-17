"""Jira feature service modules."""

from features.jira.helpers.helper import (
    _add_user_to_entra_group,
    _ensure_requester_account_id,
    _get_user_account_type_with_retry,
    _is_ticket_requestor,
    _normalize_workflow_status,
    _is_gtc_user,
    _provision_jsm_customer_on_service_desk,
    _resolve_account_info,
    _resolve_jira_account_id_with_retry,
)
from features.jira.services.approval_service import build_approval_links, process_approval_action
from features.jira.services.eval_service import (
    _check_eval_license_request_eligibility,
    _close_eval_license_ticket,
    _enrich_eval_status_duration,
    _finalize_eval_license_access_request,
    _find_transition_to_status,
    _provision_eval_license_access_request_user,
    assert_customer_eval_ticket_access,
    create_eval_license_request,
    fetch_eval_license_products,
    fetch_evaluation_agreement,
    get_eval_request_eligibility_result,
    run_trade_compliance_approved,
    set_eval_artifactory_permissions,
    trade_compliance_transition_block_reason,
    try_update_eval_duration_only,
)
from features.jira.services.gf_eval_service import (
    _update_gf_eval,
    create_gf_eval_ticket,
    fetch_gf_eval_product_options,
)
from features.jira.services.support_request_service import (
    create_support_request,
    fetch_support_request_type_options,
)
from features.jira.services.access_request_service import create_access_request

__all__ = [
    "_add_user_to_entra_group",
    "_check_eval_license_request_eligibility",
    "_close_eval_license_ticket",
    "_enrich_eval_status_duration",
    "_ensure_requester_account_id",
    "_finalize_eval_license_access_request",
    "_find_transition_to_status",
    "_get_user_account_type_with_retry",
    "_is_gtc_user",
    "_is_ticket_requestor",
    "_normalize_workflow_status",
    "_provision_eval_license_access_request_user",
    "_provision_jsm_customer_on_service_desk",
    "_resolve_account_info",
    "_resolve_jira_account_id_with_retry",
    "_update_gf_eval",
    "assert_customer_eval_ticket_access",
    "build_approval_links",
    "create_eval_license_request",
    "create_gf_eval_ticket",
    "fetch_eval_license_products",
    "fetch_evaluation_agreement",
    "fetch_gf_eval_product_options",
    "get_eval_request_eligibility_result",
    "process_approval_action",
    "run_trade_compliance_approved",
    "set_eval_artifactory_permissions",
    "trade_compliance_transition_block_reason",
    "try_update_eval_duration_only",
    "fetch_support_request_type_options",
    "create_support_request",
    "create_access_request",
]

from features.jira.services.training_service import (
    create_training_request,
    fetch_training_nda_agreement,
    fetch_training_request_products,
)
