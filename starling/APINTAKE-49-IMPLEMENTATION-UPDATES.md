# APINTAKE-49: Implementation Plan Updates
## Based on Actual Questionnaire Template Review

**Date:** 2026-12-01  
**Status:** CRITICAL UPDATES FOR PHASE 3

---

## Summary of Changes

The original implementation plan was based on estimated questionnaire complexity. After reviewing the **actual GF/MIPS questionnaire templates**, the following updates are required:

### Template Names Confirmed ✅
- **v0.0 (Correct):** GF U.S. Person (Company or Organization) Attestation v0.0
- **v2.0 (Updated):** New Atlas Portal Questionnaire_v2.0 (FP) - NOT "GF Combined EPCI v4.0"
  - Stands for "Full Product" variant

---

## Key Impact Areas

### 1. Question Complexity (⚠️ HIGHER THAN ESTIMATED)

| Metric | Original Estimate | Actual | Change |
|--------|-------------------|--------|--------|
| v0.0 Fields | ~35 questions | 60 fields | +71% |
| v2.0 Fields | ~40 questions | 95 fields | +138% |
| Conditional Questions | 5-10 | 18+ | Significantly more |
| Certification Checkpoints | 4 | 11 total (5+6) | +175% |

**Impact:** Phase 3 timeline needs adjustment from 2 weeks to 2.5-3 weeks

### 2. v0.0 Actual Structure (38 Unique Questions)

**New Fields Beyond Initial Estimate:**
- Preparer details (Full name, email, phone) - 3 fields
- Parent Company/Controlling Entity details - 6 fields
- Integrator organization details - 2 fields
- Consignees complete list (required, not optional)
- 5 Explicit Certification Checkpoints with explanation text areas
- Post-shipment verification agreement (new section)
- Detailed government entity check
- Detailed USML/ECCN classification requirement

**Key Finding:** v0.0 is MUCH more detailed than initially described in the PDF. It requires complete organizational hierarchy (parent companies, controlling entities) and detailed military/defense classification.

### 3. v2.0 Actual Structure (72 Unique Questions) ⚠️ SIGNIFICANT

**New Sections NOT in v0.0:**

**A. Restricted Activities Questionnaire (Section I - 8 yes/no questions)**
- Specific yes/no checks for:
  - Nuclear weapons design/fabrication
  - Nuclear facilities (4 specific types)
  - Missiles/UAVs with specific capabilities (≥500 kg, ≥300 km range)
  - Chemical/biological weapons
  - Military/defense/intelligence involvement
- If "Yes" to military involvement → 3 follow-up text fields required

**B. Advanced-Node IC Section (Section IV-B - Complex 3-part)**
1. Main Certification: "Does NOT produce advanced-node ICs in restricted countries"
2. If "Does Not Certify" (meaning customer DOES produce):
   - Which IC types? (Logic, NAND, DRAM checkboxes)
   - Full legal names/addresses of all parties involved
   - Facility name and address
   - How the subject item will be used
3. IC Manufacturing Restriction: Fabs must meet ECCN 3A090 performance criteria

**C. Supercomputer Section (Section V - Conditional)**
1. Main Certification: "Does NOT use in supercomputer design/dev/production in restricted countries"
2. If "Does Not Certify":
   - Full legal names/addresses of parties involved
   - How subject item will be used
   - Which restricted country

**D. Additional Requestor Information**
- First name, last name, email, phone (not in v0.0)
- Operating System field (new)
- License start date (new, in addition to duration)
- Host ID (new)
- Local language translations of organization names (3 fields)

**Key Finding:** v2.0 is SIGNIFICANTLY more complex, with 72 questions vs 38 in v0.0 (89% more questions). The advanced-node IC and supercomputer sections add substantial complexity with multiple conditional branches.

### 4. Routing Logic (CONFIRMED)

The routing decision happens BEFORE questionnaire display:

```
Collect: Organization Country (from Step 2) + IP Geolocation (from API call)

ROUTE:
├─ IF Company Country = US AND IP Country = US:
│  └─ ASK: "Is your organization a juridical person organized under US laws?"
│     ├─ YES → v0.0 (US Person)
│     └─ NO → v2.0 (Full/EPCI)
│
└─ ELSE (Company ≠ US OR IP ≠ US):
   └─ v2.0 (Full/EPCI)
```

**Critical:** The routing question ("Is your organization a juridical person...") is asked DURING Step 3 questionnaire display, not before. This means:
- Display skeleton of Step 3 with geolocation + routing question first
- Once answered, load full questionnaire (v0.0 or v2.0)

---

## Phase 3 Revised Timeline

### Original Estimate: 2 weeks
### REVISED Estimate: 2.5-3 weeks

**Week 1: Questionnaire Framework & v0.0 Template**
- Day 1-2: Parse templates, build question rendering engine
- Day 3-4: Create form state management for all 60 v0.0 fields
- Day 5: Implement v0.0 all sections + validation

**Week 2: v2.0 Template (Part 1) & Routing**
- Day 1-2: Routing logic + IP geolocation integration
- Day 3-4: v2.0 Sections I-III (Restricted Activities + General Business)
- Day 5: Conditional logic for Section I

**Week 2.5-3: v2.0 Template (Part 2) & Integration**
- Day 1: Advanced-Node IC section with 3-part conditional logic
- Day 2: Supercomputer section with conditional logic
- Day 3: Integration testing for all conditional flows
- Day 4-5: Validation testing + edge cases + mobile responsive

### Key Risk: Advanced-Node IC & Supercomputer Sections
These sections have complex 3-5 level deep conditional branches:
```
Main Certification
  ├─ IF "Certify" → Done
  └─ IF "Does Not Certify" → Show 3-5 follow-ups
      ├─ Follow-up 1: Type selection (checkboxes)
      ├─ Follow-up 2: Parties list (textarea)
      ├─ Follow-up 3: Facility details (text fields)
      ├─ Follow-up 4: Usage description (textarea)
      └─ Follow-up 5: Country selection (dropdown)
```

---

## Component Architecture Updates

### New Conditional Question Types Needed

Beyond initial plan, add these components:

```typescript
// Certification Checkpoint - Certify / Does Not Certify + Explanation
<CertificationCheckpoint
  question="Subject Item will NOT be used for restricted end uses..."
  onCertify={...}
  onExplanation={...}
  required
/>

// Conditional Question Group - Nested questions shown conditionally
<ConditionalQuestionGroup
  parentQuestion="Does your company produce advanced-node ICs?"
  triggerValue="Does Not Certify"
  questions={[...]}  // 4-5 follow-up questions
/>

// Country Restricted List - Multi-select with predefined lists
<CountryRestrictedList
  label="Restricted countries for IC production"
  countries={[China, Russia, Iran, N. Korea, ...]}
  multiSelect
/>

// Regulation Reference - Expandable sections for CFR references
<RegulationReference
  citation="15 C.F.R. § 744"
  expandable
  content="Restricted end uses include..."
/>

// Narrative Question with Counter - Long-form text with min/max
<NarrativeQuestion
  label="Describe specific end-use in detail"
  minChars={200}
  maxChars={5000}
  counter
/>
```

### Question Rendering Engine

Need flexible question renderer to handle:

```typescript
type Question = {
  id: string;
  section: string;
  type: 'yes_no' | 'checkbox' | 'radio' | 'text' | 'textarea' | 
        'certification' | 'country_list' | 'date' | 'number';
  question: string;
  description?: string;
  options?: Option[];
  required: boolean;
  minLength?: number;
  maxLength?: number;
  conditional?: {
    parentId: string;
    triggerValue: string | string[];
  };
  followups?: Question[];  // Nested conditional questions
  referenceLink?: {
    citation: string;
    url: string;
  };
};
```

---

## Validation Rules - UPDATED

### v0.0 Critical Fields (Must Not Be Empty)
1. Organization legal name
2. Organization address
3. Business nature description (≥100 chars)
4. End-use specific description (≥200 chars)
5. Ultimate end-user organization
6. All 5 certification checkpoints addressed (Certify OR explanation)
7. FDP Rule acknowledged
8. Licensing obligations certified
9. PSV agreement acknowledged
10. Authorized representative signature

**New Validation:** Parent Company and Controlling Entity fields MUST be filled if applicable (not optional)

### v2.0 Critical Fields (Must Not Be Empty)
All v0.0 rules, PLUS:

1. Requestor personal details (first name, last name, email, phone)
2. Each Section I question (8 yes/no questions) - MUST have answer
3. If "Yes" to any Section I question → explanation required
4. Military involvement (Q8) If "Yes" → 3 follow-ups required
5. Advanced-Node IC certification addressed:
   - If "Certify" → Done
   - If "Does Not Certify" → All 4 follow-ups required
6. IC Manufacturing certification addressed with explanation
7. Supercomputer certification addressed:
   - If "Certify" → Done
   - If "Does Not Certify" → All 3 follow-ups required
8. All 6 certification checkpoints addressed
9. Authorized representative signature

**Blocking Logic:** Form cannot be submitted if any critical field or conditional chain incomplete

---

## Testing Strategy Updates

### Test Cases to Add (Conditional Flows)

#### v0.0 Tests (20+ test cases)
- Space applications conditional path
- Different USML/ECCN classifications
- Government funding scenarios
- Each certification option (Certify vs Does Not Certify + explanation)

#### v2.0 Tests (40+ test cases)
- Each Section I scenario (8 yes/no × explanations)
- Military involvement follow-ups
- Advanced-Node IC scenarios (Certify vs each IC type combination)
- Supercomputer scenarios (Certify vs each restricted country)
- All conditional combinations
- Mobile responsive rendering of large forms

#### Routing Tests (10+ test cases)
- US Org + US IP + Yes to US Person → v0.0
- US Org + US IP + No to US Person → v2.0
- Non-US Org + US IP → v2.0
- US Org + Non-US IP → v2.0
- Geolocation failure scenarios
- IP address edge cases

---

## Database Schema Updates

### New Question Response Table

```sql
CREATE TABLE evaluation_questionnaire_responses (
  id UUID PRIMARY KEY,
  evaluation_request_id UUID NOT NULL,
  question_id VARCHAR(100),  -- e.g., "CERT1-RestrictedEndUse"
  section VARCHAR(50),       -- "Section I", "Section IV-B", etc.
  question_text TEXT,
  answer_type VARCHAR(20),   -- "yes_no", "text", "certification", etc.
  answer_value TEXT,         -- JSON for complex answers
  explanation_text TEXT,     -- For "Does Not Certify" explanations
  conditional_parent_id VARCHAR(100),
  conditional_trigger_value TEXT,
  created_at TIMESTAMP,
  updated_at TIMESTAMP,
  
  FOREIGN KEY (evaluation_request_id) REFERENCES evaluation_requests(id)
);

CREATE TABLE evaluation_questionnaire_routing (
  id UUID PRIMARY KEY,
  evaluation_request_id UUID NOT NULL UNIQUE,
  organization_country VARCHAR(50),
  ip_geolocation_country VARCHAR(50),
  us_person_question_asked BOOLEAN DEFAULT FALSE,
  us_person_response VARCHAR(10),  -- "Yes", "No", NULL
  selected_template VARCHAR(20),   -- "v0.0", "v2.0"
  routing_decision_at TIMESTAMP,
  
  FOREIGN KEY (evaluation_request_id) REFERENCES evaluation_requests(id)
);
```

---

## API Updates

### IP Geolocation Service Integration

```
POST /api/evaluation/geolocation-lookup
├─ Input: IP address (auto-detect from request)
├─ Output: {
│   ip: "203.0.113.42",
│   country: "China",
│   country_code: "CN",
│   city: "Beijing",
│   latitude: 39.9042,
│   longitude: 116.4074,
│   accuracy: "high"
│ }
└─ Error Handling: 
    - Fallback to manual country selection if lookup fails
    - Log failures for debugging
    - Cache results for 24 hours
```

### Questionnaire Template API

```
GET /api/evaluation/questionnaire-template/{version}
├─ Input: version ("v0.0" or "v2.0")
├─ Output: {
│   version: "v0.0",
│   sections: [...],
│   questions: [
│     {
│       id: "Q1-Business",
│       section: "Section I",
│       type: "textarea",
│       question: "Describe nature of company's business...",
│       required: true,
│       minChars: 100,
│       conditional: null
│     },
│     ...
│   ]
│ }
└─ Caching: Cache templates server-side (rarely change)
```

### Routing Decision API

```
POST /api/evaluation/determine-questionnaire-template
├─ Input: {
│   organization_country: "US",
│   ip_geolocation_country: "US",
│   us_person_response: "Yes" | "No" | null
│ }
├─ Output: {
│   template_version: "v0.0" | "v2.0",
│   routing_logic: "US Person",
│   should_ask_us_person_question: boolean
│ }
└─ Note: This determines whether to show v0.0 or v2.0 template
```

---

## Risk Assessment (Updated)

| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|-----------|
| Advanced-Node IC logic complexity | High | High | Break into separate component, write unit tests first |
| Supercomputer conditional paths | High | Medium | Use feature flags during development |
| Form performance with 95 fields | Medium | Medium | Lazy-load sections, pagination if needed |
| Mobile responsiveness | Medium | Medium | Test early, use responsive components |
| Conditional validation edge cases | High | High | Comprehensive test matrix, edge case focus |
| Secondary customer PDF workflow | Medium | Medium | Separate from questionnaire logic |
| Geolocation service reliability | Medium | Medium | Fallback to manual selection |

---

## Questions for GTC Team (Before Phase 3 Starts)

1. **v2.0 Naming:** Is "New Atlas Portal Questionnaire_v2.0 (FP)" the official name? Should we store version as "v2.0" or full name?

2. **Advanced-Node IC:** When customer "Does Not Certify," does that BLOCK submission or just flag for GTC review?

3. **Supercomputer:** Similar question - does "Does Not Certify" require GTC approval before submission?

4. **Restricted Activities:** If customer answers "Yes" to military/defense/intelligence involvement, do they need GTC pre-approval?

5. **Country Lists:** 
   - Are the 28 restricted countries static or do they change with OFAC updates?
   - Should we plan for versioning of these lists?

6. **Requestor Details (v2.0):** Should requestor email/phone match a known user or can be external?

7. **Local Language Fields:** For non-English organizations, should we provide translation tools or expect customers to provide translations?

8. **Secondary Customer v2.0:** When secondary customer uses external PDF, do they receive v0.0 or v2.0?

---

## Revised Implementation Timeline

### Phase 1 (Week 1-2): Core Infrastructure [UNCHANGED]
- Wizard framework
- Data model
- State management

### Phase 2 (Week 2-3): Steps 1 & 2 [UNCHANGED]
- Request details
- Organization details

### **Phase 3 (Week 3-5): Questionnaire Engine [EXPANDED from 2 to 2.5-3 weeks]**
- **Week 3:** Routing logic + v0.0 template + framework
- **Week 4:** v2.0 template (Part 1) + conditional logic
- **Week 4.5-5:** v2.0 advanced sections + integration testing

### Phase 4 (Week 5-6): Secondary Customer PDF Workflow [UNCHANGED]

### Phase 5 (Week 6-7): Review & Submission [UNCHANGED]

### Phase 6 (Week 7-9): GTC Integration & UAT [UNCHANGED]

**Total Timeline: 7-9 weeks still achievable, with Phase 3 extended by 0.5-1 week**

---

## Success Metrics (Updated)

✅ **Questionnaire Rendering:**
- [ ] 100% of v0.0 fields render correctly
- [ ] 100% of v2.0 fields render correctly
- [ ] All conditional questions show/hide correctly
- [ ] No validation errors on clean data

✅ **Conditional Logic:**
- [ ] Space applications conditional path: 3 test scenarios
- [ ] Advanced-Node IC conditional: 5 test scenarios (each IC type)
- [ ] Supercomputer conditional: 3 test scenarios
- [ ] Military involvement conditional: 2 test scenarios

✅ **Routing:**
- [ ] 4 different routing paths tested
- [ ] IP geolocation fallback tested
- [ ] Manual country selection tested

✅ **Mobile:**
- [ ] Form usable on mobile (< 480px)
- [ ] Long textareas scrollable
- [ ] All checkboxes/radios accessible

---

## Documents Provided

This update supersedes/supplements the original implementation plan. Refer to:

1. **APINTAKE-49-QUESTIONNAIRE-ANALYSIS.md** - Detailed template comparison
2. **APINTAKE-49-QUESTION-INVENTORY.md** - Complete question catalog
3. **APINTAKE-49-IMPLEMENTATION-PLAN.md** - Original plan (Phase 3 timeline updated)

---

**Document Version:** 2.0  
**Status:** READY FOR PHASE 3 KICKOFF  
**Next Step:** Schedule GTC team Q&A before development begins
