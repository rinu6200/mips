# "What's New" feed (STARLINGEX-747)

The dashboard's **What's New** card shows signed-in users updates about their portal
requests. Those are support tickets, evaluation requests and training requests. The
backend code lives in `features/notifications/`. The frontend lives in
`src/components/dashboard/WhatsNewCard.tsx` and `src/hooks/useNotifications.ts`.

Scope of this release: **ticket/request notifications only.** Download Hub and Knowledge
Hub updates are future scope (see below).

> **Open naming question (pending client decision).** The header's **What's New** link
> opens the product release notes (`ReleaseNotesModal`) and is unrelated to this
> feature. The dashboard card currently uses the same title, which may confuse users.
> The title is a single string in `WhatsNewCard.tsx` (`CardTitle` and the card's
> `aria-label`), so renaming it is a one-line change once the client chooses a heading.

## Architecture

| Piece | File | Role |
| --- | --- | --- |
| Repository | `services/notification_repo.py` | DynamoDB access; every call is keyed by the owner email |
| Feed service | `services/notification_service.py` | `publish_notification()` (any module), feed reads, read state, visit tracking, provider/filter registry |
| Ticket publisher | `services/ticket_publisher.py` | Called from `ActivityLogger.send_email_notification` |
| Routes | `routes.py` | `/api/notifications*` |

### Ticket notifications

Every portal ticket event already goes through `ActivityLogger.log()`. That covers
comments, status transitions (including evaluation approve, decline and send-back via
`approval_service`), creation of support, evaluation and training requests, and
attachment uploads.

After `send_email_notification()` resolves the email recipients (TO, CC and BCC), the
ticket publisher stores one in-app item per activity for each of those recipients,
plus anyone @mentioned. The person who performed the action is excluded. The feed
therefore follows exactly the same recipient routing and public/internal comment rules
as the emails, with no duplicated business logic.

Only meaningful changes are published:

| Category | Trigger |
| --- | --- |
| `ticket_created` | Request created (agents notified per their notification preferences) |
| `request_approved` / `request_rejected` / `request_sent_back` / `ticket_status` | Status transition, classified by target status |
| `ticket_comment` | Comment (internal notes are visible to agents only) |
| `ticket_mention` | @mention (replaces the comment item for that user) |
| `ticket_attachment` | Attachments-tab upload (GTC files are never published) |
| `ticket_assigned`, `ticket_priority` | Assignee (agents only) and priority changes |

Description, summary, watcher, label, email-list, internal-priority and product changes
are not published. Neither are GTC views/downloads or deletions.

Publishing never interrupts ticket workflows or emails.
`publish_ticket_activity_notifications()` catches and logs every error. It runs after
recipients are resolved and before the email is dispatched.

### Adding another source (future integrations)

- **Push:** call `publish_notification(recipients, {...})` when the event happens. Then
  add the source to `KNOWN_SOURCES` and to the frontend `NotificationSource` type and
  filter tabs.
- **Pull:** register a provider with `register_pull_provider()`. Call
  `sync_pull_providers(session)` from a suitable trigger (for example, the visit
  endpoint).
- **Access that can change after publishing:** register a read-time check with
  `register_source_filter()`. It is applied to items and to unread counts.

## Data model: tables `starling-user-notifications` / `prod-starling-user-notifications`

| Attribute | Notes |
| --- | --- |
| `pk` (partition key, S) | Lower-cased owner email, always taken from the authenticated session (never from the client) |
| `sk` (sort key, S) | `N#<created_at>#<dedupe_key>` for notifications; `STATE#visit` for visit tracking |
| `source`, `category`, `title`, `message`, `url`, `resource_type`, `resource_id`, `actor_name`, `created_at` | Display data (`url` must be app-relative) |
| `visibility` | `all` or `internal` (agents only) |
| `restricted` | Ticket carries the `restricted_org` label |
| `read_at` | Absent = unread |
| `ttl` | Epoch seconds; retention `USER_NOTIFICATIONS_RETENTION_DAYS` (default 90) |

The key attribute names are defined once in `notification_repo.py` (`PARTITION_KEY = "pk"`,
sort key `sk`). They must match the provisioned tables; any mismatch makes every
DynamoDB call fail with `ValidationException`.

**Deduplication.** Items are written with `attribute_not_exists(sk)`. The `dedupe_key`
is the ticket `activity_id`, so reprocessing the same activity never creates a second
item. A user who is both a recipient and @mentioned gets a single (mention) item.

**"Since your last visit".** `POST /api/notifications/visit` stores `last_visit_at` and
`previous_visit_at` server-side, so this works across devices and doesn't rely on
`localStorage`. Reloads within 30 minutes count as the same visit. Items newer than
`previous_visit_at` are flagged `isNew`. Read/unread is tracked per item, so the feed
does not rely on a last-login timestamp.

## Configuration

| Variable | Staging | Production | Notes |
| --- | --- | --- | --- |
| `DYNAMODB_USER_NOTIFICATIONS_TABLE` | `starling-user-notifications` | `prod-starling-user-notifications` | Code default is `starling-user-notifications` |
| `USER_NOTIFICATIONS_RETENTION_DAYS` | `90` (optional) | `90` (optional) | TTL applied to new items |
| `AWS_REGION` | `us-west-2` | `us-west-2` | Already required by the backend; the repository raises if it is unset |

The variables are read through `config/settings.py` (pydantic settings: process
environment, `.env.local` or `.env`). In Elastic Beanstalk they come from
**Environment properties** or from the Secrets Manager secret named by
`SECRETS_MANAGER_SECRET_ID`.

**Credentials.** Nothing is hardcoded. If both `AWS_ACCESS_KEY_ID` and
`AWS_SECRET_ACCESS_KEY` are present in the environment, they are used, which is the
same pattern as the other repositories. Otherwise boto3 uses its default chain, which on
Elastic Beanstalk is the EC2 instance profile (`aws-elasticbeanstalk-ec2-role`). To use
the instance role in staging and production, make sure neither the environment
properties nor the Secrets Manager secret defines static AWS keys. No frontend
environment variables are required.

## Provisioning (staging and production)

**Status (verified read-only on 2026-12-18):** both tables already exist in `us-west-2`
with `pk` (S, HASH) and `sk` (S, RANGE). **Do not recreate them.** The commands below
are for re-creating the setup in a new environment only.

```bash
aws dynamodb create-table \
  --region us-west-2 \
  --table-name starling-user-notifications \
  --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S \
  --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST

aws dynamodb update-time-to-live \
  --region us-west-2 \
  --table-name starling-user-notifications \
  --time-to-live-specification Enabled=true,AttributeName=ttl
```

For production, use `prod-starling-user-notifications`. Point-in-time recovery is
recommended there.

### IAM: required permissions

The backend needs `dynamodb:GetItem`, `dynamodb:PutItem`, `dynamodb:UpdateItem` and
`dynamodb:Query` on both table ARNs:

- `arn:aws:dynamodb:us-west-2:631394011442:table/starling-user-notifications`
- `arn:aws:dynamodb:us-west-2:631394011442:table/prod-starling-user-notifications`

`DeleteItem`, `Scan` and index permissions are not needed.

> **Action required:** `StarlingEvalRequestVersionsPolicy` (v11, attached to
> `aws-elasticbeanstalk-ec2-role` and `starling-backend-dev`) already lists both table
> ARNs. It allows `GetItem`, `PutItem` and `Query`, but **not `dynamodb:UpdateItem`**.
> IAM policy simulation confirms `UpdateItem` is `implicitDeny` for the instance role.
> Add `dynamodb:UpdateItem` for both notification table ARNs. Without it, marking items
> read and "Mark all as read" fail with HTTP 503 and the UI rolls back. Listing,
> publishing and visit tracking still work.

## Error handling

| Failure | Behavior |
| --- | --- |
| Table missing (`ResourceNotFoundException`), IAM denial (`AccessDeniedException`) or key-schema mismatch (`ValidationException`) on **GET /api/notifications** | `200` with `available: false`; the card shows "Updates are not available yet"; warning logged |
| Same, on **POST /api/notifications/visit** | `200` with `previousVisitAt: null`; warning logged |
| Same, on **POST /read** or **/read-all** | `503`, so the UI rolls back its optimistic update; error logged |
| Any failure while publishing ticket events | Logged and swallowed; ticket workflows and emails continue. After a configuration error the remaining recipients of that event are skipped, so the error is logged only once per event |
| Other unexpected errors | `500` (`GET`/`visit`/`read`), logged |

Notification logs contain only the AWS error code (for example
`ClientError(AccessDeniedException)`), never AWS error messages, which can include
account ids and role ARNs. They never contain credentials, session tokens or recipient
email addresses.

## Staging verification checklist

Configuration (Elastic Beanstalk staging environment):
- [ ] `AWS_REGION=us-west-2` is set.
- [ ] `DYNAMODB_USER_NOTIFICATIONS_TABLE=starling-user-notifications` is set. If
      omitted, the default has the same value.
- [ ] `USER_NOTIFICATIONS_RETENTION_DAYS=90`, if set.
- [ ] Neither the environment properties nor the Secrets Manager secret sets
      `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`, so the instance profile is used.
- [ ] The environment's IAM instance profile is `aws-elasticbeanstalk-ec2-role`
      (Configuration ? Service access / Security).

AWS:
- [x] Table `starling-user-notifications` exists in `us-west-2` with `pk` (S, HASH) and
      `sk` (S, RANGE). Verified read-only.
- [ ] TTL is enabled on attribute `ttl` (Console ? table ? Additional settings ? Time to
      Live). It couldn't be read with the dev user.
- [x] `StarlingEvalRequestVersionsPolicy` lists the table ARN and is attached to
      `aws-elasticbeanstalk-ec2-role`.
- [ ] **`dynamodb:UpdateItem` added to `StarlingEvalRequestVersionsPolicy`** for both
      notification table ARNs. Then confirm with the IAM policy simulator (role
      `aws-elasticbeanstalk-ec2-role`; actions GetItem, PutItem, UpdateItem, Query; the
      table ARN): all four should be **allowed**.

Application (after deploying this branch to staging):
- [ ] `GET /api/notifications` (signed in) returns `"available": true`. If it returns
      `false`, check the logs for `[notifications.routes] Notification store unavailable:
      ClientError(<code>)`.
- [ ] `POST /api/notifications/visit` returns `{"previousVisitAt": ...}`, which is null
      on the first visit.
- [ ] No `[notifications.` errors in the logs after the end-to-end test below.

### First notification end-to-end

You need two staging accounts: a **customer** (the requester) and an **agent**.

1. Sign in as the customer and open `/dashboard`. The **What's New** card shows "You're
   all caught up". This first load also records the customer's visit.
2. As the customer, create a support request (or use an existing one you reported).
   Note the key, e.g. `UN-123`.
3. In another browser or private window, sign in as the agent and open
   `/tickets/UN-123`. Add a **public** reply, or change the status. Make the change in
   the portal, not in Jira directly, because Jira-side changes aren't captured.
4. Back as the customer, reload `/dashboard`, or refocus the tab after a minute. Expect
   an unread item: "New reply on UN-123 from <agent>" (or "UN-123 moved to <status>"),
   with the unread dot, a "1 unread" badge and a "Requests" source label.
5. Click the item. It opens `/tickets/UN-123` and is marked read: the unread count
   drops. This step needs `UpdateItem`; without it the item flips back to unread.
6. Negative checks:
   - An **internal** note from the agent must not appear for the customer.
   - A third customer who isn't on the ticket sees nothing.
   - The agent's own action never appears in the agent's feed.
7. Optional: in the DynamoDB console, query `starling-user-notifications` with
   `pk = <customer email in lower case>`. You should see an `N#?` item (with `ttl` and,
   after step 5, `read_at`) and a `STATE#visit` item.

If no item appears in step 4:
- Check the backend logs for `[notifications.service] Failed to store notification ?
  ClientError(<code>)` or `[notifications.ticket_publisher]`.
- Confirm the activity produced an email. Events that skip email also skip the feed.

Rollback: remove the router and the hook in `ActivityLogger`. The tables can be kept,
since no other feature reads them.

## API

All endpoints require the `user_session` cookie. No user, customer or ticket identifier
is accepted from the client to decide ownership.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/notifications?limit=20&cursor=&source=tickets&unreadOnly=false` | `{items, nextCursor, unreadCount, previousVisitAt, available}`; `limit` ≤ 50 |
| POST | `/api/notifications/read` | `{ids: [...]}` (1–100 ids) |
| POST | `/api/notifications/read-all` | |
| POST | `/api/notifications/visit` | Records the visit; returns `{previousVisitAt}` |

## Security

- Reads and writes only touch the partition of the session email, so one user can never
  read or modify another user's or another customer's items. Cursors are validated and
  re-scoped to the caller.
- Read-time rules are applied to items **and** unread counts:
  - `internal` items (internal notes, assignment) are shown to agents only.
  - `restricted_org` tickets are hidden from agents outside `RESTRICTED_ORG_AGENT_GROUP`.
    This mirrors `fetch_ticket_detail`; customers keep seeing their own tickets.
- Destinations are app-relative (`/tickets/<key>`). They are validated when published
  and again in the browser, and the ticket page runs its normal authorization, so a
  notification can't bypass it.
- During impersonation the feed is read-only: read state and visit tracking are not
  changed.

## Known limitations

- Changes made directly in Jira (outside the portal) are not captured. The only Jira
  webhook (`/api/jira/webhook`) handles issue links, so those changes produce neither
  emails nor feed items. Capturing them needs a Jira webhook for issue/comment events
  that calls `ActivityLogger.log()`.
- Events logged with `skip_email=True` don't appear in the feed (same as email). To show
  portal-only events, call the publisher for those events with an explicit recipient
  list.
- Items exist only for events after deployment and after the table is provisioned.
- Recipients come from the email routing at event time. If someone later loses access
  to a ticket (for example, a removed watcher), existing items remain until they expire.
  Opening them still runs the ticket's authorization check.

## Future scope

### Download Hub

**Current limitation.** Download Hub entitlements come from FNO (live entitlement-orders
API) and, for MIPS sites, from the `starling-mips-entitlements` /
`starling-mips-products` DynamoDB tables. Both are scoped by the user's site IDs from
`get_account_ids_from_groups()`. Neither source records **when** a product became
available to a user:
- The normalized FNO data has expiration/support-end dates only; the line-item
  `startDate` is not exposed.
- The MIPS tables expose only `DeliverablePostedDate` on some components.
- FNO calls are live and uncached, so scanning every site on each request is too
  expensive.

There is therefore no reliable "newly available to this user" signal today.

**Possible approaches** (all reuse the existing entitlement logic in `routes/fno.py`):
1. **Entitlement snapshot diff.** On a throttled per-user sync (for example, on
   dashboard visit), compute the user's entitled products per site. Compare them with
   a snapshot stored as a `STATE#` item in this table, and publish newly added
   products. Register a source filter that hides items once a product leaves the
   latest snapshot. This needs a shared server-side "entitled products for site"
   function, extracted from `/fno/atlas/entitlement-orders-paginated`. It detects new
   entitlements, but not new versions of already-entitled products.
2. **Publish at the source.** When entitlements or deliverables are written (FNO sync
   job, MIPS product/component ingestion), record a grant date or posted date and call
   `publish_notification()` for the affected site's users. This is more precise, but it
   needs a reliable site-to-users lookup and a change to the ingestion pipeline.
3. **Expose dates.** Add FNO line-item `startDate` / activation dates and a consistent
   `DeliverablePostedDate` to the normalized entitlement data, then treat items newer
   than the user's previous visit as new.

Whichever approach is chosen, titles must only name products the user is currently
entitled to, and links should go to `/download-hub?siteId=<site>`, which re-runs the
site entitlement check.

### Knowledge Hub

Articles (`/api/articles/index`) carry `LastPublishedDate`, but there is no per-user
article entitlement today. Once access rules exist, a pull provider can publish newly
published articles and register a source filter that applies those rules at read time.
