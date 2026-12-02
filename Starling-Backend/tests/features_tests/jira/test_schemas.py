"""
Unit tests for features/jira/schemas.py
"""
import pytest
from pydantic import ValidationError
from features.jira.schemas import (
    AccountIdItem,
    IdItem,
    ProductHierarchyItem,
    RequestFieldValuesModel,
    EvalFormAnswer,
    EvalForm,
    UpdateEvalFormRequest,
    CreateEvalRequest,
    CreateGFEvalTicketRequest,
    EvalLicenseApprovedRequest,
    SetArtifactoryPermissionsRequest,
    UpdateTicketLabelsRequest,
)


def test_account_id_item():
    item = AccountIdItem(accountId="acc-123")
    assert item.accountId == "acc-123"
    with pytest.raises(ValidationError):
        AccountIdItem()


def test_id_item():
    item = IdItem(id="id-456")
    assert item.id == "id-456"
    with pytest.raises(ValidationError):
        IdItem()


def test_product_hierarchy_item():
    child = IdItem(id="child-1")
    parent = ProductHierarchyItem(id="parent-1", child=child)
    assert parent.id == "parent-1"
    assert parent.child.id == "child-1"

    parent_no_child = ProductHierarchyItem(id="parent-2")
    assert parent_no_child.child is None


def test_request_field_values_model_minimal():
    m = RequestFieldValuesModel(summary="Test issue")
    assert m.summary == "Test issue"
    assert m.description is None


def test_request_field_values_model_summary_too_long():
    with pytest.raises(ValidationError):
        RequestFieldValuesModel(summary="x" * 256)


def test_request_field_values_model_email_list_validation():
    # Valid emails with allowed domains
    m = RequestFieldValuesModel(summary="Test", email_list="alice@gf.com, bob@mips.com")
    assert "alice@gf.com" in m.email_list
    assert "bob@mips.com" in m.email_list

    # Invalid email domain should raise ValidationError
    with pytest.raises(ValidationError):
        RequestFieldValuesModel(summary="Test", email_list="bad@gmail.com")


def test_eval_form_answer():
    a = EvalFormAnswer(choices=["Choice A", "Choice B"], text="Some text", date="2026-11-04")
    assert a.choices == ["Choice A", "Choice B"]
    assert a.text == "Some text"
    assert a.date == "2026-11-04"

    # Extra fields allowed
    a2 = EvalFormAnswer(custom_extra="custom")
    assert getattr(a2, "custom_extra", None) == "custom"


def test_eval_form():
    form = EvalForm(answers={"q1": EvalFormAnswer(text="answer 1")})
    assert "q1" in form.answers
    assert form.answers["q1"].text == "answer 1"


def test_update_eval_form_request_valid():
    req = UpdateEvalFormRequest(
        answers={"q1": EvalFormAnswer(text="ans")},
        summary="Valid summary",
        evalProductId="prod-123",
        licenseType="Node-Locked",
        evalDuration=30,
    )
    assert req.summary == "Valid summary"
    assert req.evalDuration == 30


def test_update_eval_form_request_empty_fields_raise():
    with pytest.raises(ValidationError):
        UpdateEvalFormRequest(
            answers={},
            summary="   ",
            evalProductId="prod-123",
            licenseType="Type",
            evalDuration=30,
        )

    with pytest.raises(ValidationError):
        UpdateEvalFormRequest(
            answers={},
            summary="Summary",
            evalProductId="",
            licenseType="Type",
            evalDuration=30,
        )

    with pytest.raises(ValidationError):
        UpdateEvalFormRequest(
            answers={},
            summary="Summary",
            evalProductId="prod-1",
            licenseType="",
            evalDuration=30,
        )

    with pytest.raises(ValidationError):
        UpdateEvalFormRequest(
            answers={},
            summary="Summary",
            evalProductId="prod-1",
            licenseType="Type",
            evalDuration=0,  # gt=0 required
        )


def test_create_eval_request_valid():
    rfv = RequestFieldValuesModel(summary="Eval ticket summary")
    req = CreateEvalRequest(
        serviceDeskId="100",
        requestTypeId="200",
        requestFieldValues=rfv,
        licenseType="Floating",
        agreementVersion="v1.2",
    )
    assert req.serviceDeskId == "100"
    assert req.requestTypeId == "200"
    assert req.agreementVersion == "v1.2"


def test_create_gf_eval_ticket_request():
    req = CreateGFEvalTicketRequest(
        serviceDeskId="100",
        requestTypeId="201",
        summary="GF Eval Ticket",
        gfEvalProducts=["Prod A", "Prod B"],
        duration=60,
        siteId="SITE-99",
        customerName="GF Customer",
        customerEmail="cust@gf.com",
    )
    assert req.summary == "GF Eval Ticket"
    assert req.siteId == "SITE-99"
    assert req.duration == 60


def test_eval_license_approved_request():
    req = EvalLicenseApprovedRequest(
        issue_key="ATLPORTAL-100",
        reporter_email="cust@gf.com",
    )
    assert req.issue_key == "ATLPORTAL-100"
    assert req.reporter_email == "cust@gf.com"


def test_set_artifactory_permissions_request():
    req = SetArtifactoryPermissionsRequest(
        issue_key="ATLPORTAL-200",
    )
    assert req.issue_key == "ATLPORTAL-200"


def test_update_ticket_labels_request():
    req = UpdateTicketLabelsRequest(labels=["  My Label ", "Second Label", "my label"])
    assert req.labels == ["My Label", "Second Label"]

    with pytest.raises(ValidationError):
        UpdateTicketLabelsRequest(labels=["invalid,comma"])
