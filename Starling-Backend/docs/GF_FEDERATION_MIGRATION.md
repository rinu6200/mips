# GlobalFoundries Federated Login Migration

This runbook covers migrating existing **local** (email + password) Entra ID
accounts for `@globalfoundries.com` users over to the new **federated** OIDC
sign-in ("Global Foundries Employee" identity provider), at scale, without
losing their existing group memberships, and with Conditional Access MFA
correctly excluded for these users.

## Background

Entra External ID (CIAM) does **not** automatically link a federated sign-in
to an existing local account that shares the same email — attempting to sign
in via the new federated IdP for a user who already has a local account just
surfaces a "this account already exists, enter your password" prompt and logs
them into the **old local account**, abandoning the federation attempt. There
is no supported way to merge the two via the hosted sign-in UI.

Because group membership for these users is manually assigned (there's no
automatic domain → group mapping prior to this change) and tied to the
account's Entra Object ID, simply deleting the old account and letting
federation create a new one would silently drop all of a user's existing
group memberships. This migration flow solves that by exporting memberships
first and automatically restoring them on next login.

## What's already implemented (no action needed)

- `config/group_mapping.py` — `globalfoundries.com` now maps to the
  `EXTERNAL_GROUP_GLOBALFOUNDRIES_COM` group (see `.env.local`). Any new or
  existing GF account is auto-added to this group on login.
- `routes/session.py` (`ensure_user_in_entra_id`) —
  - Merges in any groups recorded in `data/federation_migration_map.json`
    for the user's email, restoring pre-migration memberships automatically
    on first login after their old account is deleted.
  - Sets `companyName = "MYORG"` on the Job Information for any
    `@globalfoundries.com` user (both for brand-new accounts and existing
    ones that don't already have it set).
- `routes/admin.py` (`create-customer-local-account`) — the admin "Create
  Customer" local-account flow also forces `companyName = "MYORG"` for
  `@globalfoundries.com` emails.
- Frontend (`starling` repo) — the internal access-request form now treats
  membership in only the baseline `GlobalFoundriesEmployees` group as
  equivalent to "no groups", so GF users still see the form after being
  auto-added to that group (`src/lib/accountRole.ts`,
  `hasNoEffectiveGroups`).

## Prerequisites

- `.env.local` has a valid `EXTERNAL_GROUP_GLOBALFOUNDRIES_COM` group ID set
  (a **static/assigned** security group — dynamic groups aren't available in
  this tenant). This is the group to exclude from the MFA Conditional Access
  policy (see last step below).
- The app registration behind `EXTERNAL_AZURE_CLIENT_ID` has
  `User.ReadWrite.All` (for reading/deleting users and updating group
  membership) Graph application permissions, with admin consent granted.
- Python venv set up per the main [README.md](../README.md) (`.venv`,
  `requirements.txt` installed).

## Running the migration at scale

All commands below run from the repo root, with the venv activated:

```bash
source .venv/bin/activate
```

### Step 1 — Export current group memberships (read-only, safe)

Discovers every **local** (non-federated) account under `@globalfoundries.com`
and records their current group memberships into
`data/federation_migration_map.json`:

```bash
python scripts/export_federation_group_memberships.py --domain globalfoundries.com
```

To export specific users instead of a whole domain:

```bash
python scripts/export_federation_group_memberships.py \
  --email jane.doe@globalfoundries.com \
  --email john.smith@globalfoundries.com
```

Review `data/federation_migration_map.json` afterward — it's a plain JSON
file keyed by lowercased email, e.g.:

```json
{
  "jane.doe@globalfoundries.com": {
    "objectId": "...",
    "groupIds": ["...", "..."]
  }
}
```

This file is read automatically by `routes/session.py` — no restart or
further action needed for step 2 to take effect; it's already wired in.

### Step 2 — Restore-on-login (already implemented, verify only)

Nothing to run. On each user's first sign-in through the new federated IdP,
`ensure_user_in_entra_id()` will:
1. Create the new federated account (new Object ID).
2. Add them to `EXTERNAL_GROUP_GLOBALFOUNDRIES_COM`.
3. Merge in any groups recorded for their email in
   `federation_migration_map.json`.
4. Set `companyName = "MYORG"`.

You can sanity-check the merge logic for a given email without touching
Entra:

```bash
python3 -c "
from routes.session import get_migrated_groups_for_email
print(get_migrated_groups_for_email('jane.doe@globalfoundries.com'))
"
```

### Step 3 — Delete old local accounts (destructive — review carefully)

Only deletes accounts that have an entry in the migration map from step 1 (so
you can't accidentally delete an account that was never exported).

**Always dry-run first:**

```bash
python scripts/delete_migrated_local_accounts.py --domain globalfoundries.com --dry-run
```

Review the printed list, then actually delete:

```bash
python scripts/delete_migrated_local_accounts.py --domain globalfoundries.com --confirm
```

Entra soft-deletes users (recoverable from **Entra ID → Users → Deleted
users** for 30 days), so this is reversible if something looks wrong
afterward.

### Step 4 — Have affected users sign in again

Once their old local account is deleted, each user should go back to the
sign-in page and choose the **GlobalFoundries** federated option (not the
local email/password option — that account no longer exists). This creates
their new federated account and triggers step 2's auto-restore logic.

### Step 5 — Exclude GF users from MFA Conditional Access (manual, one-time)

This only needs doing once, not per-user:

1. Entra admin center → **Protection → Conditional Access → Policies** →
   open the policy requiring MFA.
2. **Assignments → Users → Exclude** → add the group referenced by
   `EXTERNAL_GROUP_GLOBALFOUNDRIES_COM` (e.g. `GlobalFoundriesEmployees`).
3. Save.

Since step 2 already auto-adds every GF user to this group on login, no
further per-user group management is needed here.

## Verifying a migrated user

```bash
python3 -c "
import asyncio, os
from utils.graph_client import GraphAPIClient

async def main():
    client = GraphAPIClient(
        tenant_id=os.environ['EXTERNAL_AZURE_TENANT_ID'],
        client_id=os.environ['EXTERNAL_AZURE_CLIENT_ID'],
        client_secret=os.environ['EXTERNAL_AZURE_CLIENT_SECRET'],
    )
    user = await client.search_user('jane.doe@globalfoundries.com')
    print(user)
    print(await client.get_user_group_memberships(user['id']))

asyncio.run(main())
"
```

Confirm the new Object ID differs from the one recorded in
`federation_migration_map.json` (proving it's a fresh federated account), and
that the group list matches what was exported.

## Rollback

If a deleted account needs to come back as-is (e.g. a user wasn't ready to
migrate): restore it from **Entra ID → Users → Deleted users** within 30
days. No code changes are needed to roll back — the migration map and group
mapping are purely additive and don't affect accounts that were never
deleted.
