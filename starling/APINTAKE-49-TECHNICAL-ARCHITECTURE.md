# APINTAKE-49: Technical Architecture Details

## Component Hierarchy Diagram

```
CreateEvalTicketClient (Main Orchestrator)
│
├─ FormWizardLayout
│  ├─ StepIndicator
│  ├─ ProgressBar
│  ├─ StepContent (dynamic)
│  └─ NavigationButtons
│      ├─ BackButton
│      ├─ SaveDraftButton
│      └─ ContinueButton
│
├─ STEP 1: RequestDetails
│  │
│  ├─ ProductSelector
│  │  └─ Select component
│  │
│  ├─ SummaryField
│  │  └─ Textarea with char counter (0/255)
│  │
│  └─ LicenseTypeSelector
│     └─ Conditional based on product
│
├─ STEP 2: OrganizationDetails
│  │
│  ├─ OrganizationForm (Requesting)
│  │  ├─ LegalNameField
│  │  ├─ AddressField
│  │  ├─ CityField
│  │  ├─ StateField
│  │  ├─ ZipCodeField
│  │  ├─ CountrySelector
│  │  ├─ WebsiteField
│  │  └─ RegistrationNumberField
│  │
│  ├─ SameAsCheckbox (Requesting → Receiving)
│  │
│  ├─ OrganizationForm (Receiving)
│  │  └─ [Same fields as above, conditionally shown]
│  │
│  ├─ SameAsCheckbox (Receiving → EndUser)
│  │
│  ├─ OrganizationForm (Ultimate End User)
│  │  └─ [Same fields as above, conditionally shown]
│  │
│  ├─ TradeComplianceContactForm
│  │  ├─ NameField
│  │  ├─ TitleField
│  │  ├─ PhoneNumberInput
│  │  └─ EmailField
│  │
│  └─ ParentCompanyForm (Conditional)
│     └─ [Based on selected questionnaire]
│
├─ STEP 3: ComplianceQuestionnaire
│  │
│  ├─ GeolocationStatus
│  │  └─ Show: Country, City, Timestamp, Retry option
│  │
│  ├─ QuestionnaireSelector
│  │  ├─ Display selected questionnaire name
│  │  └─ Show reason for selection
│  │
│  ├─ SectionNavigation (Left sidebar)
│  │  ├─ Section tabs with completion %
│  │  └─ Visual indicators for status (complete/in-progress/incomplete)
│  │
│  ├─ QuestionnaireContent (Right pane)
│  │  │
│  │  ├─ DynamicQuestionRenderer
│  │  │  │
│  │  │  ├─ QuestionHeader
│  │  │  │  ├─ Question text
│  │  │  │  └─ Required indicator
│  │  │  │
│  │  │  ├─ QuestionBody (varies by type)
│  │  │  │  ├─ TextInput (for text type)
│  │  │  │  ├─ RadioGroup (for single select)
│  │  │  │  ├─ CheckboxGroup (for multi select)
│  │  │  │  └─ TextArea (for long text)
│  │  │  │
│  │  │  ├─ ConditionalQuestion (if triggered)
│  │  │  │  └─ [Nested question based on answer]
│  │  │  │
│  │  │  └─ ExplanationField (if "Does not certify")
│  │  │     └─ TextArea for explanation
│  │  │
│  │  └─ ProgressBar (Section completion)
│  │
│  └─ SecondaryCustomer (Conditional)
│     ├─ Selector: "Will another org receive items?"
│     │
│     ├─ SecondaryCustomerWorkflow (if YES)
│     │  ├─ StepIndicator (Download → Complete → Upload)
│     │  │
│     │  ├─ Step1: DownloadForm
│     │  │  ├─ Instructions
│     │  │  ├─ DownloadButton (questionnaire PDF)
│     │  │  └─ Email field for receiving org
│     │  │
│     │  ├─ Step2: CompleteForm
│     │  │  └─ Instructions (they complete externally)
│     │  │
│     │  └─ Step3: UploadForm
│     │     ├─ Instructions
│     │     ├─ OrganizationName field
│     │     ├─ FileUploadDropzone (PDF, max 10MB)
│     │     └─ UploadProgress
│     │
│     └─ OrganizationName field (receiving org details)
│
└─ STEP 4: ReviewAndSubmit
   │
   ├─ ReviewSummary
   │  ├─ ProductLicenseSummary
   │  │  ├─ Product name
   │  │  ├─ License type
   │  │  └─ [Edit button]
   │  │
   │  ├─ OrganizationSummary
   │  │  ├─ Requesting org details
   │  │  ├─ Receiving org details
   │  │  ├─ End user details
   │  │  ├─ Trade compliance contact
   │  │  └─ [Edit button]
   │  │
   │  ├─ QuestionnaireSummary
   │  │  ├─ Selected questionnaire
   │  │  ├─ All sections with responses
   │  │  └─ [Edit button]
   │  │
   │  ├─ AttachmentsSummary
   │  │  └─ List of uploaded documents
   │  │
   │  └─ AgreementConfirmation
   │     ├─ Agreement version
   │     └─ Acceptance timestamp
   │
   ├─ SubmitConditions
   │  └─ Validation checks before submit
   │
   ├─ SubmitError (if validation fails)
   │  └─ List of blocking issues
   │
   └─ SubmitActions
      ├─ BackButton
      ├─ SaveDraftButton
      └─ SubmitButton (orange, prominent)
```

---

## Form State Management Architecture

```typescript
// Root state shape
interface FormState {
  currentStep: 'step1' | 'step2' | 'step3' | 'step4';
  draftId: string | null;
  lastSaved: Date | null;
  isDirty: boolean;
  validationErrors: ValidationError[];
  
  // Step 1
  requestDetails: {
    product: string;
    summary: string;
    licenseType: string;
  };
  
  // Step 2
  organizations: {
    requesting: Organization;
    receiving: Organization;
    endUser: Organization;
    sameAsRequesting: boolean;      // Receiving = Requesting
    endUserSameAsReceiving: boolean; // EndUser = Receiving
  };
  
  tradeComplianceContact: Contact;
  
  // Step 3
  questionnaire: {
    ipGeolocation: {
      country: string;
      city: string;
      timestamp: Date;
      status: 'pending' | 'success' | 'failed';
      error?: string;
    };
    selectedType: 'us-person-v0.0' | 'full-v4.0' | null;
    responses: {
      [sectionId: string]: {
        [questionId: string]: {
          value: string | boolean | string[];
          certifies?: boolean;
          explanation?: string;
        };
      };
    };
  };
  
  secondaryCustomer: {
    hasSecondaryCustomer: boolean;
    organizationName?: string;
    uploadedFile?: {
      fileId: string;
      fileName: string;
      uploadedAt: Date;
    };
  };
  
  // Agreement
  agreement: {
    version: string;
    accepted: boolean;
    acceptedAt?: Date;
  };
}

// State actions
type FormAction =
  | { type: 'SET_STEP'; step: FormState['currentStep'] }
  | { type: 'SET_REQUEST_DETAILS'; data: Partial<FormState['requestDetails']> }
  | { type: 'SET_ORGANIZATION'; org: 'requesting' | 'receiving' | 'endUser'; data: Organization }
  | { type: 'SET_SAME_ORG'; flag: 'requesting' | 'receiving' }
  | { type: 'SET_TRADE_CONTACT'; data: Contact }
  | { type: 'SET_GEOLOCATION'; data: FormState['questionnaire']['ipGeolocation'] }
  | { type: 'SET_QUESTIONNAIRE_TYPE'; type: 'us-person-v0.0' | 'full-v4.0' }
  | { type: 'SET_QUESTION_RESPONSE'; sectionId: string; questionId: string; value: any }
  | { type: 'SET_SECONDARY_CUSTOMER'; data: Partial<FormState['secondaryCustomer']> }
  | { type: 'SET_AGREEMENT_ACCEPTED'; value: boolean }
  | { type: 'SET_DRAFT_ID'; id: string }
  | { type: 'MARK_DIRTY' }
  | { type: 'MARK_CLEAN' }
  | { type: 'SET_VALIDATION_ERRORS'; errors: ValidationError[] }
  | { type: 'RESET_FORM' };
```

---

## API Contract Specifications

### 1. Create/Initialize Draft

```typescript
// POST /api/evaluation/create
Request {
  product: string;
  summary: string;
}

Response {
  draftId: string;
  createdAt: ISO8601;
  status: 'draft';
}
```

### 2. Auto-Save Draft Progress

```typescript
// POST /api/evaluation/{draftId}/save-draft
Request {
  step: number;
  data: FormState;
  timestamp: ISO8601;
}

Response {
  draftId: string;
  lastSaved: ISO8601;
  saved: true;
}

Error {
  status: 500;
  message: string;
  code: 'SAVE_FAILED' | 'DRAFT_NOT_FOUND';
}
```

### 3. Load Draft

```typescript
// GET /api/evaluation/{draftId}
Response {
  draftId: string;
  createdAt: ISO8601;
  lastSaved: ISO8601;
  currentStep: number;
  data: FormState;
  status: 'draft';
}

Error {
  status: 404 | 500;
  message: string;
  code: 'DRAFT_NOT_FOUND' | 'LOAD_FAILED';
}
```

### 4. IP Geolocation Lookup

```typescript
// POST /api/evaluation/geolocation-lookup
Request {
  organizationCountry: string;
  userIp?: string; // Optional, server can use request IP
}

Response {
  country: string;      // ISO code
  city: string;
  latitude: number;
  longitude: number;
  timestamp: ISO8601;
  status: 'success';
}

Error {
  status: 400 | 500;
  message: string;
  code: 'GEOLOCATION_FAILED' | 'INVALID_COUNTRY';
  status: 'failed';
}
```

### 5. Get Questionnaire Routes

```typescript
// GET /api/evaluation/questionnaire-route
Query {
  companyCountry: string;    // ISO code
  ipCountry: string;         // ISO code
  usPersonAnswer?: boolean;  // If both US
}

Response {
  recommendedType: 'us-person-v0.0' | 'full-v4.0';
  reason: string;
  reasoning: {
    companyCountry: string;
    ipCountry: string;
    usPersonQuestion: boolean;
    usPersonAnswer?: boolean;
  };
}
```

### 6. Get Questionnaire Template

```typescript
// GET /api/evaluation/questionnaires/{type}
Params {
  type: 'us-person-v0.0' | 'full-v4.0';
}

Response {
  type: string;
  version: string;
  sections: Section[];
  questions: Question[];  // Flattened for reference
  estimatedTime: number;  // minutes
}

interface Section {
  id: string;
  title: string;
  description: string;
  questions: Question[];
}

interface Question {
  id: string;
  text: string;
  type: 'text' | 'radio' | 'checkbox' | 'textarea';
  required: boolean;
  characterLimit?: number;
  options?: Option[];
  conditional?: {
    dependsOn: string;        // Question ID
    value: any;               // Trigger value
    questions: Question[];    // Follow-up questions
  };
  explanationRequired?: boolean;
  explanationFor?: 'does-not-certify' | 'other';
}

interface Option {
  value: string;
  label: string;
}
```

### 7. Submit Evaluation Request

```typescript
// POST /api/evaluation/{draftId}/submit
Request {
  confirmAgreement: boolean;
  confirmAccuracy: boolean;
}

Response {
  requestId: string;
  referenceNumber: string;
  status: 'submitted';
  submittedAt: ISO8601;
  nextSteps: string;
  confirmationEmailSent: boolean;
}

Error {
  status: 400 | 422;
  message: string;
  code: 'VALIDATION_FAILED' | 'MISSING_FIELDS' | 'GEOLOCATION_FAILED';
  validationErrors: {
    field: string;
    message: string;
  }[];
}
```

### 8. Upload Secondary Customer Questionnaire

```typescript
// POST /api/evaluation/{draftId}/upload-secondary-questionnaire
Multipart {
  file: File;                    // PDF only
  organizationName: string;      // Receiving org name
  organizationCountry: string;   // ISO code
}

Response {
  fileId: string;
  fileName: string;
  fileSize: number;
  uploadedAt: ISO8601;
  status: 'uploaded';
}

Error {
  status: 400 | 413;
  message: string;
  code: 'INVALID_FILE_TYPE' | 'FILE_TOO_LARGE' | 'UPLOAD_FAILED';
}
```

### 9. GTC Review: Get Eval Details

```typescript
// GET /api/evaluation/{requestId}/details
// Requires: role === 'gtc_reviewer'

Response {
  requestId: string;
  referenceNumber: string;
  status: 'submitted' | 'in_review' | 'approved' | 'rejected';
  submittedAt: ISO8601;
  
  requestDetails: {
    product: string;
    summary: string;
    licenseType: string;
  };
  
  organizations: {
    requesting: Organization;
    receiving: Organization;
    endUser: Organization;
  };
  
  tradeComplianceContact: Contact;
  
  questionnaire: {
    type: 'us-person-v0.0' | 'full-v4.0';
    responses: QuestionnaireResponse[];
  };
  
  attachments: Attachment[];
  
  auditLog: AuditEntry[];
}

interface AuditEntry {
  timestamp: ISO8601;
  action: string;
  actedBy: string;
  details: any;
}
```

### 10. GTC Review: Request Corrections

```typescript
// POST /api/evaluation/{requestId}/request-correction
// Requires: role === 'gtc_reviewer'

Request {
  correctionRequest: {
    sections: string[];  // e.g., ['organizations', 'questionnaire.section2']
    message: string;
    priority: 'high' | 'normal';
  };
}

Response {
  requestId: string;
  status: 'correction_requested';
  correctionId: string;
  requestedAt: ISO8601;
  notificationSent: boolean;
}
```

---

## Database Schema Changes

### New Tables

```sql
CREATE TABLE evaluation_requests (
  id UUID PRIMARY KEY,
  reference_number VARCHAR(20) UNIQUE,
  created_by VARCHAR(255),
  created_at TIMESTAMP,
  updated_at TIMESTAMP,
  submitted_at TIMESTAMP,
  status ENUM('draft', 'submitted', 'in_review', 'approved', 'rejected'),
  
  -- Step 1
  product_id VARCHAR(100),
  summary TEXT,
  license_type VARCHAR(50),
  
  -- Step 2 (JSON for flexibility)
  requesting_org JSON,
  receiving_org JSON,
  end_user_org JSON,
  trade_compliance_contact JSON,
  
  -- Step 3
  questionnaire_type VARCHAR(50),
  geolocation_country VARCHAR(2),
  geolocation_city VARCHAR(100),
  geolocation_timestamp TIMESTAMP,
  
  -- Flags
  has_secondary_customer BOOLEAN,
  agreement_accepted_at TIMESTAMP,
  
  -- Audit
  deletion_requested_at TIMESTAMP,
  
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE evaluation_questionnaire_responses (
  id UUID PRIMARY KEY,
  request_id UUID,
  section_id VARCHAR(100),
  question_id VARCHAR(100),
  answer_value TEXT,
  answer_type VARCHAR(50),  -- 'text', 'boolean', 'array'
  certifies BOOLEAN,        -- For yes/no questions
  explanation TEXT,         -- For "does not certify"
  created_at TIMESTAMP,
  updated_at TIMESTAMP,
  
  FOREIGN KEY (request_id) REFERENCES evaluation_requests(id),
  UNIQUE (request_id, section_id, question_id)
);

CREATE TABLE evaluation_attachments (
  id UUID PRIMARY KEY,
  request_id UUID,
  file_name VARCHAR(255),
  file_size INT,
  file_type VARCHAR(50),
  s3_key VARCHAR(500),
  upload_type ENUM('secondary_questionnaire', 'supporting_doc'),
  uploaded_by VARCHAR(255),
  uploaded_at TIMESTAMP,
  
  FOREIGN KEY (request_id) REFERENCES evaluation_requests(id)
);

CREATE TABLE evaluation_audit_log (
  id UUID PRIMARY KEY,
  request_id UUID,
  action VARCHAR(100),
  acted_by VARCHAR(255),
  acted_at TIMESTAMP,
  details JSON,
  
  FOREIGN KEY (request_id) REFERENCES evaluation_requests(id)
);

CREATE TABLE evaluation_drafts (
  id UUID PRIMARY KEY,
  created_by VARCHAR(255),
  form_state JSON,       -- Complete FormState object
  current_step INT,
  created_at TIMESTAMP,
  updated_at TIMESTAMP,
  expires_at TIMESTAMP,  -- Auto-delete after 30 days
  
  FOREIGN KEY (created_by) REFERENCES users(id)
);
```

---

## Security Implementation Details

### Input Validation Rules

```typescript
const validationRules = {
  // Organizations
  legalName: {
    required: true,
    minLength: 2,
    maxLength: 255,
    pattern: /^[a-zA-Z0-9\s\-.,&'()]+$/,
  },
  address: {
    required: true,
    minLength: 5,
    maxLength: 255,
  },
  country: {
    required: true,
    pattern: /^[A-Z]{2}$/, // ISO 3166-1 alpha-2
  },
  website: {
    required: false,
    pattern: /^https?:\/\/.+/,
  },
  
  // Contact
  name: {
    required: true,
    minLength: 2,
    maxLength: 100,
  },
  email: {
    required: true,
    pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  },
  phone: {
    required: true,
    pattern: /^\+?[1-9]\d{1,14}$/, // E.164 format
  },
  
  // Form
  summary: {
    required: true,
    minLength: 10,
    maxLength: 255,
  },
};
```

### File Upload Security

```typescript
const fileValidationConfig = {
  allowedMimeTypes: ['application/pdf'],
  allowedExtensions: ['.pdf'],
  maxFileSize: 10 * 1024 * 1024,  // 10MB
  scanForMalware: true,
  quarantinePeriod: 24 * 60 * 60,  // 24 hours
  storageLocation: 'private-s3-bucket-with-encryption',
  enableVersioning: true,
  enableAccessLogging: true,
};
```

---

## Performance Optimization Strategies

### Frontend Optimization

1. **Code Splitting:**
   - Separate step components (lazy load on demand)
   - Questionnaire renderer bundle
   - Secondary customer workflow

2. **State Optimization:**
   - Only store visible section questions in state
   - Lazy load subsequent sections
   - Pagination for large questionnaires (50+ questions)

3. **Rendering:**
   - Memoize stable components (MemoizedQuestion, MemoizedSection)
   - Virtual scrolling for long question lists
   - Debounce auto-save (500ms)

4. **Caching:**
   - Cache questionnaire templates in localStorage
   - Cache country lists (ISO 3166)
   - Browser cache headers for static assets

### Backend Optimization

1. **Database:**
   - Index on `created_by`, `status`, `created_at`
   - Composite index on `(request_id, section_id, question_id)`
   - Archive old drafts (>30 days) to cold storage

2. **API:**
   - Response compression (gzip)
   - Pagination for list endpoints
   - ETag caching for questionnaire templates

3. **Search:**
   - Full-text search on organization names
   - Autocomplete for countries, products

---

## Error Handling Patterns

### Client-Side Error Handling

```typescript
interface ValidationError {
  field: string;
  message: string;
  code: 'REQUIRED' | 'INVALID_FORMAT' | 'TOO_LONG' | 'CUSTOM';
  suggestion?: string;
}

// Specific error types
class GeolocationError extends Error {
  code: 'NETWORK_ERROR' | 'INVALID_IP' | 'TIMEOUT';
  retryable: boolean;
}

class SubmissionError extends Error {
  code: 'VALIDATION_FAILED' | 'SERVER_ERROR' | 'NETWORK_ERROR';
  fieldErrors?: ValidationError[];
  retryable: boolean;
}

// Error recovery
const handleError = async (error: Error) => {
  if (error instanceof GeolocationError && error.retryable) {
    // Show retry button
  } else if (error instanceof SubmissionError && error.fieldErrors) {
    // Highlight failed fields
    // Auto-scroll to first error
  } else {
    // Show generic error message
    // Offer contact support link
  }
};
```

### Server-Side Error Logging

```typescript
interface ErrorLog {
  timestamp: ISO8601;
  userId: string;
  requestId: string;
  errorCode: string;
  errorMessage: string;
  stackTrace: string;
  context: {
    step: number;
    lastAction: string;
    formState?: Partial<FormState>;
  };
  severity: 'info' | 'warning' | 'error' | 'critical';
}
```

---

## Testing Matrix

### Unit Tests (Jest)
- Validation logic
- Routing decision engine
- State reducer
- Utility functions

### Integration Tests (Testing Library)
- Form navigation flow
- Auto-save persistence
- Questionnaire rendering
- File upload

### E2E Tests (Cypress/Playwright)
- Complete happy path
- Secondary customer workflow
- Draft recovery
- GTC review workflow
- Error scenarios

### Performance Tests (Lighthouse/WebPageTest)
- Form load time < 2s
- Interaction latency < 100ms
- Core Web Vitals compliance

---

## Monitoring & Observability

### Key Metrics

```typescript
const metrics = {
  // User funnel
  'eval.form.started': Counter,
  'eval.form.step_completed': Counter,
  'eval.form.submitted': Counter,
  'eval.form.abandoned': Counter,
  
  // Performance
  'eval.form.load_time_ms': Histogram,
  'eval.geolocation.lookup_time_ms': Histogram,
  'eval.file_upload_size_bytes': Histogram,
  
  // Errors
  'eval.geolocation.failed': Counter,
  'eval.submission.failed': Counter,
  'eval.validation.error': Counter,
  
  // Business
  'eval.secondary_customer_rate': Gauge,
  'eval.us_person_route_rate': Gauge,
  'eval.average_completion_time_min': Gauge,
};
```

### Logs

```typescript
// Structured logging
logger.info('evaluation_request_started', {
  draftId: draft.id,
  userId: user.id,
  product: product,
  timestamp: new Date().toISOString(),
});

logger.info('geolocation_lookup_successful', {
  draftId: draft.id,
  country: result.country,
  city: result.city,
  duration_ms: endTime - startTime,
});

logger.error('submission_failed', {
  draftId: draft.id,
  errors: validationErrors,
  timestamp: new Date().toISOString(),
}, error);
```

---

## Deployment Checklist

- [ ] Database migrations approved and tested
- [ ] API endpoints deployed and tested
- [ ] Frontend components built and minified
- [ ] Feature flags configured
- [ ] Authentication/authorization verified
- [ ] File upload storage configured
- [ ] Email templates ready
- [ ] Error monitoring configured
- [ ] Analytics events firing
- [ ] Load testing passed (100 concurrent users)
- [ ] Security audit completed
- [ ] Accessibility audit (WCAG 2.1 AA)
- [ ] Mobile responsiveness verified
- [ ] Browser compatibility tested
- [ ] Documentation published
- [ ] Support team trained
- [ ] Monitoring dashboards set up

---

*End of Technical Architecture Document*
