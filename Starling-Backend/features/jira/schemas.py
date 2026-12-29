from typing import Any, Dict, List, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator

from config.settings import settings

from features.jira.helpers.helper import (_normalize_and_validate_email_list,
                                          _normalize_and_validate_custom_labels)

class AccountIdItem(BaseModel):
    accountId: str


class IdItem(BaseModel):
    id: str


class ProductHierarchyItem(BaseModel):
    id: str
    child: Optional[IdItem] = None


class RequestFieldValuesModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    summary: str = Field(..., max_length=255)
    description: Optional[Union[str, Dict[str, Any]]] = None
    priority: Optional[Union[str, IdItem]] = None
    participants: Optional[List[AccountIdItem]] = Field(None, alias=settings.JIRA_REQUEST_PARTICIPANTS_CUSTOM_FIELD)
    product_hierarchy: Optional[ProductHierarchyItem] = Field(None, alias=settings.JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD)
    support_request_type: Optional[IdItem] = Field(None, alias=settings.JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD)
    organizations: Optional[List[int]] = Field(None, alias=settings.JIRA_ORGANIZATIONS_CUSTOM_FIELD)
    internal_priority: Optional[IdItem] = Field(None, alias=settings.JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD)
    eval_product: Optional[IdItem] = Field(None, alias=settings.JIRA_EVAL_PRODUCT_CUSTOM_FIELD)
    training_product: Optional[Union[IdItem, Dict[str, Any], str]] = Field(None, alias=settings.JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD)
    eval_duration: Optional[Union[int, float]] = Field(None, alias=settings.JIRA_EVAL_DURATION_CUSTOM_FIELD)
    internal_cc: Optional[List[AccountIdItem]] = Field(None, alias=settings.JIRA_INTERNAL_CC_CUSTOM_FIELD)
    email_list: Optional[str] = Field(None, alias=settings.JIRA_EMAIL_LIST_CUSTOM_FIELD)

    @field_validator("email_list")
    @classmethod
    def validate_email_list(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_and_validate_email_list(value)


class EvalFormAnswer(BaseModel):
    model_config = ConfigDict(extra="allow")

    choices: Optional[List[str]] = None
    date: Optional[str] = None
    text: Optional[str] = None
    adf: Optional[Dict[str, Any]] = None


class EvalForm(BaseModel):
    answers: Dict[str, EvalFormAnswer]


class UpdateEvalFormRequest(BaseModel):
    answers: Dict[str, EvalFormAnswer]
    summary: str = Field(..., max_length=255)
    evalProductId: str
    licenseType: str
    evalDuration: int = Field(..., gt=0)

    @field_validator("summary", "evalProductId", "licenseType")
    @classmethod
    def required_text(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("This field is required")
        return value


class EvalIntake(BaseModel):
    """APINTAKE-49 intake. Content rules live in features/jira/services/evaluation so that
    customers receive one actionable list of missing items instead of a schema error."""
    model_config = ConfigDict(extra="ignore")

    path: str = ""
    customer: Dict[str, Any] = Field(default_factory=dict)
    license: Dict[str, Any] = Field(default_factory=dict)
    geolocation: Dict[str, Any] = Field(default_factory=dict)
    usPersonAnswer: Optional[str] = None
    questionnaireId: Optional[str] = None
    # "jira_forms" when answered against a Jira Form; questionnaireVersion is the form's `updated`.
    questionnaireSource: Optional[str] = None
    questionnaireVersion: Optional[str] = None
    answers: Dict[str, Any] = Field(default_factory=dict)
    secondaryDocument: Optional[Dict[str, Any]] = None


class ResubmitEvalIntakeRequest(BaseModel):
    summary: str = Field(..., max_length=255)
    evalProductId: str
    licenseType: str
    evalDuration: int = Field(..., gt=0)
    intake: EvalIntake
    # Client-generated idempotency key: a repeated resubmit returns the already stored resubmission.
    submissionId: Optional[str] = Field(None, pattern=r"^[A-Za-z0-9-]{8,64}$")

    @field_validator("summary", "evalProductId", "licenseType")
    @classmethod
    def required_text(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("This field is required")
        return value


class SaveEvalDraftRequest(BaseModel):
    draft: Dict[str, Any]


class RouteEvalQuestionnaireRequest(BaseModel):
    organizationCountry: Optional[str] = None
    ipCountry: Optional[str] = None
    usPersonAnswer: Optional[str] = None


class ResolveJiraQuestionnaireRequest(BaseModel):
    """The IP country is resolved on the server; the client cannot supply it."""
    organizationCountry: Optional[str] = None
    usPersonAnswer: Optional[str] = None
    # Secondary customers only need the verified location, not the online form.
    includeQuestionnaire: bool = True


class CreateTrainingRequest(BaseModel):
    serviceDeskId: str
    requestTypeId: str
    requestFieldValues: RequestFieldValuesModel
    form: Optional[EvalForm] = None
    raiseOnBehalfOf: Optional[str] = None
    isAdfRequest: Optional[bool] = None
    agreementVersion: Optional[str] = None
    # Requester's IANA time zone, used to word the agreement acceptance comment.
    agreementTimeZone: Optional[str] = Field(None, max_length=64)


class CreateEvalRequest(BaseModel):
    serviceDeskId: str
    requestTypeId: str
    requestFieldValues: RequestFieldValuesModel
    licenseType: Optional[str] = None
    form: Optional[EvalForm] = None
    raiseOnBehalfOf: Optional[str] = None
    isAdfRequest: Optional[bool] = None
    agreementVersion: Optional[str] = None
    agreementTimeZone: Optional[str] = Field(None, max_length=64)
    intake: Optional[EvalIntake] = None
    # Client-generated idempotency key: a repeated submit returns the ticket already created for it.
    submissionId: Optional[str] = Field(None, pattern=r"^[A-Za-z0-9-]{8,64}$")


class CreateGFEvalTicketRequest(BaseModel):
    serviceDeskId: str
    requestTypeId: str
    summary: str = Field(..., max_length=255)
    gfEvalProducts: Optional[List[str]] = None
    hostId: Optional[str] = None
    licenseType: Optional[str] = None
    duration: Optional[Union[int, float, str]] = None
    siteId: Optional[str] = None
    customerName: Optional[str] = Field(None, max_length=255)
    customerEmail: Optional[str] = Field(None, max_length=255)
    d365Opportunity: Optional[str] = Field(None, max_length=255)
    description: Optional[Union[str, Dict[str, Any]]] = None
    form: Optional[Dict[str, Any]] = None
    requestFieldValues: Optional[Dict[str, Any]] = None


class EvalLicenseApprovedRequest(BaseModel):
    """Payload sent by JIRA Automation 'Send web request' action."""
    issue_key: str = Field(..., description="JIRA issue key, e.g. ATLPORTAL-12686")
    reporter_email: str = Field(..., description="Email address of the ticket reporter")


class OnlineTrainingApprovedRequest(BaseModel):
    """Payload sent by JIRA Automation when an Online Training Request is approved."""
    issue_key: str = Field(..., description="JIRA issue key, e.g. UN-7006")
    reporter_email: Optional[str] = Field(None, description="Email address of the ticket reporter")


class SetArtifactoryPermissionsRequest(BaseModel):
    """Payload for the standalone Artifactory material code permissions step."""
    issue_key: str = Field(..., description="JIRA issue key, e.g. UN-3161")
    
class AccessRequesterInfo(BaseModel):
    email: Optional[str] = None
    name: Optional[str] = None
    title: Optional[str] = None
    companyInstitutionName: Optional[str] = None
    companyInstitutionWebsite: Optional[str] = None
    projectId: Optional[str] = None


class CreateAccessRequestTicketRequest(BaseModel):
    hasSiteId: bool
    siteId: Optional[str] = None
    justification: Optional[str] = None
    additionalContext: Optional[str] = None
    accessDescription: Optional[str] = None
    otherDescription: Optional[str] = None
    noSiteIdOption: Optional[str] = None  # "evaluate" | "other"
    product: Optional[str] = None
    evaluateDescription: Optional[str] = None
    requestTypeId: Optional[str] = None
    priority: Optional[str] = "Medium"
    companyInstitutionName: Optional[str] = None
    companyInstitutionWebsite: Optional[str] = None
    projectId: Optional[str] = None
    requester: Optional[AccessRequesterInfo] = None
    accountProfile: Optional[Dict[str, Any]] = None


class CreateServiceDeskTicketRequest(BaseModel):
    serviceDeskId: str
    requestTypeId: str
    requestFieldValues: RequestFieldValuesModel
    raiseOnBehalfOf: Optional[str] = None
    isAdfRequest: Optional[bool] = None


class CreateSavedFilterRequest(BaseModel):
    name: str
    tab: str
    filters: Dict[str, str]


class UpdateSavedFilterRequest(BaseModel):
    name: str
    filters: Optional[Dict[str, str]] = None


class UpdateTicketLabelsRequest(BaseModel):
    labels: List[str] = Field(default_factory=list)

    @field_validator("labels")
    @classmethod
    def validate_labels(cls, value: List[str]) -> List[str]:
        return _normalize_and_validate_custom_labels(value)

    
class ParticipantManagement(BaseModel):
    add: Optional[List[str]] = None
    remove: Optional[List[str]] = None


class UpdateTicketRequest(BaseModel):
    fields: Optional[Dict[str, Any]] = None
    participants: Optional[ParticipantManagement] = None
    watchers: Optional[ParticipantManagement] = None  


class IssueTransitionRequest(BaseModel):
    transition_id: str


class CreateLinkedRequest(BaseModel):
    projectId: str
    issueTypeId: str
    priorityId: Optional[str] = None
    summary: str
    description: str
    occurredAt: Optional[str] = None
    projectName: Optional[str] = None
    projectKey: Optional[str] = None
    productL1: Optional[str] = None
    productL2: Optional[str] = None


class LinkExistingIssuesRequest(BaseModel):
    issueKeys: List[str]
    linkType: Optional[str] = "Relates"
    organization: Optional[str] = None


class TicketSearchRequest(BaseModel):
    status: Optional[Union[str, List[str]]] = None
    priority: Optional[Union[str, List[str]]] = None
    filter: Optional[str] = None
    search: Optional[str] = None
    assignee: Optional[Union[str, List[str]]] = None
    organization: Optional[Union[str, List[str]]] = None
    requestType: Optional[Union[str, List[str]]] = None
    product: Optional[Union[str, List[str]]] = None
    productL2: Optional[Union[str, List[str]]] = None
    maxResults: int = 20
    nextPageToken: Optional[str] = None   # opaque Jira pagination token
    orderBy: Optional[str] = None         # JQL field name to sort by (e.g. "created", "key")
    orderDirection: Optional[str] = None  # "asc" or "desc"
    siteId: Optional[Union[str, List[str]]] = None
    customLabels: Optional[Union[str, List[str]]] = None
