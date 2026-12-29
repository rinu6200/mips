"""
Configuration management using Pydantic Settings
"""

from pydantic_settings import BaseSettings
from typing import Optional, List
import os


class Settings(BaseSettings):
    # Internal Azure AD Configuration (deprecated for external-only deployments)
    NEXT_PUBLIC_AZURE_TENANT_ID: Optional[str] = None
    NEXT_PUBLIC_AZURE_CLIENT_ID: Optional[str] = None
    AZURE_CLIENT_SECRET: Optional[str] = None

    # External Azure AD Configuration
    EXTERNAL_AZURE_TENANT_ID: Optional[str] = None
    EXTERNAL_AZURE_CLIENT_ID: Optional[str] = None
    EXTERNAL_AZURE_CLIENT_SECRET: Optional[str] = None
    EXTERNAL_LOCAL_ACCOUNT_ISSUER: str = "starlingext.onmicrosoft.com"
    # b2c-extensions-app client ID; custom user attributes are extension_<id without dashes>_<name>
    EXTERNAL_EXTENSION_APP_ID: Optional[str] = None
    
    # Google OAuth Configuration
    GOOGLE_CLIENT_ID: Optional[str] = None
    GOOGLE_CLIENT_SECRET: Optional[str] = None

    # GitHub OAuth Configuration
    GITHUB_CLIENT_ID: Optional[str] = None
    GITHUB_CLIENT_SECRET: Optional[str] = None

    # JFrog Artifactory Configuration (static path prefix)
    ARTIFACTORY_STATIC_INCLUDE_PATH: str = "LMD/**"
    ARTIFACTORY_PERMISSION_REPO_NAME: str = (
        "pr-artifacts-prod,pr-partner-generic-prod-remote"
    )
    PARTNER_ARTIFACTORY_URL: str = "https://artifactory.mips.com"
    # Frontend Configuration
    FRONTEND_URL: str = "http://localhost:3000"
    NEXT_PUBLIC_REDIRECT_URL: str = "http://localhost:3000"

    # CORS Configuration - comma-separated list of allowed origins
    CORS_ORIGINS: str = "http://localhost:3000,http://localhost:3001"

    # Group IDs (Internal Tenant)
    MIPS_USER_GROUP_ID: Optional[str] = None
    GROUP_DEFAULT: Optional[str] = None
    GROUP_MIPS_COM: Optional[str] = None
    GROUP_SIEMENS_COM: Optional[str] = None
    GROUP_MICROSOFT_COM: Optional[str] = None
    BASE_GROUP_ID: Optional[str] = None
    ADMIN_GROUP_ID: Optional[str] = None
    GROUP_ADMIN_GROUP_ID: Optional[str] = None
    CONTRACTOR_GROUP_ID: Optional[str] = None

    # Group IDs (External Tenant)
    EXTERNAL_GROUP_DEFAULT: Optional[str] = None
    EXTERNAL_GROUP_MIPS_COM: Optional[str] = None
    EXTERNAL_GROUP_GLOBALFOUNDRIES_COM: Optional[str] = None
    EXTERNAL_BASE_GROUP_ID: Optional[str] = None

    # External Entra Enterprise App Service Principal IDs
    ENTRA_SP_ARTIFACTORY_INTERNAL: Optional[str] = None
    ENTRA_SP_JFROG_SCIM_INTERNAL: Optional[str] = None
    ENTRA_SP_ARTIFACTORY_CLOUD: Optional[str] = None
    ENTRA_SP_JFROG_SCIM_CLOUD: Optional[str] = None
    ENTRA_SP_FNO_PRODUCER_PORTAL: Optional[str] = None
    ENTRA_SP_FNO_CUSTOMER_PORTAL: Optional[str] = None
    ENTRA_SP_NOVA_EXTERNAL_API: Optional[str] = None

    # Application Settings
    ENVIRONMENT: str = "development"
    PORT: int = 8000
    LOG_LEVEL: str = "INFO"
    SESSION_IDLE_TIMEOUT_MINUTES: int = 60
    SESSION_ABSOLUTE_TIMEOUT_HOURS: int = 24
    SESSION_REFRESH_THRESHOLD_MINUTES: int = 15

    # Nova AI Service Configuration
    NOVA_API_KEY: Optional[str] = None
    NOVA_API_BASE_URL: Optional[str] = None
    NOVA_REQUEST_TIMEOUT_SECONDS: float = 60.0
    # Tropos uses its own Nova address and key, so Config Studio chat keeps NOVA_API_*.
    # When NOVA_TROPOS_API_KEY_SECRET_ID is set, the key is loaded from that secret instead.
    NOVA_TROPOS_BASE_URL: Optional[str] = None
    NOVA_TROPOS_API_KEY: Optional[str] = None

    # FlexNet Operations (FNO) API Credentials
    # FNO_SITE_ID: Optional[str] = None
    FNO_TOKEN: Optional[str] = None
    FNO_BASE_URL: Optional[str] = None

    # JFrog Artifactory Configuration
    JFROG_BASE_URL: Optional[str] = None
    JFROG_ACCESS_BASE_URL: Optional[str] = None
    JFROG_TOKEN: Optional[str] = None
    ARTIFACTORY_REPO: Optional[str] = None

    # AWS Configuration
    AWS_REGION: Optional[str] = None
    AWS_ACCESS_KEY_ID: Optional[str] = None
    AWS_SECRET_ACCESS_KEY: Optional[str] = None
    MAX_EMAIL_SIZE_BYTES: int = 8 * 1024 * 1024
    AE_ECR_ROLE_ARN: Optional[str] = None
    AE_ECR_ACCOUNT_ID: Optional[str] = None
    DYNAMODB_ADMIN_ASSIGNMENTS_TABLE: str = "starling-admin-assignments"
    DYNAMODB_GROUP_REQUESTS_TABLE: str = "starling-group-membership-requests"
    DYNAMODB_ADMIN_ACTIVITY_LOGS_TABLE: str = "starling-admin-activity-logs"
    DYNAMODB_PARTNER_GROUPS_TABLE: str = "starling-partner-groups"
    DYNAMODB_APP_USERS_TABLE: str = "starling-app-users"
    DYNAMODB_SAVED_COLUMN_FILTERS_TABLE: str = "starling-saved-filters"
    DYNAMODB_ACCESS_PERMISSION_APPROVALS_TABLE: str = (
        "starling-access-permission-approvals"
    )
    DYNAMODB_PRODUCT_DOWNLOADS_TABLE: Optional[str] = None
    DYNAMODB_COMPONENT_FILES_TABLE: Optional[str] = None
    S3_BUCKET_NAME: Optional[str] = None
    S3_CSV_EXPORT_BUCKET_NAME: str = "starling-ticketing-csvdownload"
    INTERNAL_ADMIN_DOMAINS: str = "mips.com"
    DYNAMODB_ACCESS_FLAG_TABLE: str = "starling-feature-flag"
    DYNAMODB_SAVED_FILTERS_TABLE: str = "ticket-listings-saved-filters"
    # Comma-separated GTC (trade compliance) reviewer emails. Backend-only — never expose
    # with a NEXT_PUBLIC_ prefix, this gates server-side access to export-control data.
    TRADE_COMPLIANCE_USERS: Optional[str] = None
    # Comma-separated Online Training BU approval reviewer emails.
    JIRA_ONLINE_BU_APPROVAL_USERS: Optional[str] = None
    DYNAMODB_PRODUCT_MASTER: str = "starling-products-master"
    DYNAMODB_PRODUCT_BOM: str = "starling-products-bom"
    DYNAMODB_PRODUCT_BOF: str = "starling-products-bof"
    DYNAMODB_CSV_EXPORT_JOBS_TABLE: str = "starling-csv-export-jobs"
    DYNAMODB_EMAIL_LOGS_TABLE: str = "starling-email-logs-dev"
    DYNAMODB_INBOUND_EMAIL_LOGS_TABLE: str = "starling-inbound-email-logs-dev"
    DYNAMODB_EMAIL_THREAD_TABLE: str = "starling-email-threads"
    INBOUND_EMAIL_SQS_QUEUE_URL: Optional[str] = None

    _SQS_QUEUE_URLS = {
        "prod": "https://sqs.us-west-2.amazonaws.com/631394011442/atlasportal-inbound-email-prod",
        "staging": "https://sqs.us-west-2.amazonaws.com/631394011442/atlasportal-inbound-email-dev",
    }

    def get_inbound_email_sqs_url(self) -> Optional[str]:
        """Resolve SQS queue URL: explicit env var takes priority, otherwise derive from ENVIRONMENT."""
        if self.INBOUND_EMAIL_SQS_QUEUE_URL:
            return self.INBOUND_EMAIL_SQS_QUEUE_URL
        return self._SQS_QUEUE_URLS.get(self.get_env())

    DYNAMODB_TICKET_ACTIVITY_TABLE: str = "starling_ticket_activity"
    DYNAMODB_STARLING_JSM_AGENTS_TABLE: str = "starling-jsm-agents"
    DYNAMODB_ENTRA_USERS_TABLE: str = "starling-entra-users"
    DYNAMODB_STARLING_ARTIFACTORY_GROUP_PERMISSION: str = (
        "artifactory_group_permissions"
    )
    DYNAMODB_STARLING_PARTNER_GROUPS: str = "starling-partner-groups"
    DYNAMODB_STARLING_COMPONENT_FILES: str = "starling-component-files"
    DYNAMODB_STARLING_PRODUCT_DOWNLOADS: str = "starling-product-downloads"
    DYNAMODB_STARLING_ARTIFACTORY_PERMISSION_HISTORY: str = (
        "artifactory_permission_history"
    )
    DYNAMODB_MIPS_ENTITLEMENTS_TABLE: str = "starling-mips-entitlements"
    DYNAMODB_MIPS_PRODUCTS_TABLE: str = "starling-mips-products"
    DYNAMODB_MIPS_COMPONENTS_TABLE: str = "starling-mips-components"
    STARLING_ARTIFACTORY_TOKENS_TABLE: str = "starling-artifactory-tokens"

    S3_EVAL_AGREEMENT_AUDIT_BUCKET: str = "starling-eval-agreement-audit"
    DYNAMODB_EVAL_AGREEMENT_AUDIT_TABLE: str = "starling-eval-agreement-audit"
    S3_TRAINING_NDA_AUDIT_BUCKET: Optional[str] = None
    DYNAMODB_TRAINING_NDA_AUDIT_TABLE: Optional[str] = None
    DYNAMODB_EVAL_REQUEST_VERSIONS_TABLE: str = "starling-eval-request-versions"
    DYNAMODB_EVAL_REQUEST_DRAFTS_TABLE: str = "starling-eval-request-drafts"
    DYNAMODB_EVAL_REQUEST_INTAKE_TABLE: str = "starling-eval-request-intake"
    # Object key (in S3_BUCKET_NAME) of the GF Combined EPCI and Attestation Template v4.0
    # that secondary customers download, complete and return.
    S3_EVAL_SECONDARY_TEMPLATE_KEY: Optional[str] = None
    # Jira Forms used as the source of truth for the online questionnaires when the
    # EVAL_JIRA_QUESTIONNAIRE feature flag is on (UAT values: see docs/eval-jira-forms.md).
    EVAL_JIRA_FORM_FULL_EPCI_ID: Optional[str] = None
    EVAL_JIRA_FORM_US_PERSON_ID: Optional[str] = None
    EVAL_JIRA_FORM_CACHE_SECONDS: int = 300
    # Feature-flag table environment (development / staging / production). Defaults to ENVIRONMENT.
    FEATURE_FLAG_ENV: Optional[str] = None
    # Number of trusted reverse proxies that append to X-Forwarded-For in front of this process.
    # Unset = server-side IP verification is not configured (no insecure fallback).
    EVAL_TRUSTED_PROXY_HOPS: Optional[int] = None
    # Local development only (ENVIRONMENT=development, not on Elastic Beanstalk). Supported: US.
    EVAL_DEV_GEOLOCATION_COUNTRY: Optional[str] = None
    DYNAMODB_ACCOUNT_MASTER_TABLE: str = "starling-account-master"
    DYNAMODB_PROD_ACCOUNT_MASTER_TABLE: str = "prod-starling-account-master"
    DYNAMODB_IMPERSONATION_AUDIT_TABLE: str = "starling-impersonation-audit-log"
    DYNAMODB_TICKET_LABELS_TABLE: str = "starling-ticket-labels"
    DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE: Optional[str] = None

    # Video Hub Configuration
    VIDEO_HUB_S3_BUCKET: Optional[str] = None
    VIDEO_HUB_S3_PREFIX: Optional[str] = None
    VIDEO_HUB_PRESIGN_EXPIRY: int = 7200



    # JIRA Service Management Configuration
    JIRA_BASE_URL: Optional[str] = None  # e.g., https://your-domain.atlassian.net
    JIRA_BROWSE_URL: Optional[str] = (
        None  # e.g., https://your-domain.atlassian.net or /browse from Secrets Manager
    )
    JIRA_FALLBACK_URL: Optional[str] = None  # Standard domain for Basic Auth fallback
    ENTRA_GROUP_DELAY_SECONDS: int = (
        2  # Delay after new Entra group creation before Graph API calls
    )
    JIRA_EVAL_REQUEST_TYPE_ID: Optional[str] = (
        None  # Request type ID for evaluation requests
    )
    JIRA_GF_EVAL_REQUEST_TYPE_ID: Optional[str] = (
        None  # Request type ID for GF evaluation requests
    )
    JIRA_GF_EVAL_FORM_ID: Optional[str] = (
        None  # Form ID for GF evaluation requests (e.g., 4871848538850540)
    )
    JIRA_EVAL_FORM_ID: Optional[str] = None
    JIRA_TRAINING_REQUEST_TYPE_ID: Optional[str] = None  # Request type ID for training requests
    JIRA_TRAINING_FORM_ID: Optional[str] = None  # Form ID for training requests
    JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD: Optional[str] = None  # Custom field ID for Training Request Product
    TRAINING_PRODUCT_NAME: str = "ASIP Designer Training"
    JIRA_ACCESS_REQUEST_TYPE_ID: Optional[str] = (
        None  # Request type ID for access request tickets
    )
    # Entra groups (defaults; override via env only if a different tenant/group is needed)
    ACCESS_REQUEST_USERS_GROUP_ID: str = (
        "ecfa50c5-d405-44a0-9f36-ccbcddf70a19"  # AccessRequestUsers
    )
    EVAL_LICENSE_REQUESTER_GROUP_ID: str = (
        "27c3944d-05cd-4753-bb9c-5b3c187e8dee"  # EvalLicenseRequester
    )
    READONLY_AGENT_GROUP_ID: str = (
        "268f736c-de3f-4544-9bbc-7dbb965d5068"  # AtlasPortalTicketsReadOnly
    )
    TROPOS_GROUP_ID: str = "ddcddd5f-7148-48dc-98bd-bd8bee354738"  # tropos-internal
    # ASIPDesignerTrainingAccess Entra group ID (backend-only; exposed to frontend as canViewTrainingVideos via /api/auth/session)
    ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID: Optional[str] = None
    JIRA_SUPPORT_REQUEST_TYPE_ID: Optional[str] = (
        None  # Request type ID for support tickets
    )
    JIRA_API_TOKEN: Optional[str] = None  # JIRA API token
    JIRA_EMAIL: Optional[str] = None  # Email associated with JIRA API token
    JIRA_SERVICE_DESK_ID: Optional[str] = None  # Default service desk ID
    JIRA_PROJECT_KEY: Optional[str] = None  # Primary project key
    JIRA_AUTH_MODE: str = "bearer"  # "bearer" or "basic"
    USE_JSM_API: bool = True  # Toggle for Service Desk API usage
    JIRA_FORMS_API_URL: Optional[str] = (
        None  # Base URL for ProForma/Forms API (set in .env)
    )

    # JIRA Custom Fields (Required in .env or .env.local)
    JIRA_ORGANIZATIONS_CUSTOM_FIELD: Optional[str] = None
    JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD: Optional[str] = None
    JIRA_LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD: Optional[str] = None
    JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD: Optional[str] = None
    JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD: Optional[str] = None
    JIRA_EVAL_PRODUCT_CUSTOM_FIELD: Optional[str] = None
    JIRA_EVAL_DURATION_CUSTOM_FIELD: Optional[str] = None
    JIRA_EVAL_LICENSE_TYPE_CUSTOM_FIELD: Optional[str] = None
    JIRA_REQUEST_PARTICIPANTS_CUSTOM_FIELD: Optional[str] = None
    JIRA_REQUEST_TYPE_CUSTOM_FIELD: Optional[str] = None
    JIRA_INTERNAL_CC_CUSTOM_FIELD: Optional[str] = None
    JIRA_CASE_NUMBER_CUSTOM_FIELD: Optional[str] = None
    JIRA_CASE_CLOSED_DATE_CUSTOM_FIELD: Optional[str] = None
    JIRA_SITEID_CUSTOM_FIELD: Optional[str] = None
    JIRA_EMAIL_LIST_CUSTOM_FIELD: Optional[str] = None
    JIRA_TRACKING_NUMBER_CUSTOM_FIELD: Optional[str] = None
    JIRA_CUSTOM_LABELS_CUSTOM_FIELD: Optional[str] = None
    JIRA_GF_EVAL_PRODUCT_CUSTOM_FIELD: Optional[str] = None
    JIRA_GF_EVAL_HOST_ID_CUSTOM_FIELD: Optional[str] = None
    JIRA_GF_EVAL_LICENSE_TYPE_CUSTOM_FIELD: Optional[str] = None
    JIRA_GF_EVAL_DURATION_CUSTOM_FIELD: Optional[str] = None
    JIRA_CUSTOMER_LOGO_FIELD_ID: Optional[str] = None
    JIRA_SUPPORT_CASE_FIELD_ID: Optional[str] = None
    JIRA_OCCURRED_AT_FIELD_ID: Optional[str] = None
    JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD: Optional[str] = None

    # Datadog APM Configuration
    DD_TRACE_ENABLED: bool = False
    DD_SERVICE: str = "starling-backend"
    DD_ENV: Optional[str] = None
    DD_VERSION: Optional[str] = None
    DD_AGENT_HOST: str = "127.0.0.1"
    DD_TRACE_AGENT_PORT: int = 8126
    DD_LOGS_INJECTION: bool = True
    DD_RUNTIME_METRICS_ENABLED: bool = True

    # JSM Specific Base URL and Credentials (for Eval Approval flow)
    JSM_BASE_URL: Optional[str] = None
    JSM_USER_EMAIL: Optional[str] = None
    JSM_API_TOKEN: Optional[str] = None

    # Session JWT signing key and algorithm — must be set in production via environment variable
    SESSION_SECRET_KEY: Optional[str] = None
    SESSION_ALGORITHM: str = "HS256"

    # Customer invitation links (Admin Panel -> Create Customer)
    INVITATION_TOKEN_SECRET: Optional[str] = None
    INVITATION_TOKEN_TTL_HOURS: int = 24

    # Internal API & Approval Secrets
    INTERNAL_API_SECRET: Optional[str] = None
    APPROVAL_SECRET: Optional[str] = None

    # JSM Evaluation Approval Configuration
    JSM_TRANSITION_APPROVE_ID: Optional[str] = None
    JSM_TRANSITION_DECLINE_ID: Optional[str] = None
    STARLING_API_BASE_URL: Optional[str] = None

    DOWNLOAD_HUB_PART_ID_SECRET_KEY: Optional[str] = None

    # System integrations (e.g. Boomi → Product Master) authenticate with Entra ID
    # client-credentials access tokens. Starling only verifies tokens, so no secret here.
    # If any of the first three is unset, integration endpoints answer 503.
    INTEGRATION_TENANT_ID: Optional[str] = None
    INTEGRATION_API_AUDIENCE: Optional[str] = None  # client ID of the "Starling Integration API" registration
    INTEGRATION_ALLOWED_CLIENT_IDS: Optional[str] = None  # comma-separated caller client IDs (token `azp`)
    INTEGRATION_REQUIRED_ROLE: str = "ProductMaster.Write"

    class Config:
        # Load environment variables from multiple sources:
        # 1. System environment variables (highest priority)
        # 2. .env.local (local development credentials)
        # 3. .env (template/defaults - lowest priority)
        env_file = (".env.local", ".env")
        env_file_encoding = "utf-8"
        case_sensitive = True
        extra = "ignore"  # Ignore extra fields in .env files

    def get_allowed_groups(self) -> List[str]:
        """Get list of allowed group IDs (non-empty values)"""
        groups = [
            self.GROUP_DEFAULT,
            self.BASE_GROUP_ID,
            self.ADMIN_GROUP_ID,
            self.CONTRACTOR_GROUP_ID,
            self.EXTERNAL_GROUP_DEFAULT,
            self.EXTERNAL_GROUP_MIPS_COM,
            self.EXTERNAL_BASE_GROUP_ID,
        ]
        return [g for g in groups if g]

    def get_cors_origins(self) -> List[str]:
        """Get list of allowed CORS origins from comma-separated string"""
        origins = [origin.strip() for origin in self.CORS_ORIGINS.split(",")]
        return [o for o in origins if o]  # Filter out empty strings

    def get_env(self) -> str:
        """Normalize environment names"""
        env = self.ENVIRONMENT.lower()

        if env in ["dev", "development"]:
            return "dev"
        elif env in ["stage", "staging"]:
            return "staging"
        elif env in ["prod", "production"]:
            return "prod"

        return env

    def get_feature_flag_env(self) -> str:
        """Return canonical feature-flag environment name ('development', 'staging', 'production')."""
        short_env = self.get_env()
        return {
            "dev": "development",
            "staging": "staging",
            "prod": "production",
        }.get(short_env, short_env)


# Global settings instance
settings = Settings()
