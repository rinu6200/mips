# APINTAKE-49: Implementation Plan
## Collect Customer Information and Compliance Responses for GTC Evaluation Review

**Epic:** Evaluation, Licensing & Product Delivery  
**Feature:** GTC Workflow Improvements - Phase 1  
**Ticket:** APINTAKE-49  
**Date:** 2026-12-01

---

## Executive Summary

This implementation plan outlines the modernization of the evaluation request form to replace the current short compliance questionnaire with a comprehensive, multi-step workflow that collects detailed customer information, organizational details, and trade-compliance responses based on EAR (Export Administration Regulations) rules.

**Key Changes:**
- Replace simple questionnaire with multi-step form wizard
- Add customer information collection (requestor, receiving org, end user)
- Implement IP-geolocation-based questionnaire routing
- Support secondary customer workflow for multi-organization scenarios
- Add section-based navigation with progress tracking
- Implement conditional questions and form validation

---

## Current State Analysis

### Existing Implementation
- **Component:** `CreateEvalTicketClient.tsx` (1376 lines)
- **Current Features:**
  - Basic product selection
  - Summary field
  - License type selection
  - Agreement checkbox
  - Simple compliance questionnaire
  - Jira integration

### Limitations
1. Short, insufficient questionnaire
2. No customer information collection
3. No organization-to-organization mapping
4. No IP geolocation-based routing
5. No secondary customer support
6. No section-based progress tracking
7. Missing Trade Compliance contact fields
8. No conditional question logic

---

## Proposed Solution Architecture

### 1. Multi-Step Form Wizard
Create a 4-step wizard with clear progression:

```
Step 1: Request Details
├─ Evaluation License Product (required)
├─ Summary (required)
└─ License Type

Step 2: Organization Details
├─ Requesting Organization
│  ├─ Legal Name (required)
│  ├─ Address (required)
│  ├─ Country (required)
│  ├─ Website (optional)
│  ├─ Registration Number (optional)
│  └─ Trade Compliance Contact (required)
│
├─ Receiving Organization
│  ├─ Same as Requesting? (checkbox)
│  ├─ Legal Name (required if different)
│  ├─ Address (required if different)
│  ├─ Country (required if different)
│  ├─ Website (optional)
│  └─ Registration Number (optional)
│
└─ Ultimate End User
   ├─ Legal Name (required)
   ├─ Address (required)
   ├─ Country (required)
   ├─ Website (optional)
   └─ Same as Receiving? (checkbox)

Step 3: Compliance Questionnaire
├─ IP Geolocation Lookup (automatic)
├─ Questionnaire Selection (auto-routed based on rules)
└─ Questionnaire Sections (dynamic)
   ├─ General Information
   ├─ End User
   ├─ Intended Use
   ├─ Certifications
   ├─ Ownership & Control
   └─ Additional Information

Step 4: Review & Submit
├─ Summary Review
├─ Document Upload (secondary customers)
└─ Final Submission
```

### 2. Questionnaire Routing Logic

**After successful IP geolocation lookup, apply routing rules:**

```typescript
interface QuestionnaireRoute {
  companyCountry: string;
  ipLocation: string;
  usPersonAnswer?: boolean;
  selectedQuestionnaire: 'us-person-v0.0' | 'full-v4.0';
}

const routingRules = {
  BOTH_US_YES: 'us-person-v0.0',           // Both in US + is US person
  BOTH_US_NO: 'full-v4.0',                 // Both in US + NOT US person
  MIXED_LOCATION: 'full-v4.0',             // Any location outside US
};
```

**Decision Tree:**
```
Is Company Country = US AND IP Location = US?
├─ YES → Ask: "Is your organization a juridical person organized under US laws?"
│        ├─ YES → Use: GF U.S. Person v0.0
│        └─ NO → Use: GF Combined EPCI v4.0
│
└─ NO → Use: GF Combined EPCI v4.0
```

### 3. Component Structure

```
CreateEvalTicketClient.tsx (main orchestrator)
├── FormWizardLayout.tsx (step progression)
│   ├── StepIndicator.tsx
│   ├── ProgressBar.tsx
│   └── NavigationButtons.tsx
│
├── Step1_RequestDetails.tsx
│   ├── ProductSelector.tsx
│   ├── SummaryField.tsx
│   └── LicenseTypeSelector.tsx
│
├── Step2_OrganizationDetails.tsx
│   ├── OrganizationForm.tsx (reusable)
│   │   ├─ LegalNameField.tsx
│   │   ├─ AddressFields.tsx
│   │   ├─ CountrySelector.tsx
│   │   └─ RegistrationField.tsx
│   │
│   ├── TradeComplianceContact.tsx
│   └── SameAsCheckbox.tsx
│
├── Step3_ComplianceQuestionnaire.tsx
│   ├── QuestionnaireSelector.tsx
│   ├── GeolocationLookup.tsx
│   ├── SectionNavigation.tsx
│   ├── QuestionnaireSection.tsx (dynamic)
│   │   ├─ ConditionalQuestion.tsx
│   │   ├─ RadioQuestion.tsx
│   │   ├─ TextQuestion.tsx
│   │   └─ ExplanationField.tsx
│   │
│   └── SecondaryCustomer.tsx
│       ├─ DownloadForm.tsx
│       ├─ UploadForm.tsx
│       └─ Instructions.tsx
│
└── Step4_ReviewAndSubmit.tsx
    ├── SummaryReview.tsx
    ├── DocumentPreview.tsx
    └── SubmitButton.tsx
```

### 4. Data Model

```typescript
interface EvaluationRequest {
  id: string;
  status: 'draft' | 'submitted' | 'approved' | 'rejected';
  createdAt: Date;
  updatedAt: Date;
  
  // Step 1: Request Details
  requestDetails: {
    product: string;
    summary: string;
    licenseType: string;
    estimatedDuration: string;
  };
  
  // Step 2: Organization Details
  organizationDetails: {
    requestingOrganization: Organization;
    receivingOrganization: Organization;
    ultimateEndUser: Organization;
    tradeComplianceContact: Contact;
    parentCompany?: Organization;
    controllingEntity?: Organization;
  };
  
  // Step 3: Compliance
  compliance: {
    ipGeolocation: {
      country: string;
      city: string;
      timestamp: Date;
      status: 'success' | 'failed';
    };
    selectedQuestionnaire: 'us-person-v0.0' | 'full-v4.0';
    questionnaireResponse: {
      [sectionId: string]: {
        [questionId: string]: Answer;
      };
    };
    secondaryCustomerForm?: {
      organizationName: string;
      pdfUrl: string;
      uploadedAt: Date;
    };
  };
  
  // Agreement & Documents
  evaluationAgreement: {
    version: string;
    acceptedAt: Date;
    acceptedBy: string;
  };
  attachments: Attachment[];
}

interface Organization {
  legalName: string;
  address: string;
  city: string;
  state?: string;
  zipCode?: string;
  country: string;
  website?: string;
  registrationNumber?: string;
}

interface Contact {
  name: string;
  title: string;
  email: string;
  phoneNumber: string;
}

interface Answer {
  questionId: string;
  value: string | boolean | string[];
  certificationLevel?: 'certifies' | 'does-not-certify';
  explanation?: string;
}
```

---

## UI/UX Design Comparison

### Design Variants (From Screenshots)

**Variant 1: MIPS ARC Design (Screenshot 4-5)**
- 4-step horizontal progress indicator at top
- Left sidebar with step indicators
- Right main content area
- Orange accent color for active steps
- Clean, card-based layout
- Prominent "Save Draft" and "Continue" buttons

**Variant 2: GlobalFoundries Design (Screenshot 1)**
- Dashboard-style with request list
- Step cards with badges
- Section-based navigation with progress percentage
- Sections on left, content on right
- Multiple LLM-generated variations showing:
  - Customer details with organization mapping
  - Questionnaire selection with EAR rules
  - Secondary customer handling
  - Review/submission confirmation

**Variant 3: Comparative Layouts (Screenshot 2-3)**
- Three-step vs four-step progression variations
- Different organization detail layouts
- Sidebar vs tabbed navigation
- Summary sidebar vs inline progress

### Recommended Approach
**Adopt hybrid design combining:**
- MIPS ARC design language (branding, colors, typography)
- GlobalFoundries functional flow (questionnaire sections, secondary customer)
- 4-step horizontal progress + left sidebar for context
- Responsive layout (desktop-first, mobile-considerate)

---

## Implementation Phases

### Phase 1: Core Infrastructure (Weeks 1-2)
**Objectives:**
- Create wizard framework
- Implement data model
- Set up form state management
- Build reusable organization form component

**Tasks:**
- [ ] Create `FormWizardLayout` component with step progression
- [ ] Design and implement `EvaluationRequest` data model
- [ ] Build `OrganizationForm` reusable component
- [ ] Implement draft saving/loading with local storage fallback
- [ ] Create form validation utilities

**Dependencies:**
- Existing UI component library
- Form state management (React hooks or state library)

**Acceptance Criteria:**
- All 4 steps navigable with Back/Continue buttons
- Form state persists in draft storage
- Data model covers all required fields

---

### Phase 2: Steps 1 & 2 Implementation (Weeks 2-3)
**Objectives:**
- Implement Request Details and Organization Details steps
- Add validation for required fields
- Support "Same as" organization reuse

**Tasks:**
- [ ] Build `Step1_RequestDetails` component
- [ ] Build `Step2_OrganizationDetails` component with:
  - Requesting Organization section
  - Receiving Organization section (with same-as toggle)
  - Ultimate End User section (with same-as toggle)
  - Trade Compliance Contact section
- [ ] Add field-level validation
- [ ] Implement form submission handlers
- [ ] Add error messages and guidance text

**Testing:**
- Verify "Same as Requesting Organization" checkbox works
- Validate required field enforcement
- Test navigation between steps

**Acceptance Criteria:**
- AC2: Shared customer details and Trade Compliance contact required
- AC3: Secondary-customer requests identify receiving organization
- AC5: Saving and resuming incomplete request preserves work

---

### Phase 3: IP Geolocation & Questionnaire Routing (Weeks 3-4)
**Objectives:**
- Implement IP geolocation lookup
- Build questionnaire selection logic
- Create dynamic questionnaire renderer

**Tasks:**
- [ ] Integrate IP geolocation service (MaxMind, IP2Location, or internal)
- [ ] Implement routing logic based on:
  - Organization country (from org details)
  - IP location
  - U.S. Person question (if applicable)
- [ ] Download questionnaire templates from GTC:
  - GF U.S. Person v0.0
  - GF Combined EPCI v4.0
- [ ] Build `QuestionnaireSelector` component
- [ ] Create `SectionNavigation` component
- [ ] Implement dynamic question renderer supporting:
  - Text questions with character limits
  - Radio/checkbox selections
  - Conditional follow-ups
  - Explanation fields (for "Does not certify")
- [ ] Build `ConditionalQuestion` logic for follow-ups

**API Endpoints Needed:**
```typescript
POST /api/evaluation/geolocation-lookup
  Input: { organizationCountry: string }
  Output: { country: string, city: string, timestamp, status }

GET /api/evaluation/questionnaires/:id
  Input: { type: 'us-person-v0.0' | 'full-v4.0' }
  Output: { sections: Section[], questions: Question[] }

POST /api/evaluation/validate-questionnaire
  Input: { questionnaireId, answers }
  Output: { valid: boolean, errors: ValidationError[] }
```

**Testing:**
- Test routing logic for all three scenarios
- Verify conditional questions show/hide correctly
- Validate required fields in questionnaire

**Acceptance Criteria:**
- AC2: EAR routing rules correctly applied
- AC5: Section navigation reflects customer's answers
- AC6: Missing responses prevent submission with clear prompts

---

### Phase 4: Secondary Customer Support (Weeks 4-5)
**Objectives:**
- Implement secondary customer workflow
- Add PDF download/upload functionality

**Tasks:**
- [ ] Build `SecondaryCustomer` component with:
  - Instructions for receiving organization
  - PDF download link
  - Upload form for completed questionnaire
  - File validation (PDF, max 10MB)
- [ ] Create template PDF download endpoint
- [ ] Implement file upload and storage
- [ ] Add receiving organization details validation
- [ ] Build upload confirmation UI

**API Endpoints Needed:**
```typescript
GET /api/evaluation/questionnaire-template/:type
  Output: PDF binary (or presigned S3 URL)

POST /api/evaluation/upload-secondary-questionnaire
  Input: { requestId, file, organizationName }
  Output: { fileId, uploadedAt, status }
```

**Testing:**
- Test PDF download functionality
- Verify file validation (type, size)
- Test upload confirmation

**Acceptance Criteria:**
- AC4: Secondary-customer requests identify receiving organization
- AC4: Completed PDF upload without proxy answers
- AC8: First delivery without electronic signing

---

### Phase 5: Review & Submission (Weeks 5-6)
**Objectives:**
- Implement final review step
- Add submission validation
- Create confirmation workflow

**Tasks:**
- [ ] Build `Step4_ReviewAndSubmit` component showing:
  - Product & license summary
  - Organization details
  - Selected questionnaire
  - All questionnaire responses
  - Attached documents
- [ ] Implement comprehensive validation:
  - All required fields filled
  - Geolocation successful (or allow retry)
  - Valid questionnaire responses
  - Agreement acceptance
- [ ] Create submission handler
- [ ] Build success confirmation
- [ ] Add error handling with retry logic

**API Endpoints Needed:**
```typescript
POST /api/evaluation/submit
  Input: { EvaluationRequest }
  Output: { requestId, referenceNumber, confirmationUrl }

GET /api/evaluation/:id/details
  Output: { complete EvaluationRequest }
```

**Testing:**
- Validate submission blocking for missing fields
- Test geolocation failure handling (preserve draft, offer retry)
- Verify confirmation email sent

**Acceptance Criteria:**
- AC1: Replacement questionnaires used instead of short form
- AC6: Missing responses/documents prevent submission
- AC7: GTC can review complete request in Eval Details
- AC8: No electronic signing required (first delivery)

---

### Phase 6: Integration & Refinement (Weeks 6-7)
**Objectives:**
- Integrate with Jira/Atlas
- Add GTC review capabilities
- Performance optimization
- UAT and bug fixes

**Tasks:**
- [ ] Integrate submission with Jira Service Desk
- [ ] Build Eval Details view for GTC reviewers:
  - Display all customer info
  - Show questionnaire responses
  - Display supporting documents
  - Provide "Request Corrections" workflow
  - Support resubmission tracking
- [ ] Add DPL screening integration (keep separate from questionnaire)
- [ ] Optimize form performance (lazy loading, pagination)
- [ ] Add analytics/tracking for abandonment
- [ ] UAT with GTC team
- [ ] Bug fixes and refinements

**Testing:**
- End-to-end workflow testing
- GTC review workflow testing
- Performance testing with large forms
- UAT feedback incorporation

**Acceptance Criteria:**
- AC7: GTC reviewers can request corrections and review resubmissions
- AC5: Section navigation and progress properly tracked
- Full acceptance criteria coverage verified

---

## Technical Specifications

### Frontend Architecture

**State Management:**
```typescript
// Use React Context + useReducer for form state
interface FormState {
  currentStep: number;
  steps: StepState[];
  draftId: string;
  isDirty: boolean;
  validationErrors: ValidationError[];
}

interface StepState {
  id: string;
  completed: boolean;
  data: any;
  validationErrors: ValidationError[];
}
```

**Persistence Strategy:**
1. Auto-save to IndexedDB after each field change (debounced 2s)
2. Submit draft state to backend on step completion
3. Recovery: Load from backend on page reload

**Questionnaire Engine:**
```typescript
interface Question {
  id: string;
  type: 'text' | 'radio' | 'checkbox' | 'textarea';
  text: string;
  required: boolean;
  characterLimit?: number;
  options?: { value: string; label: string }[];
  conditional?: {
    dependsOn: string;
    value: any;
    questions: Question[];
  };
  explanationRequired?: boolean;
}

interface Section {
  id: string;
  title: string;
  description: string;
  completionPercentage: number;
  questions: Question[];
}
```

### Backend Requirements

**New API Endpoints:**
1. `POST /api/evaluation/create` - Initialize draft
2. `POST /api/evaluation/:id/save-draft` - Auto-save progress
3. `GET /api/evaluation/:id` - Load draft
4. `POST /api/evaluation/:id/submit` - Submit for review
5. `POST /api/evaluation/geolocation-lookup` - IP lookup
6. `GET /api/evaluation/questionnaires/:type` - Get questionnaire template
7. `POST /api/evaluation/:id/upload-secondary` - Upload secondary form
8. `GET /api/evaluation/:id/details` (GTC only) - Eval Details view
9. `POST /api/evaluation/:id/request-correction` (GTC only) - Request fixes
10. `POST /api/evaluation/:id/resubmit` - Customer resubmit

**Database Schema Changes:**
- Extend `evaluation_requests` table with organization, compliance fields
- Add `evaluation_questionnaire_responses` table
- Add `evaluation_attachments` table for PDFs
- Add `evaluation_audit_log` for GTC review tracking

### Security Considerations

1. **Data Protection:**
   - All PII fields encrypted at rest
   - HTTPS required for all endpoints
   - CSRF tokens on form submission

2. **Access Control:**
   - Customers can only view/edit their own requests
   - GTC reviewers have read-only access
   - Admin endpoints for system operations

3. **Document Handling:**
   - Validate PDF MIME type and structure
   - Scan uploaded files for malware
   - Restrict file size (max 10MB)
   - Store in secure S3 bucket with encryption

4. **Compliance:**
   - Log all GTC reviewer access (audit trail)
   - Track request modifications and resubmissions
   - Support export for compliance reporting

---

## Testing Strategy

### Unit Tests
- Form validation logic
- Routing decision logic
- State management reducers
- Utility functions (address formatting, etc.)

### Integration Tests
- Form state persistence
- API endpoint integration
- Questionnaire rendering
- File upload/download

### E2E Tests
- Complete happy path workflow (US Person + Full EPCI)
- Secondary customer workflow
- Draft save/restore workflow
- GTC review workflow
- Error handling and retry paths

### UAT Checklist
- [ ] Form captures all required information
- [ ] Questionnaire routing correct for all scenarios
- [ ] Secondary customer workflow functional
- [ ] GTC reviewers can review and request changes
- [ ] Performance acceptable with large forms
- [ ] Mobile responsiveness adequate
- [ ] Error messages clear and actionable

---

## Success Metrics

**User Experience:**
- Form completion rate > 85%
- Average completion time < 15 minutes (excluding uploads)
- Abandonment rate < 5%
- Customer satisfaction score > 4.0/5.0

**System Performance:**
- Page load time < 2 seconds
- Form responsiveness < 100ms per interaction
- 99.9% uptime for submission endpoint

**Business Metrics:**
- Reduced GTC review cycle time by 30%
- Reduced compliance rejection rate by 20%
- 100% of new requests use new form (Phase 1 target)

---

## Risk Assessment & Mitigation

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|-----------|
| IP Geolocation service unreliable | High | Medium | Implement fallback to manual selection, cache results |
| Secondary customer compliance issues | High | Low | Provide clear instructions, PDF template validation |
| Form complexity overwhelming users | Medium | Medium | Progressive disclosure, inline help, wizard guidance |
| Jira integration delays | Medium | Medium | Build with feature flags, mock Jira initially |
| Performance with large questionnaires | Medium | Low | Lazy load sections, paginate questions, optimize rendering |
| Data loss on client disconnect | High | Low | Aggressive auto-save, server-side timeout recovery |

---

## Dependencies & Prerequisites

### External Services
- IP Geolocation API (MaxMind, IP2Location)
- Jira Service Desk (existing)
- Document storage (S3 or similar)

### Internal Dependencies
- UI Component Library (verify all needed components exist)
- Authentication service (existing useUserSession)
- Form utilities library (validate existing approach)

### Browser Support
- Chrome, Firefox, Safari, Edge (latest 2 versions)
- Mobile: iOS Safari, Chrome Android

---

## Deployment Strategy

### Phase Rollout
1. **Private Alpha** (Week 7-8): Internal team testing
2. **Closed Beta** (Week 8-9): Select customers (10% of traffic)
3. **Full Release** (Week 9): 100% of evaluation requests

### Feature Flags
```typescript
const flags = {
  'eval-new-form-enabled': false,
  'eval-questionnaire-routing': false,
  'eval-secondary-customer': false,
  'eval-gtc-review': false,
};
```

### Fallback Plan
- Keep old form accessible via feature flag
- Gradual traffic migration
- 2-week rollback window
- Monitor error rates and performance

---

## Documentation Requirements

1. **User Documentation**
   - Step-by-step form guide
   - FAQ for common questions
   - Video tutorial
   - Contact support information

2. **GTC Reviewer Documentation**
   - Eval Details view guide
   - Questionnaire interpretation
   - Correction request workflow
   - Approval process

3. **Developer Documentation**
   - Component API reference
   - Questionnaire format specification
   - API endpoint documentation
   - Database schema changes

4. **Support Documentation**
   - Troubleshooting guide
   - Common issues and solutions
   - Admin procedures for data cleanup

---

## Timeline Summary

| Phase | Duration | Weeks | Key Deliverables |
|-------|----------|-------|------------------|
| Planning & Setup | 1 week | 1 | Architecture docs, component specs |
| Core Infrastructure | 2 weeks | 1-2 | Wizard framework, data model |
| Steps 1 & 2 | 2 weeks | 2-3 | Request & organization forms |
| Questionnaire Engine | 2 weeks | 3-4 | Routing, rendering, validation |
| Secondary Customer | 2 weeks | 4-5 | PDF workflow |
| Review & Submission | 2 weeks | 5-6 | Final step, submission logic |
| Integration & UAT | 2 weeks | 6-7 | GTC integration, testing |
| Deployment | 2 weeks | 7-9 | Rollout, monitoring, support |
| **Total** | **~7-9 weeks** | | **Full production deployment** |

---

## Appendices

### A. Questionnaire Template Locations
- GF U.S. Person (Company or Organization) Attestation v0.0 - [From GTC]
- GF Combined EPCI and Attestation Template v4.0 - [From GTC]

### B. EAR Compliance Rules
- Both US: Ask juridical person question → route v0.0 (yes) or v4.0 (no)
- Mixed: Always use v4.0
- Reference: Export Administration Regulations (EAR)

### C. UI Component Requirements Checklist
- [ ] Stepper/Progress indicator
- [ ] Form components (Input, Select, Textarea, Radio, Checkbox)
- [ ] Multi-step form wizard
- [ ] File upload component
- [ ] Table/List component (for review step)
- [ ] Modal dialogs
- [ ] Tooltip/Help icons
- [ ] Toast notifications
- [ ] Validation error display

### D. Field Validation Rules

**Organization Fields:**
- Legal Name: Required, max 255 chars
- Address: Required, max 255 chars
- City: Required, max 100 chars
- State: Optional, max 100 chars
- Zip Code: Optional, pattern validation by country
- Country: Required, ISO 3166-1 format
- Website: Optional, URL format validation
- Registration Number: Optional, max 50 chars

**Trade Compliance Contact:**
- Name: Required, max 100 chars
- Title: Required, max 100 chars
- Phone: Required, international format
- Email: Required, valid email format

**Request Details:**
- Product: Required
- Summary: Required, 10-255 chars
- Estimated Duration: Required

---

## Sign-Off

**Prepared by:** Development Team  
**Date:** 2026-12-01  
**Status:** Ready for Implementation  
**Next Step:** Kickoff meeting with stakeholders

---

*This implementation plan is based on APINTAKE-49.pdf requirements, UX samples, and current component analysis. It provides a comprehensive roadmap for modernizing the evaluation request workflow.*
