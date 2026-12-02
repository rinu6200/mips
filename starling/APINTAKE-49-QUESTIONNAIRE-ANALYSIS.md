# APINTAKE-49: Questionnaire Template Analysis

**Document Status:** Finalized with Actual Templates  
**Created:** 2026-12-01  
**Templates Reviewed:**
1. GF U.S. Person (Company or Organization) Attestation v0.0
2. New Atlas Portal Questionnaire v2.0 (FP) - Full/EPCI

---

## Executive Summary

Two distinct questionnaire templates have been validated against the original implementation plan:

| Aspect | Status |
|--------|--------|
| **Template Names** | ✅ Confirmed: v0.0 (US Person) + v2.0 (Full/EPCI) |
| **Routing Logic** | ✅ Validated - EAR rules apply correctly |
| **Question Count** | 🔄 Higher than initially estimated (~40-50 per template) |
| **Complexity** | ⚠️ Significantly more complex than anticipated |
| **Secondary Customer Support** | ✅ Both templates designed for external completion |

---

## Template Comparison

### GF U.S. Person v0.0 (For US-Based Organizations)

**When to Use:**
- Organization incorporated under US laws
- IP geolocation: US
- AND answer "Yes" to: "Is your organization a juridical person organized under US laws?"

**Key Sections:**
1. **Header & Basics** (Pre-filled from Step 2)
   - Evaluation License Request #
   - Product/Material Name & ID
   - License Type, Duration, Quantity
   - Company Legal Name, Address, Website, Registration #

2. **Section I: General Company Questions**
   - Describe nature of business & customer types
   - Specific end-use of MIPS items (detailed narrative)
   
3. **Section II: Military/Defense Classifications**
   - Buyer/Purchaser organization details
   - End use: Commercial / Dual Use / Military / Space (checkboxes)
   - Program/Mission description
   - Government funding/sponsorship question
   - USML/ECCN classification questions
   - Integrator organization details
   - Consignees list (all parties receiving items)
   - End item platform description
   - Ultimate end-user organization details
   - Government entity ownership question

4. **Section III: Space Applications (Conditional)**
   - Launch vehicle/missile incorporation
   - Function on space platform
   - Space program purpose
   - Launch provider, date, vehicle type

5. **Section IV: Restricted End-Uses Certifications** (3 Checkpoint Questions)
   - **Cert 1:** Will NOT be used for restricted end uses (15 C.F.R. § 744)
     - Requires explicit certification or explanation
   - **Cert 2:** Will NOT go to Entity List, DPL, OFAC SDN, Military End Users, or sanctions targets
     - Requires explicit certification or explanation
   - **Cert 3:** Will NOT be supplied to embargoed regions (Belarus, Cuba, Iran, N. Korea, Russia, Syria, Ukraine regions)
     - Requires explicit certification or explanation

6. **Section V: Foreign Direct Product (FDP) Rule Acknowledgment**
   - Acknowledges MIPS facilities subject to FDP Rule (15 C.F.R. § 734.9)
   - Certify or explain non-compliance
   - Required

7. **Section VI: Licensing, Due Diligence & Notification**
   - Responsibility for obtaining US/foreign government authorizations
   - Conduct due diligence, prevent diversion
   - Notify MIPS if information changes (globaltrade@globalfoundries.com)
   - Certify or explain non-compliance

8. **Section VII: Post-Shipment Verification Agreement**
   - Allow GF MIPS to perform on-site PSV within 6-9 months
   - Certify or explain non-compliance

9. **Section VIII: Certification of Authority, Accuracy, Completeness**
   - Authorized representative signature block
   - Full legal company name, phone, email, signature, date

---

### New Atlas Portal Questionnaire v2.0 (For Non-US or Non-US-Person Organizations)

**When to Use:**
- Non-US company OR
- Non-US IP geolocation OR
- Answer "No" to: "Is your organization a juridical person organized under US laws?"

**Key Sections:**

1. **Header & Basics** (Pre-filled from Step 2)
   - Evaluation License Request #
   - Product/Material Name & ID
   - Operating System, License Duration, Start Date, Host ID
   - License Quantity, License Type, License Use
   - Requestor details (First Name, Last Name, Email, Phone)
   - Requesting Organization (English name, local name, address, country, website, registration #)
   - Using Organization (if different) - same details as requesting
   - Ultimate End User - same details

2. **Section I: Restricted Activities Questionnaire (YES/NO with Details)**
   - **A. Nuclear Weapons Program**
     - Design, dev, fab, testing of nuclear weapons/explosives
     - Facilities: Irradiated material processing, heavy water production, isotope separation, reactor fuel fabrication
   
   - **B. Missile/Rocket Systems & UAVs**
     - Design, dev, production, operation, maintenance, repair of:
       - Ballistic missiles, space launch vehicles, sounding rockets
       - Unmanned air vehicles (cruise missiles, target drones, reconnaissance)
       - Capability threshold: ≥500 kg payload at ≥300 km range
   
   - **C. Chemical & Biological Weapons**
     - Design, dev, production, stockpiling, use
   
   - **D. Military, Defense, Intelligence Activities**
     - Any business involving military/defense/military-intelligence products, applications, customers, end users
     - If "Yes," describe activities, products/services, customers, business units involved

3. **Section II: Company Business & End-Use (Same as v0.0)**
   - Describe business nature and customer types
   - Specific end-use narrative (detailed)

4. **Section III: Military/Defense Classifications (Similar to v0.0)**
   - Buyer organization
   - End use types (Commercial/Dual Use/Military/Space)
   - Program/Mission
   - Government funding/sponsorship
   - USML/ECCN classification
   - Integrator details
   - Consignees list
   - End item platform
   - Ultimate end-user
   - Government entity ownership
   - **ADDITIONAL:** Rocket systems/UAV usage (with range capability question)
   - Space application details

5. **Section IV: Advanced Node Production Restrictions** (Complex 3-Part Certification)
   - **Cert 1 - General Restricted End-Uses**
     - Similar to v0.0 but includes advanced-node IC restrictions
   
   - **Cert 2 - Advanced-Node IC Production (Detailed)**
     - "Does not produce advanced-node ICs at facility" AND
     - Subject Item will not be used for dev/production of advanced-node ICs destined to restricted countries:
       - China (PRC including HK/Macau), Afghanistan, Belarus, Burma, CAR, DRC, Cuba, Eritrea, Haiti, Iran, Iraq, N. Korea, Lebanon, Libya, Nicaragua, Russia, Somalia, S. Sudan, Sudan, Syria, Venezuela, Zimbabwe
     - Advanced-node IC definitions: Logic (16/14nm or non-planar), NAND (128+ layers), DRAM (cell area <0.0026µm², density >0.20 GB/mm², or >3000 TSVs)
     - If "Does not certify," must answer:
       - Which advanced-node IC types will be produced?
       - Full legal names, addresses, roles of parties involved in dev/production
       - Name and address of production facility
       - How Subject Item will be used in dev/production

   - **Cert 3 - IC Manufacturing Restrictions**
     - Item will not be used at fab in restricted countries
     - Fabs must meet ECCN 3A090 integrated circuit performance thresholds
     - If "Does not certify," must explain

6. **Section V: Supercomputer Restrictions** (Detailed Conditional)
   - Subject Item will NOT be:
     - Used in design/dev/production/operation/maintenance/repair of supercomputer in restricted countries
     - Incorporated into/used in dev/production of supercomputer components in restricted countries
   - Definition: Computing system ≥100 DP or ≥200 SP petaflops within 41,600 ft³ envelope
   - Restricted countries: China (PRC), Afghanistan, Belarus, Burma, CAR, DRC, Cuba, Eritrea, Haiti, Iran, Iraq, N. Korea, Lebanon, Libya, Nicaragua, Russia, Somalia, S. Sudan, Sudan, Syria, Venezuela, Zimbabwe
   - If "Does not certify," must answer:
     - Full legal names, addresses, roles of parties in supercomputer dev/production/operation
     - How Subject Item will be used in supercomputer
     - Which restricted country

7. **Section VI: Entity List & Sanctions Certifications**
   - Will NOT go to Entity List, DPL, OFAC SDN, Military End Users, restricted party lists
   - Certify or explain non-compliance

8. **Section VII: Embargo Certifications**
   - Will NOT go to embargoed regions (same as v0.0)
   - Certify or explain non-compliance

9. **Section VIII: FDP Rule Acknowledgment** (Same as v0.0)

10. **Section IX: Licensing & Notification** (Same as v0.0)

11. **Section X: Certification Block**
    - Authorized representative signature
    - Full legal company name, phone, email, signature, date

---

## Key Differences Between Templates

| Feature | v0.0 (US Person) | v2.0 (Full/EPCI) |
|---------|------------------|------------------|
| **Target Audience** | US-incorporated companies | Non-US or non-US-person companies |
| **Sections** | 8 major sections | 10 major sections |
| **Restricted Activities Section** | No dedicated section | YES - Section I (Nuclear, Missiles, CBRN, Military) |
| **Advanced Node IC Restrictions** | No | YES - Detailed with country and type restrictions |
| **Supercomputer Restrictions** | No | YES - Country and performance-based restrictions |
| **Request Details** | Minimal | Comprehensive (requestor details, OS, start date, host ID) |
| **Organization Names** | English only | English + local language |
| **Question Complexity** | Moderate | High (many conditional flows) |
| **Approx Question Count** | 35-40 questions | 50-60 questions |

---

## Questionnaire Routing Decision Tree (REVISED)

```
START: New Evaluation Request
  │
  ├─→ IP Geolocation Lookup
  │    └─→ [COUNTRY]
  │
  ├─→ Request Org Country from Step 2
  │    └─→ [COUNTRY]
  │
  ├─→ Requesting Org & Receiving Org Country Match Check
  │
  └─→ ROUTING DECISION:
  
      IF (Org Country = US) AND (IP Country = US):
        │
        ├─→ SHOW: "Is your organization a juridical person 
        │          organized under US laws?"
        │
        ├─→ IF YES:
        │   └─→ USE: GF U.S. Person v0.0 Template
        │
        └─→ IF NO:
            └─→ USE: New Atlas Portal Questionnaire v2.0
      
      ELSE (Non-US Org OR Non-US IP):
        │
        └─→ USE: New Atlas Portal Questionnaire v2.0
```

---

## Implementation Impact Analysis

### 1. **Form Complexity** (⚠️ Higher than anticipated)

**Initial Estimate:** "Straightforward conditional questions"  
**Actual Complexity:** 
- Advanced Node IC section requires detailed sub-questions
- Supercomputer section has 3 follow-up questions
- Military/Defense section references 15 C.F.R. regulations
- **Impact:** Need more sophisticated conditional rendering engine

**Recommendation:**
```
Create Conditional Question Framework:
├─ Question Type: Simple Yes/No
├─ Question Type: Multiple Choice (checkboxes)
├─ Question Type: Text (short answer)
├─ Question Type: Textarea (long form narrative)
├─ Question Type: Conditional Follow-ups
│   ├─ Show only if parent answer = "Yes"
│   ├─ Show only if specific checkbox selected
│   └─ Show only if country is in restricted list
├─ Question Type: Certification Statements
│   ├─ Certify / Does Not Certify radio
│   └─ Required explanation if "Does Not Certify"
└─ Question Type: Signature Block
```

### 2. **Question Categories Across Both Templates**

**Shared Sections:**
- Pre-filled organization details (3 orgs + trade contact)
- General business description
- Specific end-use narrative
- Military/Defense classifications
- Entity List/OFAC/DPL certifications
- Embargo certifications
- FDP Rule acknowledgment
- Licensing & notification obligations

**v0.0 Only:**
- Space applications (conditional)
- Post-shipment verification

**v2.0 Only:**
- Restricted activities questionnaire (Section I)
- Advanced-node IC restrictions (Section IV, Part 2)
- Supercomputer restrictions (Section V)
- IC manufacturing restrictions (Section IV, Part 3)
- Requestor personal details
- Local language fields

### 3. **Data Model Changes Required**

**New Question Response Types:**
```typescript
type QuestionnaireResponse = {
  question_id: string;
  section: string;
  question_text: string;
  question_type: 'yes_no' | 'checkbox' | 'text' | 'textarea' | 'certification' | 'signature';
  answer: string | string[] | boolean | null;
  explanation?: string;  // For "Does not certify" or yes/no explanations
  conditional_parent_id?: string;  // Links to parent question
  conditional_trigger_value?: string;  // Show if parent = this value
};
```

### 4. **UI/UX Components Needed**

**Additional Components Beyond Original Plan:**
1. `CertificationCheckpoint` - Certify / Does Not Certify with explanation
2. `ConditionalQuestionGroup` - Nested questions shown conditionally
3. `CountryRestrictionList` - Multi-country selector with predefined lists
4. `NarrativeQuestion` - Long-form text area with character count
5. `SignatureBlock` - Authorized representative signature section
6. `RegulationReference` - Expandable reference to CFR sections

---

## Field Mapping: Pre-filled from Step 2 to Questionnaires

### From Step 2 (Organization Details) → Both Templates

| Step 2 Field | v0.0 Template | v2.0 Template |
|------|-----------|-------------|
| Product selection | Product/Material Name & ID | Product/Material Name & ID |
| License info | License Type, Duration, Quantity | License Type, Duration, Start Date, Host ID, OS |
| Requesting Org Legal Name | ✓ | ✓ (English + Local) |
| Requesting Org Address | ✓ | ✓ |
| Requesting Org Country | ✓ | ✓ |
| Requesting Org Website | ✓ | ✓ |
| Requesting Org Reg # | ✓ | ✓ |
| Using Org (if different) | Optional | ✓ |
| Ultimate End User | ✓ | ✓ |
| Trade Compliance Contact | (In requestor section) | (Requestor details) |

**Note:** v2.0 adds:
- Requestor First/Last Name, Email, Phone
- Requesting Org Local Language Name
- Using Org Local Language Name
- Ultimate End User Local Language Name
- Operating System field
- License Start Date field
- Host ID field
- License Use field

---

## Conditional Question Logic Examples

### Example 1: Advanced Node IC (v2.0 Section IV, Part 2)

```
Question: "Does your company produce advanced-node ICs at its facility?"
├─ Answer: "Certify" (does NOT produce)
│  └─ Show: "Subject Item will not be used for dev/production"
│
└─ Answer: "Does Not Certify" (DOES produce or will use)
   ├─ Show: "Which type of advanced-node ICs?"
   │  └─ Checkboxes: Logic | NAND | DRAM
   │
   ├─ Show: "Full legal names, addresses, roles of parties..."
   │  └─ Textarea
   │
   ├─ Show: "Name and address of facility where production occurs"
   │  └─ Text fields
   │
   └─ Show: "How will Subject Item be used in dev/production?"
      └─ Textarea
```

### Example 2: Military Involvement (v2.0 Section I, Part D)

```
Question: "Conducting business involving military/defense/intelligence products?"
├─ Answer: "Yes"
│  ├─ Show: "Describe the activities, products/services"
│  ├─ Show: "List customers/end users"
│  └─ Show: "List business units or facilities involved"
│
└─ Answer: "No"
   └─ Continue to next section
```

### Example 3: Space Applications (Both Templates)

```
Question: "Will item be used in space applications?" (asked during form)
├─ Answer: "Yes"
│  ├─ Show: "Will be incorporated in launch vehicle/missile?"
│  │  └─ If "Yes": Show all space-specific questions
│  │
│  └─ Show: "What function will item support?"
│
└─ Answer: "No"
   └─ Skip all space questions
```

---

## Validation Rules Per Template

### v0.0 (US Person) Validation Checklist

- [ ] All organization fields completed (Legal Name, Address, Website, Reg #)
- [ ] General business description ≥100 characters
- [ ] Specific end-use narrative ≥200 characters
- [ ] Buyer organization fields completed
- [ ] End use selected (at least one checkbox)
- [ ] Program/mission description filled
- [ ] Integrator organization fields completed
- [ ] Consignees list filled (if applicable)
- [ ] End item description filled
- [ ] Ultimate end-user fields completed
- [ ] All 3 certifications addressed (Cert, Cert, or explanation)
- [ ] FDP Rule acknowledged
- [ ] Licensing & notification certified
- [ ] PSV agreement acknowledged
- [ ] Authorized representative signature and date filled

**Critical Fields (Block Submission if Missing):**
- Organization legal names (all 3)
- Business description
- End-use description
- End-user details
- Certifications (at least one option per 3 checkpoints)

### v2.0 (Full/EPCI) Validation Checklist

**All v0.0 rules, PLUS:**

- [ ] Requestor personal details (first name, last name, email, phone)
- [ ] Section I questions addressed (at least yes/no for each)
- [ ] If "Yes" to military involvement, description provided
- [ ] Advanced Node IC section addressed (Certify or explain)
- [ ] If "Does Not Certify" on Advanced Node IC, all follow-ups answered:
  - [ ] IC types selected (at least one)
  - [ ] Parties involved listed
  - [ ] Facility name/address provided
  - [ ] Usage description filled
- [ ] Supercomputer section addressed (Certify or explain)
- [ ] If "Does Not Certify" on Supercomputer, all follow-ups answered:
  - [ ] Parties involved listed
  - [ ] Usage description filled
  - [ ] Restricted country selected
- [ ] Entity List certifications addressed
- [ ] Embargo certifications addressed

**Critical Fields (Block Submission if Missing):**
- All v0.0 critical fields
- Requestor personal details
- Each Section I question (yes/no or explanation)
- Certifications with explanations if "Does Not Certify"

---

## Implementation Phases Revised

### Phase 3 (Questionnaire Engine) - Expanded Scope

**Original Estimate:** 2 weeks  
**Revised Estimate:** 2.5-3 weeks

**Tasks:**
1. **Week 1:**
   - Parse questionnaire templates into data model
   - Create conditional question rendering framework
   - Implement basic form state for all questions
   - Build validation engine

2. **Week 2:**
   - Implement v0.0 (US Person) form with all sections
   - Implement v2.0 (Full/EPCI) form with restricted activities
   - Add all conditional logic
   - Create certification checkpoint components

3. **Week 2.5-3:**
   - Implement Advanced Node IC section (v2.0)
   - Implement Supercomputer section (v2.0)
   - Integration testing for all conditional flows
   - Validation testing

---

## Questions for GTC Team (Before Development)

1. **Questionnaire Versioning:**
   - Are v0.0 and v2.0 the CURRENT/FINAL versions?
   - Are there newer versions coming?
   - Should we plan for versioning support?

2. **Routing Logic:**
   - Our understanding: US Org + US IP + "Yes to US Person" = v0.0?
   - Or: ANY "No" to US Person question = v2.0?
   - What if geolocation fails? Manual override or hard block?

3. **Restricted Countries List:**
   - Lists differ slightly between sections (27-28 countries total)
   - Should we create a master list or keep them separate?
   - Do these change with OFAC updates?

4. **Advanced Node IC & Supercomputer:**
   - These are v2.0-only but very complex
   - Should they be shown only if initial answer is "Yes" or always?
   - Any guidance on typical customer response patterns?

5. **Certification Statements:**
   - "Does not certify" triggers explanations
   - What's the approval workflow? (Do these need GTC review before proceeding?)
   - Or does "Does not certify" answer still allow submission?

6. **Secondary Customer Workflow:**
   - For secondary customers, which template do they receive?
   - Is it pre-filled with the same routing decision as primary?
   - Or does secondary customer get BOTH templates to choose from?

---

## Success Criteria for Phase 3

✅ **Functional Requirements:**
- [ ] Both templates render with correct structure
- [ ] All conditional questions show/hide correctly
- [ ] All validation rules enforced
- [ ] Certifications and explanations validated
- [ ] Form state persisted correctly
- [ ] Pre-filled organization data populated accurately

✅ **Quality Requirements:**
- [ ] All sections render consistently
- [ ] Mobile responsive (< 320px width)
- [ ] Accessibility (WCAG 2.1 AA)
- [ ] Error messages clear and actionable
- [ ] Form can be abandoned and resumed

✅ **Testing:**
- [ ] 15+ E2E test cases covering both templates
- [ ] All conditional flows tested
- [ ] All validations tested
- [ ] Cross-browser compatibility verified

---

## Appendix: Question Type Examples

### Type: Certification Statement

```
Text: "Signatory company certifies that the Subject Item will not 
       be used, directly or indirectly, for any restricted end use 
       set forth in 15 C.F.R. § 744"

Options:
  ☐ Signatory company certifies
  ☐ Signatory company does not certify
  
If "does not certify":
  Show text area: "If 'Signatory company does not certify' is 
                   selected above, please explain:"
```

### Type: Conditional Checkboxes

```
Question: "Subject Item will be evaluated/purchased for the following end use"

Options:
  ☐ Commercial
  ☐ Dual Use (commercial and military or proliferation)
  ☐ Military
  ☐ Space

Conditional: If "Space" checked, show space-specific questions
Conditional: If "Military" checked, show USML/ECCN classification
```

### Type: Cascading Country Selection

```
Question: "Restricted countries (Advanced Node IC production)"

Predefined lists:
  "Complete Embargo": [Belarus, Cuba, Iran, N. Korea, Russia, Syria]
  "Advanced Tech Restricted": [China (PRC), Russia, Iran, N. Korea]
  "ECCN Controlled": [China, Russia, Iran]
  
Show full list: 28 countries
Allow multi-select (checkboxes or search)
```

---

**Document Version:** 1.0  
**Status:** Ready for Development  
**Next Step:** Schedule GTC team Q&A session
