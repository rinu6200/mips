# APINTAKE-49 – Jira Forms questionnaires 

The online compliance questionnaires (Full EPCI v4.0 and U.S. Person Attestation v0.0) are
maintained as Jira Forms in project `UN`. Atlas Portal fetches them server-side, normalizes
them, renders them in step 3 of the existing evaluation wizard, validates answers on both sides,
and writes the answers back to a copy of the form on the created Jira issue.

The JSON templates in `features/jira/services/evaluation/questionnaires/` remain the
implementation used while the feature flag is off, and they stay in place until UAT approves the
Jira-driven version.

## Rollout

| `EVAL_REQUEST_WIZARD` | `EVAL_JIRA_QUESTIONNAIRE` | Result |
|---|---|---|
| off | – | Legacy evaluation form |
| on | off | Wizard with JSON questionnaires |
| on | on, both form IDs valid | Wizard with Jira Forms |
| on | on, form ID missing or invalid | Clear configuration error (HTTP 503). No silent fallback to JSON. |

- **Flag storage:** both flags use the existing feature-flag table, keyed by `(feature, env)`.
- **Environment the backend reads:** the backend reads the env named by `FEATURE_FLAG_ENV`, or `ENVIRONMENT` when that is unset. This value must match the frontend's `NEXT_PUBLIC_ENV`.
- **Initial rollout:** enable `EVAL_JIRA_QUESTIONNAIRE` only for the UAT environment (`staging`).
- **Rollback:** set `EVAL_JIRA_QUESTIONNAIRE` to 0. The flag is cached for 60 s per instance.

## Configuration

| Variable | Purpose |
|---|---|
| `EVAL_JIRA_FORM_FULL_EPCI_ID` | Jira Form id of *Eval License – Full EPCI Questionnaire v4.0*. UAT value: `bf75357b-7c91-45bb-80a0-670a15152a7d` |
| `EVAL_JIRA_FORM_US_PERSON_ID` | Jira Form id of *Eval License – U.S. Person Attestation v0.0*. UAT value: `e979dc71-d8fe-44af-b53c-2397fd767a21` |
| `EVAL_JIRA_FORM_CACHE_SECONDS` | Cache time for form definitions (default 300). After it expires the form is re-fetched; a stale copy is never served on error. |
| `FEATURE_FLAG_ENV` | Feature-flag environment, if it differs from `ENVIRONMENT`. |
| `EVAL_TRUSTED_PROXY_HOPS` | Trusted proxies in front of uvicorn. See "Server-verified IP country" below. |
| `EVAL_DEV_GEOLOCATION_COUNTRY` | Local development only. `US` forces the IP country. It is ignored unless `ENVIRONMENT=development` outside Elastic Beanstalk. |

- **Credentials:** Jira credentials, the Jira Forms URL and the cloud id come from the existing `JiraClient` and `JIRA_FORMS_API_URL` configuration.
- **Browser access:** the browser never calls Jira directly.

## Atlas Portal endpoints

| Method and path | Purpose |
|---|---|
| `GET /api/jira/eval-request/questionnaire-mode` | Returns `{mode: "json" \| "jira"}`, or a 503 configuration error. |
| `POST /api/jira/eval-request/jira-questionnaire` | Body: `{organizationCountry, usPersonAnswer, includeQuestionnaire}`. The server verifies the IP country, applies the EAR routing rules and returns `{geolocation, templateId, requiresUsPersonAnswer, reason, questionnaire}`. Set `includeQuestionnaire=false` for secondary customers, who need only the verified location. The client never chooses a form. |
| `POST /api/jira/eval-request` | Existing create endpoint. In Jira mode the backend re-verifies the IP country, re-routes, reloads the form and validates the answers, then saves them to the issue form. The response contains `jiraForm` (`submitted` or `failed`). |
| `PUT /api/jira/tickets/{key}/eval-intake` | Existing resubmission endpoint. Reopens, saves and resubmits the issue form. |
| `POST /api/jira/tickets/{key}/eval-intake/jira-form` | Retries saving the latest stored version to the Jira form. It uses the stored snapshot and answers, and takes a DynamoDB lease. |

## Jira Forms API usage

Base URL: `https://api.atlassian.com/jira/forms/cloud/{cloudId}`. Spec: <https://developer.atlassian.com/cloud/forms/swagger.v3.json>.

| Call | Used for |
|---|---|
| `GET /project/UN/form/{formId}` | Form template (`{id, updated, design}`), fetched before any issue exists. |
| `GET /issue/{key}/form` | Finds an already attached copy, so retries never attach twice. |
| `POST /issue/{key}/form` `{"formTemplate": {"id": formId}}` | Attaches the template. Attaching does not save answers. |
| `GET /issue/{key}/form/{id}` | Confirms the attached design matches the snapshot, and verifies the stored answers. |
| `PUT /issue/{key}/form/{id}` `{"answers": {questionId: {text \| choices \| date}}}` | Saves the answers. |
| `PUT /issue/{key}/form/{id}/action/submit` | Submits the form. Jira re-validates required fields and returns 422 with the question ids on failure. |
| `PUT /issue/{key}/form/{id}/action/reopen` | Resubmission of a submitted form. |

**Answer encoding, verified in UAT:**

- Text, long-text, email, URL and number fields: `{"text": "..."}`
- Radio, dropdown, checkbox and multi-select fields: `{"choices": ["<choiceId>", ...]}`
- Date fields: `{"date": "YYYY-MM-DD"}`

On resubmission, questions that are now hidden are cleared with `{"text": ""}` or `{"choices": []}`. UAT confirmed that the stale answer disappears.

If a resubmission is routed to the other questionnaire (for example the U.S.-person answer changed), the previously submitted copy of the old form is reopened, so it is no longer shown as submitted. Its answers are kept for audit, and the state records it as `supersededForms`. This reopening is best effort.

## Normalized schema (`jira_forms.normalize_form`)

- **Sections:** `design.layout[0]` holds the content before the first section. `layout[i]` is section *i* in ascending section-id order.
  - Atlassian does not document this mapping. The live UAT conditions confirm it: condition 5 targets section 2, and `layout[2]` holds 8a.
  - If the counts differ, a `layout_section_mismatch` warning is logged.
- **Content elements:** headings, paragraphs, lists (ordered lists keep their `start` number), dividers, `layoutSection`/`layoutColumn` (two-column), tables, panels, quotes and code.
  - Unknown content is kept as `unsupported` with its text, and a warning is logged.
  - Only `http(s)`/`mailto` links are kept. Everything else is rendered as text.
- **Fields:**
  - Each field keeps the Jira `id` (the technical identifier used for Jira answers) and its `key` (the stable answer key).
  - Each field has a type, `required` (`validation.rq`), choices and validation metadata (`mnc`, `mxc`, `mnw`, `mxw`, `mnn`, `mxn`, `wh`, `mnd`, `mxd`, `mns`, `mxs`, `ch`, `rgx`).
  - **Supported types:** `ts`, `tl`, `te`, `tu`, `no`, `da`, `cs`, `cd`, `cm`, `cl`.
  - **Other types** become `unsupported`. If such a field is visible and required, the submission is blocked with a clear message.
- **Numbering:** a label such as `8a.` becomes `number = "8a"`, and the description becomes the question text.
  - Numbers are never calculated, so hiding 8a never renumbers question 9.
  - `<small>…</small>` in a description becomes a separate note.
- **Field keys:** answers are keyed by the Jira field key (`s1.q8a`).
  - A missing or duplicate key falls back to `jira:<id>` and a warning is logged.
  - Questions are never identified by label or position.
- **Conditions:** `{effect: show|hide, sectionIds, operator, groups[{operator, checks[{fieldId, type, values}]}]}`.
  - **Supported checks:** `SOME_OF`, `ALL_OF`, `NONE_OF`, `EQUAL_TO`, `DOES_NOT_EQUAL`, `EMPTY` and `NOT_EMPTY` on choice fields.
  - Text comparisons (`CONTAINS` and similar) and number or date comparisons (`GREATER_THAN`, `BETWEEN` and similar) are also supported.
  - Anything else makes the schema invalid: it is reported in `errors`, and the questionnaire cannot be submitted.
  - Older designs that only carry `co.cIds` are read as `SOME_OF`.
- **Navigation groups:** Jira models follow-ups such as 8a as their own sections, so the wizard's section navigation groups Jira sections by the `sN.` key prefix. The first section's Jira name is used as the title.

## Visibility and validation

Both `jira_form_engine.py` and `jiraFormEngine.ts` evaluate visibility the same way:

- **Order:** sections are evaluated in document order.
- **Show conditions:** a section with show conditions is visible when any of them is satisfied.
- **Hide conditions:** a satisfied hide condition hides the section.
- **Hidden answers:** a condition only reads answers to questions that are currently visible, so a stale hidden answer can never reveal a follow-up.

Validation rules:

- A visible required question must have a valid answer.
- A visible optional question may be empty.
- Hidden questions are never validated.
- Every answer must match its type and the options Jira defines.

The backend repeats all of this on submit and stores only visible answers. The same visible answers are the only ones that reach the review screen, the Jira description and the Jira form.

## Review screen and Jira description

Review & Submit, Eval Details and the Jira issue description all list the questionnaire the same way (`answered_content` in `jira_form_engine.py`, `jiraReviewGroups` in `jiraFormEngine.ts`):

- Content is walked in Jira Form order, one block per navigation group. Only visible sections are walked, so the headings, Normal text and questions of hidden conditional sections never appear.
- Jira Heading and Normal text elements keep their position before the questions they introduce. A numbered instruction inside an ordered list keeps its Jira number (for example "3. The company/organization who is the purchaser…").
- A heading that repeats the navigation group title is shown once.
- Repeatable groups list "Parent company #1" / "Consignee #1" followed by every additional entry.
- If the Jira description would exceed its size limit, answers are written as lines of one paragraph instead of bullets (about half the ADF markup) before any Normal text is dropped. Normal text is dropped only if even that does not fit. Jira Cloud caps the description at 32,767 characters of serialized ADF JSON (not visible text); Atlas measures the compact JSON against `DESCRIPTION_LIMIT` (30,000).
- Jira descriptions are written when a request is created or resubmitted, so tickets created before this behaviour keep their earlier description.

Nothing is hardcoded: headings and text come from the normalized schema (`sections[].elements`), and history uses the stored `questionnaireSnapshot`.

### Legacy "Acknowledgements" and "Business & Technical Details"

These two blocks in Eval Details come from `ticket.formData`, which `jira_client.get_jsm_forms_data` builds by flattening the answers of every form attached to the issue. They were designed for the legacy JSM/ProForma "Eval License Request" form: keys `[1]`–`[8]` (and `ACKNOWLEDGE`/`AGREE`) become Acknowledgements, and everything else becomes Business & Technical Details.

For Jira Forms intakes, the flattened data is the questionnaire's own answers, which are keyed by label only, lose duplicate labels and repeat what the questionnaire panel already shows. Eval Details therefore ignores `formData` for tickets whose stored intake has `questionnaireSource: "jira_forms"`. Legacy tickets and JSON-questionnaire tickets are unchanged, and no stored data is removed.

## Secondary-customer questionnaire PDF

When the receiving organization does not use the items, the requestor uploads its completed questionnaire PDF instead of answering online. After the ticket is created (or resubmitted), `intake_service.attach_secondary_document`:

1. Moves the PDF from the requestor's draft folder to `{ticketKey}/…` in S3. This copy is what Eval Details links to.
2. Uploads it to the Jira issue as a normal attachment, and stores `jiraAttachmentId` and `jiraMediaId` in the intake's `secondaryDocument`. These fields are only ever set by the server; client-supplied values are dropped.
3. Writes the description with a **Completed questionnaire (secondary customer)** section: the attachment's file card, and an "Open in Atlas Portal" link to the S3 copy (requires an Atlas session with access to the ticket, so it does not expire). The link is built from `FRONTEND_URL` and is only added when that is an `https://` URL, so a local backend never writes a localhost link into the shared Jira site. If Jira rejects the file card, the description is written without it.

The PDF is not placed in the issue's Jira Forms panel: that panel only holds Jira Form answers, and the secondary path has no Jira Form.

If the Jira upload fails, the S3 copy is listed in Atlas ticket attachments instead (as before), and the description says the file is stored in Atlas Portal. Resubmitting with the same PDF reuses its existing Jira attachment (matched by the earlier intake version, or by file name and size on the issue); a new PDF is attached as a new file. Tickets created before this behaviour have the PDF in Atlas only; it is attached to Jira the next time the request is resubmitted, and its Atlas-only listing is then removed so the file is not listed twice.

## History and retries

Each submitted version stores the following in `payload` in `starling-eval-request-intake`:

- `questionnaireSource: "jira_forms"`
- `questionnaireVersion` (the form's `updated`)
- `questionnaireSnapshot` (the full normalized schema)
- the visible answers
- the server-verified geolocation

Eval Details renders history from the snapshot and never from the live form. The delivery state of the Jira form copy is stored in the mutable `jiraForm` attribute next to the immutable payload.

If saving to Jira fails:

- The ticket is not rolled back, and the response contains `jiraForm.status = "failed"`.
- The wizard warns the requestor, and the failure is tracked in Datadog (`eval_jira_form_persist_failed`).
- Eval Details shows a **Retry saving to Jira** action. Retries are idempotent: they reuse the attached copy, skip work when the stored answers already match, and refuse to write if the form design changed (`form_changed`).

## Server-verified IP country

In Jira mode, or wherever `EVAL_TRUSTED_PROXY_HOPS` is set, the IP country used for routing comes from the backend. The client-reported geolocation is kept only as `clientGeolocation`.

How the client address is chosen:

1. The backend builds the chain `X-Forwarded-For entries + [immediate peer]`.
2. It takes the entry `EVAL_TRUSTED_PROXY_HOPS` positions in from the right.
3. Entries further left were supplied by the client and are ignored.

The address must be public; private and reserved ranges are rejected. Verification fails closed, with a clear message, if any of these happen:

- the hop count is not configured;
- the chain is shorter than expected;
- the resolved address is not public;
- the lookup fails.

The lookup provider is `ip-api.com`, the same provider the frontend already uses.

### Determining `EVAL_TRUSTED_PROXY_HOPS` for an environment

Production path: browser → Amplify (CloudFront + Next.js SSR, `/api/*` rewrite proxy) → EB ALB → nginx → uvicorn. The `Procfile` runs uvicorn without `--proxy-headers`, so the immediate peer is nginx. Do not guess the count; measure it:

1. From a machine whose public IP you know, submit any request to the environment through the portal.
2. On an EB instance, read `/var/log/nginx/access.log`. The default EB format logs `$http_x_forwarded_for` as nginx received it.
3. Count the entries to the right of your known IP in that header and add 2 (nginx appends the ALB address, and nginx itself is the peer). That total is `EVAL_TRUSTED_PROXY_HOPS`.
4. Repeat from a second network to confirm the count is stable.

**Security precondition, required before enabling this in production:**

- **The risk:** the hop count is only trustworthy if every request reaches uvicorn through the same proxy chain.
  - The API domain (for example `api.dev.starling.mips.com`) is publicly reachable today.
  - A caller who bypasses the Next.js proxy has fewer proxies in the chain, and can place forged addresses where the backend expects a trusted one.
- **Mitigations:** before setting the value for production, either:
  - restrict the ALB or security group to traffic coming through the portal's proxy; or
  - have the Next.js proxy add an authenticated client-IP header that the backend verifies.
- **Until then:** leave `EVAL_TRUSTED_PROXY_HOPS` unset in production.

Local development has no proxies. With `ENVIRONMENT=development` outside Elastic Beanstalk, the backend looks up the machine's own public IP. If `EVAL_DEV_GEOLOCATION_COUNTRY=US` is set, the backend uses US and logs a `DEV ONLY` warning. The frontend has its own development-only `/api/ip` override (`EVAL_DEV_GEOLOCATION_COUNTRY` in `starling/.env.local`), which is used only by the JSON flow.

## UAT verification (11 Dec 2026)

All tickets below are clearly labelled `[ATLAS TEST – … DO NOT PROCESS]`.

| Ticket | Form | Result |
|---|---|---|
| UN-7098 | U.S. Person v0.0 | Attached, saved, submitted and verified. A retry left one copy. A resubmission reopened the form and saved the amended answer. |
| UN-7099 | Full EPCI v4.0 | Text, radio and checkbox answers were saved and read back correctly (for example "Commercial, Space"). After a resubmission that set 8 to No, the stale 8a answer was cleared. Jira rejected the **submit** (422, question 16 "Country" is required but has no options); the state was recorded as `failed` with `questions: ["s2.q3f"]`. This script bypassed Atlas validation on purpose. |
| UN-7100 | U.S. Person v0.0 | Full HTTP create flow: server routing, validation, ticket, description, form submitted and verified, DynamoDB snapshot stored. A retry was a no-op. |

Through the HTTP flow, Full EPCI submission is blocked before any ticket is created, because of the Country configuration issue described below.

## Open items for the form owners (UAT)

- `s2.q3f` "Country" is a required dropdown (`cd`) with **no options** and no linked data source. Add the country options, or change its type. Until then, Full EPCI cannot be submitted, and Atlas reports a configuration issue.
- Section 4 "S2 Question #6 Condition" has **no condition** and contains both 6a and question 7. 6a is therefore always shown. Add the `s2.q6 = Yes` condition and move question 7 out of the conditional section.
- Several descriptions use literal `<small>…</small>` markup. Atlas renders it as a note, but Jira shows the tags literally.
- Question `s2.q1` is labelled `1` without a trailing dot. Numbering still works.
