import pytest

from services.access_permissions import (
    PERMISSIONS,
    STAGE_LABELS,
    STATUS_APPROVED,
    STATUS_DECLINED,
    STATUS_PENDING,
    DecisionError,
    apply_decision,
    batch_is_decided,
    build_permission_item,
    configured_approver_group_ids,
    group_for_stage,
    has_active_request,
    is_requester_eligible,
    requestable_permission_keys,
    stage_label_for_group,
)

# Approver groups come from the environment; tests use fixed fake IDs.
GROUP_A_ID = "test-tickets-approval-group"
GROUP_B_ID = "test-download-approval-group"
GROUP_C_ID = "test-jsm-agent-approval-group"


@pytest.fixture(autouse=True)
def approver_group_env(monkeypatch):
    monkeypatch.setenv("ACCESS_APPROVER_TICKETS_GROUP_ID", GROUP_A_ID)
    monkeypatch.setenv("ACCESS_APPROVER_DOWNLOAD_GROUP_ID", GROUP_B_ID)
    monkeypatch.setenv("ACCESS_APPROVER_JSM_AGENT_GROUP_ID", GROUP_C_ID)


REQUESTER = "alice@mips.com"


def _item(key):
    return build_permission_item(
        request_id="r1",
        permission_key=key,
        requester_email=REQUESTER,
        requester_name="Alice",
        created_at="2026-01-01T00:00:00Z",
    )


def test_requester_eligibility():
    assert is_requester_eligible("Bob@MIPS.com")
    assert is_requester_eligible("sam@GlobalFoundries.com")
    assert not is_requester_eligible("bob@example.com")
    assert not is_requester_eligible("")


def test_stage_routing_matches_requirements():
    assert PERMISSIONS["view_entitlements"]["stages"] == ["A"]
    assert PERMISSIONS["view_product_downloads"]["stages"] == ["B"]
    assert PERMISSIONS["download_products"]["stages"] == ["B"]
    assert PERMISSIONS["view_support_cases"]["stages"] == ["A"]
    assert PERMISSIONS["write_support_cases"]["stages"] == ["A", "C"]
    assert PERMISSIONS["view_all_customer_groups"]["stages"] == ["A"]
    assert PERMISSIONS["access_atlas_explorer"]["stages"] == []


def test_atlas_explorer_is_auto_approved():
    item = _item("access_atlas_explorer")
    assert item["status"] == STATUS_APPROVED
    assert item["currentApproverGroupId"] is None
    assert item["approvals"][0]["decision"] == "auto_approved"


def test_activity_analytics_is_auto_approved_and_environment_backed():
    config = PERMISSIONS["view_activity_download_analytics"]
    assert config["label"] == "Developer Activity & Download Analytics"
    assert config["stages"] == []
    assert config["actions"] == [
        {"type": "add_group_id", "value_env": "ACCESS_OBSERVX_VIEWERS_GROUP_ID"}
    ]
    item = _item("view_activity_download_analytics")
    assert item["status"] == STATUS_APPROVED
    assert item["currentApproverGroupId"] is None
    assert item["approvals"][0]["decision"] == "auto_approved"
    assert "view_activity_download_analytics" in requestable_permission_keys([])
    item["sk"] = "PERMISSION#view_activity_download_analytics"
    assert "view_activity_download_analytics" not in requestable_permission_keys([item])


def test_single_stage_approval():
    item = _item("download_products")
    assert item["currentApproverGroupId"] == GROUP_B_ID
    apply_decision(item, approver_email="b@mips.com", approver_group_ids=[GROUP_B_ID], decision="approve")
    assert item["status"] == STATUS_APPROVED
    assert item["currentApproverGroupId"] is None


def test_two_stage_requires_a_then_c():
    item = _item("write_support_cases")
    assert item["currentApproverGroupId"] == GROUP_A_ID

    # Group C cannot decide before A
    with pytest.raises(DecisionError) as exc:
        apply_decision(item, approver_email="c@mips.com", approver_group_ids=[GROUP_C_ID], decision="approve")
    assert exc.value.status_code == 403

    apply_decision(item, approver_email="a@mips.com", approver_group_ids=[GROUP_A_ID], decision="approve")
    assert item["status"] == STATUS_PENDING
    assert item["currentApproverGroupId"] == GROUP_C_ID

    apply_decision(item, approver_email="c@mips.com", approver_group_ids=[GROUP_C_ID], decision="approve")
    assert item["status"] == STATUS_APPROVED
    assert [a["stage"] for a in item["approvals"]] == ["A", "C"]


def test_decline_stops_workflow():
    item = _item("write_support_cases")
    apply_decision(
        item, approver_email="a@mips.com", approver_group_ids=[GROUP_A_ID], decision="decline", reason="no"
    )
    assert item["status"] == STATUS_DECLINED
    assert item["currentApproverGroupId"] is None
    with pytest.raises(DecisionError) as exc:
        apply_decision(item, approver_email="a@mips.com", approver_group_ids=[GROUP_A_ID], decision="approve")
    assert exc.value.status_code == 409


def test_cannot_approve_own_request():
    item = _item("view_entitlements")
    with pytest.raises(DecisionError) as exc:
        apply_decision(item, approver_email=REQUESTER, approver_group_ids=[GROUP_A_ID], decision="approve")
    assert exc.value.status_code == 403


def test_wrong_group_cannot_decide():
    item = _item("view_entitlements")
    with pytest.raises(DecisionError) as exc:
        apply_decision(item, approver_email="b@mips.com", approver_group_ids=[GROUP_B_ID], decision="approve")
    assert exc.value.status_code == 403


def test_batch_decided_only_when_nothing_pending():
    a = _item("view_entitlements")
    b = _item("access_atlas_explorer")
    assert not batch_is_decided([a, b])
    apply_decision(a, approver_email="a@mips.com", approver_group_ids=[GROUP_A_ID], decision="decline")
    assert batch_is_decided([a, b])
    assert not batch_is_decided([])


def test_user_can_rerequest_only_when_everything_declined():
    a = _item("view_entitlements")
    a["sk"] = "PERMISSION#view_entitlements"
    assert has_active_request([{"sk": "META", "status": "pending"}, a])
    apply_decision(a, approver_email="a@mips.com", approver_group_ids=[GROUP_A_ID], decision="decline")
    assert not has_active_request([{"sk": "META", "status": "completed"}, a])
    assert not has_active_request([])


def test_support_read_access_uses_ticket_group_not_product_group():
    assert PERMISSIONS["view_support_cases"]["actions"] == [
        {"type": "add_group_name", "value": "AtlasPortalTicketsReadOnly"}
    ]
    assert PERMISSIONS["view_product_downloads"]["actions"] == [
        {"type": "add_group_name", "value": "partner-ReadOnly-pyrenees-GFTEST100001"},
        {"type": "add_group_id", "value_env": "ACCESS_MIPS_VIEW_PRODUCTS_GROUP_ID"},
    ]


def test_download_access_keeps_pyrenees_and_adds_mips():
    assert PERMISSIONS["download_products"]["actions"] == [
        {"type": "add_group_name", "value": "partner-logoA-pyrenees-GFTEST100001"},
        {"type": "add_group_id", "value_env": "ACCESS_MIPS_DOWNLOAD_PRODUCTS_GROUP_ID"},
    ]


def test_group_id_actions_are_environment_only():
    for config in PERMISSIONS.values():
        for action in config["actions"]:
            if action["type"] == "add_group_id":
                assert action["value_env"]
                assert "value" not in action


def test_atlas_explorer_uses_group_id():
    assert PERMISSIONS["access_atlas_explorer"]["actions"] == [
        {"type": "add_group_id", "value_env": "ACCESS_ATLAS_EXPLORER_GROUP_ID"}
    ]
    assert PERMISSIONS["write_support_cases"]["actions"] == []


def test_mixed_request_can_resubmit_only_declined_or_unrequested_permissions():
    granted = _item("view_entitlements")
    granted.update(sk="PERMISSION#view_entitlements", status="executed")
    rejected = _item("download_products")
    rejected.update(sk="PERMISSION#download_products", status="declined")
    pending = _item("write_support_cases")
    pending["sk"] = "PERMISSION#write_support_cases"
    available = requestable_permission_keys([granted, rejected, pending])
    assert "download_products" in available
    assert "access_atlas_explorer" in available
    assert "view_entitlements" not in available
    assert "write_support_cases" not in available
    assert "view_support_cases" not in available  # Conflicts with a pending write request.


@pytest.mark.parametrize("status", ["pending", "approved", "executed", "execution_failed"])
def test_any_active_resubmission_blocks_older_decline(status):
    old = _item("download_products")
    old.update(sk="PERMISSION#download_products", status="declined")
    new = {**old, "requestId": "r2", "status": status}
    available = requestable_permission_keys([old, new])
    assert "download_products" not in available
    assert "view_product_downloads" not in available


def test_one_email_per_approver_listing_all_their_permissions():
    from services.access_permission_notifications import group_recipients

    items = [
        {"permissionKey": "view_entitlements", "currentApproverGroupId": GROUP_A_ID},
        {"permissionKey": "view_support_cases", "currentApproverGroupId": GROUP_A_ID},
        {"permissionKey": "download_products", "currentApproverGroupId": GROUP_B_ID},
    ]
    members = {
        GROUP_A_ID: ["a1@mips.com", "both@mips.com", "Alice@mips.com"],
        GROUP_B_ID: ["b1@mips.com", "both@mips.com"],
    }
    result = group_recipients(items, members, "alice@mips.com")

    # requester never receives an approver email; each approver appears once
    assert "alice@mips.com" not in result
    assert set(result) == {"a1@mips.com", "both@mips.com", "b1@mips.com"}
    assert result["a1@mips.com"] == ["View Entitlements", "View Support Cases"]
    # approver in two groups: single entry containing everything awaiting them
    assert result["both@mips.com"] == ["View Entitlements", "View Support Cases", "Download Products"]
    assert result["b1@mips.com"] == ["Download Products"]


def test_emails_disabled_unless_enabled(monkeypatch):
    from services.access_permission_notifications import emails_enabled

    monkeypatch.setenv("SES_VERIFIED_EMAIL", "noreply@example.com")
    monkeypatch.delenv("ACCESS_PERMISSION_EMAIL_REDIRECT_TO", raising=False)
    monkeypatch.setenv("SES_SEND_ACTIVITY_EMAIL", "0")
    assert not emails_enabled()
    monkeypatch.setenv("SES_SEND_ACTIVITY_EMAIL", "1")
    assert emails_enabled()
    monkeypatch.setenv("SES_SEND_ACTIVITY_EMAIL", "0")
    monkeypatch.setenv("ACCESS_PERMISSION_EMAIL_REDIRECT_TO", "me@example.com")
    assert emails_enabled()


def test_stage_names_and_env_driven_groups():
    assert STAGE_LABELS == {"A": "TicketsApproval", "B": "DownloadApproval", "C": "JSMAgentApproval"}
    assert configured_approver_group_ids() == [GROUP_A_ID, GROUP_B_ID, GROUP_C_ID]
    assert stage_label_for_group(GROUP_A_ID) == "TicketsApproval"
    assert stage_label_for_group(GROUP_B_ID) == "DownloadApproval"
    assert stage_label_for_group(GROUP_C_ID) == "JSMAgentApproval"
    assert stage_label_for_group("some-other-group") is None


def test_missing_group_config_fails_clearly(monkeypatch):
    monkeypatch.delenv("ACCESS_APPROVER_JSM_AGENT_GROUP_ID", raising=False)
    assert configured_approver_group_ids() == [GROUP_A_ID, GROUP_B_ID]
    with pytest.raises(DecisionError) as exc:
        group_for_stage("C")
    assert exc.value.status_code == 500
    assert "ACCESS_APPROVER_JSM_AGENT_GROUP_ID" in str(exc.value)


def test_request_cannot_be_created_without_its_first_stage_group(monkeypatch):
    monkeypatch.delenv("ACCESS_APPROVER_TICKETS_GROUP_ID", raising=False)
    with pytest.raises(DecisionError) as exc:
        _item("view_entitlements")
    assert exc.value.status_code == 500
    # auto-approved permissions need no approver group
    assert _item("access_atlas_explorer")["status"] == STATUS_APPROVED


def test_missing_next_stage_group_does_not_half_apply_decision(monkeypatch):
    item = _item("write_support_cases")
    monkeypatch.delenv("ACCESS_APPROVER_JSM_AGENT_GROUP_ID", raising=False)
    with pytest.raises(DecisionError):
        apply_decision(item, approver_email="a@mips.com", approver_group_ids=[GROUP_A_ID], decision="approve")
    assert item["status"] == STATUS_PENDING
    assert item["approvals"] == []
    assert item["currentApproverGroupId"] == GROUP_A_ID


def test_conflicting_permissions_cannot_be_combined():
    from services.access_permissions import find_permission_conflict

    assert find_permission_conflict(["view_product_downloads", "download_products"]) == (
        "view_product_downloads",
        "download_products",
    )
    assert find_permission_conflict(["write_support_cases", "view_support_cases"]) == (
        "view_support_cases",
        "write_support_cases",
    )
    # unrelated or single permissions are fine
    assert find_permission_conflict(["view_product_downloads", "view_support_cases"]) is None
    assert find_permission_conflict(["download_products", "write_support_cases"]) is None
    assert find_permission_conflict(["view_entitlements"]) is None
    assert find_permission_conflict([]) is None
