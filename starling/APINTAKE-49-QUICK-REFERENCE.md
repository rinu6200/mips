# APINTAKE-49: Quick Reference Guide

## Project Overview

**Objective:** Replace the current short evaluation request form with a comprehensive multi-step workflow that collects detailed customer information and trade-compliance responses for GTC evaluation review.

**Scope:** 
- 4-step wizard form (Request Details → Organization Details → Compliance Questionnaire → Review & Submit)
- IP geolocation-based questionnaire routing (US-Person v0.0 or Full v4.0)
- Secondary customer support (multi-organization scenarios)
- GTC reviewer capabilities in Eval Details view
- No electronic signing required (Phase 1)

**Timeline:** 7-9 weeks across 6 phases
**Team:** Development + GTC subject matter experts

---

## Key Requirements (from APINTAKE-49.pdf)

### 1. Customer Information Collection
- **Requestor:** Name, contact details, organization type
- **Requesting Organization:** Legal name, address, country, website, registration
- **Receiving Organization:** Same as above (may differ from requesting)
- **Ultimate End User:** Same as above (actual product user)
- **Trade Compliance Contact:** Name, title, phone, email (REQUIRED)
- **Parent Company/Controlling Entity:** As required by questionnaire

### 2. EAR-Based Questionnaire Routing

**Decision Logic:**
```
IF (Company Country = US) AND (IP Location = US) THEN
  ASK: "Is your organization a juridical person organized under US laws?"
  IF (Answer = YES) → Use: GF U.S. Person v0.0
  IF (Answer = NO)  → Use: GF Combined EPCI v4.0
ELSE
  Use: GF Combined EPCI v4.0
```

### 3. Form Features
- Section-based navigation with progress tracking
- Conditional follow-up questions (triggered by customer answers)
- "Does not certify" option requires explanation field
- Save incomplete requests and resume later
- Support for external secondary-customer PDF completion
- DPL screening remains separate from questionnaire selection

### 4. Submission Requirements
- All applicable questionnaire responses required
- Shared customer details and Trade Compliance contact mandatory
- Successful IP geolocation (or allow manual override with retry)
- Supporting documents uploaded for secondary customers
- Must NOT preselect any questionnaire answers

---

## Design Recommendation

### **Hybrid Approach: MIPS ARC Branding + GlobalFoundries Functional Flow**

**Visual Elements:**
- MIPS ARC logo, colors (#fa8951 orange), dark theme
- 4-step horizontal progress bar at top
- Left sidebar for context/step info
- Responsive design (mobile-first consideration)

**Key UX Patterns:**
1. **Organization Details:** 3-column layout (Requesting/Receiving/EndUser) with "Same as" toggles
2. **Questionnaire:** Left sidebar with sections, right pane with questions
3. **Secondary Customer:** 3-step visual flow (Download → Complete → Upload)
4. **Validation:** Inline field errors + section warnings + submission blocking
5. **Progress:** Percentage complete at section and step level

**Form Flow:**
```
Step 1: Request Details (Product, Summary, License Type)
   ↓
Step 2: Organization Details (3 orgs + trade contact)
   ↓
Step 3: Compliance Questionnaire (IP lookup + routing + sections)
   ├─ Optional: Secondary Customer PDF workflow
   ↓
Step 4: Review & Submit (Summary, agreement, confirmation)
```

---

## Component Architecture

### New Components to Build

**Main Orchestrator:**
- `CreateEvalTicketClient.tsx` (refactor existing)

**Wizard Framework:**
- `FormWizardLayout` - Multi-step container
- `StepIndicator` - Progress bar
- `NavigationButtons` - Back/Save/Continue

**Step Components:**
- `Step1_RequestDetails` - Product/summary/license
- `Step2_OrganizationDetails` - 3 organizations + contact
- `Step3_ComplianceQuestionnaire` - Sections + questions + secondary
- `Step4_ReviewAndSubmit` - Final review + agreement

**Reusable Components:**
- `OrganizationForm` - For requesting/receiving/end-user (DRY)
- `TradeComplianceContactForm` - Contact info
- `SectionNavigation` - Tab-like section switcher
- `DynamicQuestionRenderer` - Render any question type
- `ConditionalQuestion` - Follow-up questions
- `FileUploadForm` - For secondary customer PDF

---

## Implementation Phases

| Phase | Duration | Focus | Key Deliverables |
|-------|----------|-------|------------------|
| 1 | 2 wks | Core Infrastructure | Wizard framework, data model, state mgmt |
| 2 | 2 wks | Steps 1 & 2 | Request + Organization forms, validation |
| 3 | 2 wks | Questionnaire Engine | IP lookup, routing logic, section rendering |
| 4 | 2 wks | Secondary Customer | PDF download, upload, file handling |
| 5 | 2 wks | Review & Submission | Final step, validation, submission |
| 6 | 2 wks | Integration & UAT | GTC integration, testing, refinements |

**Total:** ~7-9 weeks to production

---

## API Endpoints Required

### Form Management
- `POST /api/evaluation/create` - Initialize draft
- `POST /api/evaluation/{id}/save-draft` - Auto-save progress
- `GET /api/evaluation/{id}` - Load draft
- `POST /api/evaluation/{id}/submit` - Final submission

### Questionnaire Engine
- `POST /api/evaluation/geolocation-lookup` - IP geolocation
- `GET /api/evaluation/questionnaires/{type}` - Get questionnaire
- `POST /api/evaluation/validate-questionnaire` - Validate responses

### File Handling
- `GET /api/evaluation/questionnaire-template/{type}` - Download PDF
- `POST /api/evaluation/{id}/upload-secondary-questionnaire` - Upload PDF

### GTC Review
- `GET /api/evaluation/{id}/details` - Eval Details view (GTC only)
- `POST /api/evaluation/{id}/request-correction` - Request fixes
- `POST /api/evaluation/{id}/resubmit` - Customer resubmit

---

## Database Changes

### New Tables
1. `evaluation_requests` - Main form data (with JSON for nested objects)
2. `evaluation_questionnaire_responses` - Question answers
3. `evaluation_attachments` - Uploaded PDFs
4. `evaluation_audit_log` - GTC review tracking
5. `evaluation_drafts` - Auto-save snapshots (30-day TTL)

### Key Fields
```
evaluation_requests:
├─ id, reference_number, status
├─ requesting_org, receiving_org, end_user_org (JSON)
├─ trade_compliance_contact (JSON)
├─ questionnaire_type, questionnaire_responses (JSON)
├─ geolocation_country, geolocation_city
├─ has_secondary_customer, secondary_pdf_id
├─ agreement_accepted_at, created_at, submitted_at
└─ created_by (FK to users)
```

---

## Testing Strategy

### Unit Tests
- Validation rules (required fields, formats)
- Routing logic (EAR decision tree)
- State reducer
- Utility functions

### Integration Tests  
- Form state persistence
- API integration
- Questionnaire rendering
- File upload/download

### E2E Tests
- Happy path: Create request end-to-end
- Alternative path: Secondary customer workflow
- Error scenarios: Geolocation failure, file validation
- GTC workflow: Review and request corrections

### UAT Checklist
- [ ] All form fields capture correctly
- [ ] "Same as" toggles work for all organizations
- [ ] Questionnaire routing works for all 3 scenarios
- [ ] Secondary customer PDF workflow functional
- [ ] GTC reviewers can see all data in Eval Details
- [ ] Form responsive on mobile/tablet/desktop
- [ ] Error messages clear and actionable
- [ ] Save/restore workflow preserves all data

---

## Acceptance Criteria Mapping

| AC # | Description | Phase | Status |
|------|-------------|-------|--------|
| AC1 | Use replacement questionnaires, retain shared details | 2-5 | 📋 |
| AC2 | EAR routing rules correctly applied | 3 | 📋 |
| AC3 | Shared customer details + Trade Compliance contact required | 2-3 | 📋 |
| AC4 | Secondary customer identifies receiving org, no proxy answers | 4 | 📋 |
| AC5 | Section navigation reflects answers, save/resume works | 3-5 | 📋 |
| AC6 | Missing responses prevent submission, clear prompts | 5 | 📋 |
| AC7 | GTC can review complete request, request corrections | 6 | 📋 |
| AC8 | No electronic signing required (Phase 1) | All | ✅ |

---

## Success Metrics

**User Metrics:**
- Form completion rate > 85%
- Average time to complete < 15 minutes (excluding uploads)
- Mobile completion rate > 50%
- Abandonment rate < 5%

**Business Metrics:**
- 100% of new requests use new form
- GTC review cycle time reduced 30%
- Compliance rejection rate reduced 20%
- Customer satisfaction > 4.0/5.0

**Technical Metrics:**
- Page load time < 2 seconds
- Form interaction latency < 100ms
- 99.9% uptime
- Error rate < 0.5%

---

## Risk Mitigation

| Risk | Impact | Mitigation |
|------|--------|-----------|
| IP Geolocation unreliable | High | Fallback to manual selection, cache results |
| File upload issues | Medium | Validate MIME type, size, scan for malware |
| Form complexity | Medium | Progressive disclosure, inline help, tooltips |
| Mobile responsiveness | Medium | Responsive design, testing on actual devices |
| Data loss | High | Aggressive auto-save, server-side timeout recovery |

---

## Security Checklist

- [ ] All PII fields encrypted at rest
- [ ] HTTPS required for all endpoints
- [ ] CSRF tokens on form submission
- [ ] File upload validation (type, size, structure)
- [ ] Malware scanning on uploaded PDFs
- [ ] Row-level security (users see own requests only)
- [ ] GTC role-based access to review endpoints
- [ ] Audit log for all GTC actions
- [ ] Data retention policy aligned with compliance

---

## Glossary

| Term | Definition |
|------|-----------|
| **EAR** | Export Administration Regulations - US export control rules |
| **GTC** | Global Trade Compliance reviewer (internal team) |
| **DPL** | Denied Parties List screening (separate process) |
| **IP Geolocation** | Country lookup based on user's IP address |
| **Secondary Customer** | Receiving organization (different from requestor) |
| **Trade Compliance Contact** | Org's designated compliance officer for the request |
| **U.S. Person** | Org incorporated under US laws or with foreign branches |
| **Questionnaire** | Trade compliance questions form (1 of 2 templates) |

---

## Documents Generated

This implementation plan includes **three comprehensive documents:**

1. **APINTAKE-49-IMPLEMENTATION-PLAN.md** (24KB)
   - Complete project plan with phases, tasks, acceptance criteria
   - Covers all 6 implementation phases with specific deliverables
   - Risk assessment and timeline
   - **Use for:** Project management, sprint planning, stakeholder communication

2. **APINTAKE-49-TECHNICAL-ARCHITECTURE.md** (21KB)
   - Component hierarchy and structure
   - Form state management architecture
   - Complete API specifications
   - Database schema changes
   - Security implementation, performance optimization
   - **Use for:** Technical planning, code review, developer onboarding

3. **APINTAKE-49-DESIGN-ANALYSIS.md** (16KB)
   - Analysis of 3 design variants from screenshots
   - Hybrid design recommendation with mockups
   - Component specifications, responsive breakpoints
   - Accessibility (WCAG 2.1 AA), color palette, typography
   - **Use for:** UI/UX development, design system alignment

---

## Next Steps

1. **Review & Approval** (1 day)
   - Stakeholder review of this plan
   - Requirement clarification if needed

2. **Detailed Design** (3-5 days)
   - Create mockups/prototypes
   - Finalize component APIs
   - Design questionnaire templates

3. **Sprint Planning** (1 day)
   - Break phases into 2-week sprints
   - Assign team members
   - Set up dev environment

4. **Phase 1 Kick-off** (Week 1)
   - Establish project structure
   - Set up CI/CD pipelines
   - Begin wizard framework

---

## Questions & Clarifications Needed

Before starting Phase 1, clarify:

1. **Questionnaire Templates:** Confirm exact location/format of:
   - GF U.S. Person v0.0 questionnaire
   - GF Combined EPCI v4.0 questionnaire

2. **IP Geolocation Service:** 
   - Use existing service or integrate new one?
   - MaxMind, IP2Location, or internal solution?

3. **GTC Workflow:**
   - How should "request correction" feedback be delivered?
   - What's the resubmission approval flow?

4. **File Storage:**
   - S3 bucket ready for PDF uploads?
   - Encryption/retention policy in place?

5. **Deployment:**
   - Target release date?
   - Rollout strategy (phased or all-at-once)?

---

**Document Version:** 1.0  
**Created:** 2026-12-01  
**Status:** Ready for Implementation  
**Next Review:** After stakeholder approval

---

*For questions about this plan, refer to the full implementation plan or contact the development team.*
