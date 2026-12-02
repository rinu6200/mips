# APINTAKE-49: Design Analysis & Recommendations

## Executive Summary

Analysis of three design variants (MIPS ARC, GlobalFoundries, and hybrid approaches) for the evaluation request form. Recommendation: **Adopt MIPS ARC design language with GlobalFoundries functional flow.**

---

## Design Variant Comparison

### Variant A: MIPS ARC Design (Screenshots 4-5)

**Visual Characteristics:**
- Branding: MIPS + ARC logos
- Color scheme: Orange accent (#fa8951), dark theme
- Typography: Clean, modern sans-serif
- Layout: Responsive grid-based

**Navigation Structure:**
```
4-Step Horizontal Progress Bar at Top
├─ 1. Request Details (green checkmark when done)
├─ 2. Organization Details (orange when active)
├─ 3. Compliance Questionnaire
└─ 4. Review & Submit

Left Sidebar Shows:
├─ Current step title
├─ Description
└─ Status indicator
```

**Strengths:**
✅ Familiar to MIPS users (consistent branding)
✅ Clear visual progress indicator
✅ Distinct section separation with cards
✅ Prominent action buttons (Save Draft, Continue)
✅ Good use of white space and typography
✅ Accessible color contrast

**Weaknesses:**
❌ Horizontal progress bar may wrap on mobile
❌ Secondary customer workflow not visible in this variant
❌ Limited section navigation within steps
❌ No conditional question indicators

**Form Field Layout:**
- 2-column grid for organization details
- Clear labels with required asterisks
- Placeholder text with examples
- Grouped fields by section (Requesting Org, Receiving Org, End User)

---

### Variant B: GlobalFoundries Design (Screenshots 1)

**Visual Characteristics:**
- Branding: GlobalFoundries logo
- Color scheme: Orange accent, clean interface
- Layout: Section-based with progress

**Navigation Structure:**
```
Steps: 1. Customer | 2. Questionnaire | 3. Review | 4. Submit

Left Navigation:
├─ Step completion indicators
├─ Section list with item counts
└─ Progress percentage (e.g., "25% Complete")

Right Content Area:
├─ Current section questions
├─ Conditional follow-ups inline
└─ Progress bar per section
```

**Strengths:**
✅ Excellent section-based navigation
✅ Progress percentage very clear
✅ Secondary customer workflow clearly shown
✅ Questionnaire sections grouped logically
✅ Conditional questions inline with context
✅ Smart "Same as Requesting Org" checkbox placement
✅ File upload UI very clear (3-step process)

**Weaknesses:**
❌ Left sidebar consumes more horizontal space
❌ Not branded for MIPS/ARC
❌ Different color scheme than MIPS standards

**Key Feature Implementations:**
- Dashboard showing all requests with status
- Questionnaire sections with item counts: "General Information (D/5)", "End User (0/3)"
- Conditional questions: "If you answer 'Yes', additional questions will be shown"
- Secondary customer: "Download → Complete Externally → Upload PDF" flow
- Review page: Editable sections with "Edit" buttons

---

### Variant C: Comparative Layouts (Screenshots 2-3)

**Analysis:**
These show various hybrid approaches:

1. **Layout Variation 1:** Sidebar on left with sections, main content right
   - Pros: Good for large screens, easy navigation
   - Cons: May not work well on mobile

2. **Layout Variation 2:** Step indicators + sidebar progress
   - Pros: Combines step overview with section detail
   - Cons: Potentially redundant navigation

3. **Layout Variation 3:** Organization details with 3-column layout
   - Pros: Clearly separates Requesting/Receiving/EndUser
   - Cons: May be cramped on smaller screens

**Design Features Noted:**
- "Same as Requesting Organization" checkbox reduces redundancy
- "Same as Receiving Organization" checkbox for end-user
- Questionnaire progress bar for each section
- Sections with completion percentage
- Warning messages styled prominently (blue info boxes)
- Action buttons clearly separated from content

---

## Recommended Design Approach

### **Hybrid Solution: MIPS ARC + GlobalFoundries Functional**

#### **Branding & Visual Identity**
✅ Use MIPS ARC logo, colors, and typography
✅ Orange accent color for active/primary actions
✅ Dark theme for consistency
✅ MIPS design system components

#### **Navigation Structure**

```
┌─────────────────────────────────────────────┐
│ MIPS | ARC                      Create Eval  │
├─────────────────────────────────────────────┤
│                                              │
│  ⓵ ─────── ⓶ ─────── ⓷ ─────── ⓸         │
│Request Details | Organization | Compliance  │
│               Details      Questionnaire     │
│                                              │
├──────────────────┬──────────────────────────┤
│                  │                          │
│ Sections         │  Current Step Content    │
│ ───────────      │  ─────────────────────   │
│ ☑ General Info   │                          │
│ ☐ End User       │  Form fields rendered    │
│ ☐ Intended Use   │  based on current step   │
│ ☐ Certifications │                          │
│ ☐ Other          │  Progress: 40%           │
│                  │                          │
│                  │                          │
│ 25% Complete ◀─┘ │                          │
│ Sections 5/20    │                          │
│                  │                          │
└──────────────────┴──────────────────────────┘
      Back      |  Save Draft  |  Continue ➜
```

#### **Step-by-Step Layout**

**Step 1: Request Details**
```
Wide content area (single column where appropriate)
├─ Product Selector dropdown
├─ Summary field (textarea with counter)
└─ License Type selector

Minimal sidebar - just step indicator
```

**Step 2: Organization Details**
```
3-column layout for organization fields:
┌──────────────────────────────────────────┐
│ Requesting Org     | Receiving Org       │
│                    | ☐ Same as above    │
│                    |                     │
│ Legal Name *       | Legal Name *        │
│ [             ]    | [             ]     │
│ Address *          | Address *           │
│ [             ]    | [             ]     │
│ City *             | City *              │
│ [             ]    | [             ]     │
│ Country *          | Country *           │
│ [            ▼]    | [            ▼]     │
│                    |                     │
└──────────────────────────────────────────┘

Ultimate End User
├─ Legal Name *
├─ Address *
├─ Country *
├─ ☐ Same as Receiving Organization
└─ Website (optional)

Trade Compliance Contact (required)
├─ Name *
├─ Title *
├─ Phone *
└─ Email *
```

**Step 3: Compliance Questionnaire**
```
Left sidebar: Section tabs
├─ ① General Information [2/5]
├─ ② End User [0/3]
├─ ③ Intended Use [1/4]
├─ ④ Certifications [0/3]
├─ ⑤ Ownership & Control [0/2]
└─ ⑥ Review [0/0]

Right content: Section questions
┌───────────────────────────────────┐
│ General Information               │
│ 2 of 5 complete                   │
├───────────────────────────────────┤
│                                   │
│ Q1: General nature of business?   │
│     [Text input area]             │
│                                   │
│ Q2: Military/defense apps?        │
│     ⓞ Yes  ⓞ No  ⓞ Unknown      │
│                                   │
│     ➜ Follow-up [shown if Yes]:   │
│     Q2a: Describe the application │
│     [Text area]                   │
│                                   │
│ [Progress bar showing 40%]        │
└───────────────────────────────────┘

[◀ Previous]  [Save Draft]  [Next ➜]
```

**Step 3b: Secondary Customer Path**
```
When "Will another org receive items?" = Yes

New step in flow:
┌─────────────────────────────────────┐
│ Secondary Customer                  │
│                                     │
│ This organization will receive the  │
│ items. Follow these steps:          │
│                                     │
│ ⓵ Download Questionnaire            │
│    └─ [Download PDF Button]         │
│                                     │
│ ⓶ Complete by Receiving Org         │
│    └─ Have them fill it out         │
│                                     │
│ ⓷ Upload Completed Form             │
│    └─ Receiving Org Legal Name *    │
│       [               ]             │
│    └─ Upload PDF *                  │
│       [Drag drop / Choose File]     │
│       [Upload Progress]             │
│                                     │
└─────────────────────────────────────┘
```

**Step 4: Review & Submit**
```
Tabbed or collapsible sections:

📋 Product & License
  Product: ASP Compiler
  License Type: Evaluation
  [Edit]

👥 Organizations
  Requesting: Global Technologies Inc.
  Receiving: Same as Requesting
  End User: Global Technologies Inc.
  [Edit]

✓ Compliance Questionnaire
  Selected: New Atlas Portal v2.0
  Sections: 5/5 Complete
  [Edit]

📎 Attachments
  Secondary questionnaire: (none)

Agreement
  ☑ I accept the evaluation agreement
  Accepted: 2026-11-29 at 14:23:00 UTC
  
[◀ Back]  [Save Draft]  [Submit ➜]
```

---

## Component Design Specifications

### Progress Indicator

```
4-step horizontal bar:
⓵ ────────────────── ⓶ ────────────────── ⓷ ────────────────── ⓸
Request Details    Organization Details   Compliance           Review &
(✓ Done)           (● Active - In Progress)  Questionnaire     Submit
                                          (○ Not Started)      (○ Locked)

Visual states:
✓ = Completed (checkmark, green)
● = Active/Current (filled circle, orange)
○ = Pending (empty circle, gray)
⊘ = Locked (not available yet)
```

### Section Navigation (Step 3)

```
Sections with item counts:
① General Information [2/5]    ← Current step
② End User [0/3]
③ Intended Use [0/4]
④ Certifications [0/3]
⑤ Ownership & Control [0/2]
⑥ Review [0/0]

Visual indicators:
✓ = All complete
● = In progress
○ = Not started
⚠ = Incomplete (required items missing)
```

### Validation & Error Display

```
Field-level errors (inline):
Full Legal Name *
[             ]  ← red border
⚠ Required field (minimum 2 characters)

Section-level warnings:
┌─────────────────────────────────────┐
│ ⚠ Missing Responses                 │
│ Please complete the following:       │
│ • Question 3: Certifications        │
│ • Question 5: Supporting documents  │
│                                     │
│ [Go to field]  [Dismiss]            │
└─────────────────────────────────────┘

Submission blocking:
┌──────────────────────────────────────┐
│ ⛔ Cannot Submit                      │
│ Please correct the following issues: │
│ • Geolocation lookup failed (retry?) │
│ • Trade Compliance Contact missing   │
│ • Section 2: 3 required fields empty │
│                                      │
│ [Scroll to first issue]  [Help]      │
└──────────────────────────────────────┘
```

---

## Responsive Design Breakpoints

### Mobile (< 768px)

```
Layout: Single column
├─ Progress indicator becomes vertical
├─ Sections stack vertically
├─ Organization fields: single column
└─ Buttons: Full width stacked

Navigation:
- Horizontal scroll for step indicator
- Collapsible sections
- Bottom sheet for file upload
```

### Tablet (768px - 1024px)

```
Layout: 2-column where possible
├─ Left sidebar collapses to icons
├─ Organization fields: 2 columns max
└─ Sections side-by-side when possible
```

### Desktop (> 1024px)

```
Layout: Full recommended design
├─ Sidebar always visible
├─ 3-column organization layout
└─ All sections expanded
```

---

## Accessibility Considerations

✅ **WCAG 2.1 AA Compliance:**
- Color contrast ratios ≥ 4.5:1
- Keyboard navigation for all controls
- ARIA labels for screen readers
- Form field associations (label → input)
- Error messages linked to fields
- Focus indicators visible

✅ **Specific Implementations:**
```html
<!-- Semantic HTML -->
<form role="form" aria-label="Evaluation Request">
  <fieldset>
    <legend>Requesting Organization</legend>
    <div>
      <label htmlFor="legal-name">Full Legal Name</label>
      <input id="legal-name" required aria-required="true" />
    </div>
  </fieldset>
</form>

<!-- Error messaging -->
<div role="alert" aria-live="polite">
  <strong>⚠ Required field</strong>
  <span id="error-legal-name">Please enter at least 2 characters</span>
</div>
```

---

## Comparison Table

| Aspect | MIPS ARC | GlobalFoundries | Recommended |
|--------|----------|-----------------|-------------|
| **Branding** | ✅ Native | ❌ Foreign | ✅ MIPS ARC |
| **Progress Clarity** | ✅ Good | ✅ Excellent | ✅ Excellent |
| **Section Navigation** | ⚠️ Limited | ✅ Excellent | ✅ Excellent |
| **Mobile Responsive** | ✅ Good | ⚠️ Fair | ✅ Good |
| **Secondary Customer Flow** | ⚠️ Not visible | ✅ Clear | ✅ Clear |
| **Conditional Questions** | ⚠️ Not visible | ✅ Inline | ✅ Inline |
| **File Upload UI** | ⚠️ Basic | ✅ Clear 3-step | ✅ Clear 3-step |
| **Learning Curve** | ✅ Low | ⚠️ Medium | ✅ Low |
| **Implementation Effort** | ✅ Low | ⚠️ High | ⚠️ Medium |

---

## Key Design Decisions

### 1. **Navigation: Hybrid Approach**
- **Top horizontal progress bar** (MIPS ARC style) for overall progress
- **Left sidebar** (GlobalFoundries style) for section/step detail during questionnaire
- Responsive collapse on mobile

### 2. **Organization Details: 3-Column Layout**
- Clearly separates Requesting, Receiving, and End User orgs
- "Same as" checkboxes reduce data entry
- Responsive to 2-col on tablet, 1-col on mobile

### 3. **Questionnaire: Section-Based Navigation**
- Sections listed on left with completion percentage
- Only current section questions visible on right
- Prevents overwhelming the user
- Progress bar shows section completion

### 4. **Secondary Customer: 3-Step Flow**
- Download questionnaire PDF
- Receiving org completes it externally
- Upload completed PDF with organization details
- Clear visual steps reduce confusion

### 5. **Error Handling: Progressive Disclosure**
- Field-level validation errors inline
- Section-level warnings after field blur
- Submission-blocking errors only on submit attempt
- Clear, actionable error messages with recovery options

---

## Implementation Priority

**Phase 1: Core Layout**
1. 4-step progress indicator
2. Left sidebar for context
3. Main content area
4. Navigation buttons

**Phase 2: Organization Details**
1. Reusable organization form component
2. "Same as" logic and UI
3. 3-column layout with responsive collapse
4. Trade compliance contact fields

**Phase 3: Questionnaire Engine**
1. Section navigation
2. Dynamic question rendering
3. Progress tracking per section
4. Conditional question logic

**Phase 4: Polish & Responsive**
1. Mobile optimization
2. Accessibility audit (WCAG 2.1 AA)
3. Animation/transitions
4. Dark mode verification

---

## Color Palette

Based on MIPS ARC design and screenshots:

```
Primary Colors:
├─ Background: #1c1c1f (dark)
├─ Surface: #252529 (slightly lighter)
├─ Text: #f3f3f5 (light gray)
├─ Text Muted: #b8b8c1 (medium gray)
└─ Accent: #fa8951 (orange)

Status Colors:
├─ Success: #a9dbb9 (green)
├─ Warning: #f0cd8b (yellow)
├─ Danger: #ffb1ab (red)
└─ Info: #5eb8ff (blue)

Component States:
├─ Hover: Slight brightness increase
├─ Active: Orange accent
├─ Disabled: 55% opacity
└─ Focus: 2px outline at #ffc59e
```

---

## Typography

```
Font Family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif

Scale:
├─ h1: 24px, weight 650, letter-spacing -0.02em
├─ h2: 21px, weight 650
├─ h3: 16px, weight 650
├─ body: 14px, weight 400, line-height 1.5
├─ small: 12px, weight 400
└─ label: 13px, weight 400

Usage:
├─ Page headings: h1
├─ Section headings: h2
├─ Card titles: h3
├─ Body text: body size
├─ Help text: small size
└─ Form labels: label size
```

---

## Spacing System

```
Scale (8px base):
├─ xs: 4px
├─ sm: 8px
├─ md: 16px
├─ lg: 24px
├─ xl: 32px
└─ 2xl: 48px

Usage:
├─ Component padding: md (16px)
├─ Component margin: lg (24px)
├─ Form field gap: sm (8px)
├─ Section gap: xl (32px)
└─ Page margin: lg (24px)
```

---

*End of Design Analysis Document*
