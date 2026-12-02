# Starling-Backend Unit Test Coverage Report

## Executive Summary

This report documents the unit test suites created to expand code coverage for **Starling-Backend** (FastAPI / Python), targeted according to the architecture specification and test tasks (`BACKEND_TEST_TASKS.md`).

A total of **192 new unit tests** were authored and verified, bringing the test suite from **1,016 tests to 1,208 tests** with a **100% pass rate (0 failures, 0 skipped)**. Notably, statements coverage in the critical `features/` domain surged from **24% to 68%** (+44 percentage points), and key services in `services/`, `routes/`, and `utils/` saw significant coverage increases.

---

## Comparative Coverage Metrics

| Directory / Module | Initial Statements | Initial Branches | Initial Functions | New Statements | New Branches | New Functions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`app/`** | 95% | 90% | 100% | 95% | 90% | 100% |
| **`config/`** | 90% | 73% | 100% | 91% | 73% | 100% |
| **`configurator/`** | 76% | 79% | 98% | 76% | 79% | 98% |
| **`features/`** | **24%** | **97%** | **93%** | **68% (+44%)** | **81%** | **98% (+5%)** |
| **`middleware/`** | 100% | 100% | 100% | 100% | 100% | 100% |
| **`models/`** | 100% | 100% | 100% | 100% | 100% | 100% |
| **`root`** | 87% | 50% | 100% | 87% | 50% | 100% |
| **`routes/`** | **32%** | **93%** | **93%** | **35% (+3%)** | **91%** | **94% (+1%)** |
| **`services/`** | **58%** | **90%** | **99%** | **64% (+6%)** | **88%** | **99%** |
| **`utils/`** | **48%** | **89%** | **97%** | **50% (+2%)** | **88%** | **97%** |
| **TOTAL** | **44%** | **91%** | **96%** | **49% (+5%)** | **89%** | **97% (+1%)** |
| **Overall Coverage** | **57%** | — | — | **60% (+3%)** | — | — |

---

## Test Execution Summary

- **Total Tests Executed:** 1,208
- **Passed:** 1,208 (100%)
- **Failed:** 0
- **Skipped:** 0
- **Execution Mode:** Multi-worker parallel test runner (`pytest-xdist -n 12`)
- **Status:** **PASS**

---

## Detailed Breakdown of Covered Components

### 1. Features Domain (`features/jira/`)

#### A. Helper Utilities (`tests/features_tests/jira/test_helper.py` - 46 tests)
- **Email Validation & Normalization:**
  - Standard and complex email formats, casing (`alice@mips.com` vs `ALICE@MIPS.COM`).
  - Removal of invalid emails and empty string filtering.
- **HMAC Token Generation:**
  - Deterministic HMAC token creation using base64 and secret keys.
- **Evaluation Form Extraction (`_eval_form_value`):**
  - Parsing string, integer, boolean, and list values from Jira Forms ADF payload.
- **Jira Account Type Resolution (`_get_user_account_type_with_retry`):**
  - Retry mechanism on transient network failure, exponential backoff, customer vs agent resolution.
- **Account Identification & Provisioning (`_ensure_requester_account_id` & `_resolve_account_info`):**
  - Existing user lookup via Jira API.
  - Automatic customer provisioning via JSM API when user is not found.
  - Fallback to reporter email when accountId is missing.
- **Entra Group Management (`_add_user_to_entra_group`):**
  - Graph API user-to-group addition.
  - Idempotent handling when user is already a member.

#### B. Request & Response Schemas (`tests/features_tests/jira/test_schemas.py` - 14 tests)
- Validation of Pydantic models:
  - `AccountIdItem`, `IdItem`, `ProductHierarchyItem`, `RequestFieldValuesModel`.
  - `EvalFormAnswer`, `EvalForm`, `UpdateEvalFormRequest`.
  - `CreateEvalRequest`, `CreateGFEvalTicketRequest`.
  - `EvalLicenseApprovedRequest`, `SetArtifactoryPermissionsRequest`.

#### C. Approval Service (`tests/features_tests/jira/services/test_approval_service.py` - 12 tests)
- **Approval Link Building (`build_approval_links`):**
  - DynamoDB creator and metadata lookup.
  - Extraction of full details, company name, address, and products.
  - Creation of HMAC-signed approval and rejection URLs with expiration timestamps.
- **Approval Action Processing (`process_approval_action`):**
  - Base64 payload decoding and delimiter validation.
  - Tamper detection via HMAC signature verification.
  - Expiration checks for expired tokens.
  - Jira status transitions to "Trade Compliance Approved" and "Declined".
  - Idempotent handling for tickets that have already been processed.

#### D. GF Eval Service (`tests/features_tests/jira/services/test_gf_eval_service.py` - 12 tests)
- **Product Options Retrieval (`fetch_gf_eval_product_options`):**
  - Fetching Jira issue create metadata for GlobalFoundries evaluation products.
  - Fallback name matching when schema keys differ.
  - Jira API client errors and missing field resilience.
- **GF Eval Ticket Creation (`create_gf_eval_ticket`):**
  - Authorization enforcement for GF evaluation applicants.
  - Background task scheduling for automated Entra ID & FNO provisioning.
  - Fallback handling when Jira integration is disabled.

#### E. Eval License Service (`tests/features_tests/jira/services/test_eval_service.py` - 16 tests)
- **Ticket Lifecycle & Transitions:**
  - Status enrichment with duration calculation.
  - Dynamic transition identification by target status name.
  - Automated ticket closure upon provisioning completion.
- **License Eligibility & Agreement:**
  - Validation of user domain eligibility for evaluation requests.
  - Evaluation agreement verification and retrieval.
- **Request Creation:**
  - Evaluation request submission, form validation, and background provisioning dispatch.

---

### 2. Automation & Enterprise Orchestration (`services/`)

#### A. Trade Compliance Automation (`tests/services/test_eval_license_automation.py` - 22 tests)
- **Key Derivation Helpers:**
  - `_ticket_key_to_site_id` (Standard format `UN_3133` and GF Eval format `GF_EVAL_UN_3133`).
  - `_extract_product_code` (e.g., `Tool (CODE1)` -> `CODE1`).
  - `_extract_real_site_id_groups` (Filtering partner groups vs internal eval groups).
- **JFrog Artifactory Permission Targets (`set_artifactory_permissions`):**
  - Dynamic pattern generation from DynamoDB component file metadata.
  - Path normalization (ARC vs standard directory depth).
  - Unconditional inclusion of `LMD/**` pattern.
  - JFrog API PUT permission target creation.
- **Multi-Scenario Trade Compliance Provisioning:**
  - **Scenario 1 (Brand New User):** Complete creation from scratch (Entra group creation, FNO subaccount setup, JIRA internal comment posting, Entra group membership assignment, user `companyName` update, FNO portal group assignment, and JFrog Cloud app registration).
  - **Scenario 2 (Existing Eval User):** Re-resolving existing Entra group, FNO account verification, JIRA internal comment posting, and cloud app entitlement assignment.
  - **Scenario 3 (Existing SiteID User):** Selecting best SiteID group based on FNO account match, writing custom field SiteID to JIRA ticket, updating user company name, and assigning cloud app registrations.

#### B. Admin Assignments Repository (`tests/services/test_admin_assignments_repo.py` - 14 tests)
- **DynamoDB Operations:**
  - `pk = GROUP#<groupId>` and `sk = ADMIN#<email>` partition management.
  - Secondary index querying (`GSI1: ADMIN#<email>`).
  - Batch deletion and batch put operations during admin assignment updates.
  - Domain policy configuration per group (`get_group_allowed_domains` & `set_group_allowed_domains`).
  - Whole-table assignment dictionary extraction and caching.

#### C. Admin Activity Logs Repository (`tests/services/test_admin_activity_logs_repo.py` - 6 tests)
- Structured logging of admin operations with timestamps and UUIDs.
- Multi-criteria log querying (filtering by `groupId`, `action`, query text search, and pagination via `LastEvaluatedKey`).

#### D. Access Permission Approvals Repository (`tests/services/test_access_permission_approvals_repo.py` - 12 tests)
- Atomic multi-index updates across `GSI1` (Approver group), `GSI2` (Requester email), and `GSI3` (Status).
- Conditional writes and concurrency protection (`ConcurrentUpdateError`).
- Atomic execution claiming (`claim_execution`) to prevent race conditions during Entra provisioning.
- Paginated scan of approved permissions.

---

### 3. API Endpoints (`routes/`)

#### A. Feature Flags (`tests/routes/test_feature_flags_endpoints.py` - 6 tests)
- `GET /api/feature-flags`: Authentication & authorization guards, listing all flags.
- `GET /api/feature-flags/{flag_name}`: Individual flag retrieval.
- `POST /api/feature-flags`: Super admin flag creation.
- `PUT /api/feature-flags/{flag_name}`: Flag state updates.

#### B. Admin Endpoints (`tests/routes/test_admin_endpoints.py` - 20 tests)
- `POST /api/admin/context`: Super admin vs group admin role resolution, rate limiting (429).
- `POST /api/admin/group-admin-assignments`: Full assignment dictionary vs scoped managed groups.
- `POST /api/admin/group-admin-assignments/set`: Super admin assignment updates vs group admin rejection (403).
- `POST /api/admin/activity-logs`: Activity history querying with pagination.
- `POST /api/admin/users-search`: External Entra ID directory search with domain policy scoping.
- `POST /api/admin/group-member-counts`: Group member counting via Graph API.
- `POST /api/admin/groups`: DynamoDB partner groups retrieval with pagination cursor.
- `POST /api/admin/group-members`: Group member listing.
- `POST /api/admin/create-group`: Super admin group creation with allowed domains.
- `POST /api/admin/delete-group`: Deletion permission enforcement.
- `POST /api/admin/add-user-to-group` & `POST /api/admin/remove-user-from-group`: Member addition/removal with audit logging.
- `POST /api/admin/invite-user`: Guest user invitation.
- `POST /api/admin/group-application-status`: Enterprise application status resolution.
- `GET /api/admin/groups/{group_id}/name`: Group display name lookup.
- `POST /api/admin/partner-groups/site-names`: Parallel batch resolution of site names.

---

### 4. Security & Utilities (`utils/`)

#### JWT Token Verification (`tests/utils/test_token_verification.py` - 12 tests)
- `get_jwks_client`: Dynamic JWKS client caching for Microsoft Entra endpoints.
- `verify_id_token`:
  - Token decoding and RS256 signature verification.
  - Issuer validation and tenant ID extraction.
  - Audience checking against configured client IDs.
  - Handling of expired tokens and malformed signatures.
- `verify_access_token`: Access token verification for custom API scopes.
- `extract_user_info`: Claim extraction (`email`, `preferred_username`, `upn`, `unique_name`, `displayName`, `oid`, `tid`).
- `get_user_site_groups_mapping` & `is_mips_site_for_user`: Regex parsing of partner group names to identify MIPS vs Pyrenees platforms.

---

## Conclusion & Verification

All 1,208 test cases now run deterministically and cleanly without relying on live cloud services, fully mocking DynamoDB, AWS SES, Microsoft Graph, and Jira Cloud REST APIs. The code coverage baseline has been significantly raised, fulfilling tasks from `BACKEND_TEST_TASKS.md` with zero test regressions.

