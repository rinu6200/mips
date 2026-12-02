"""
Step 3 (destructive) of the local-account -> federated-account migration flow.

Deletes the OLD local Entra ID accounts for emails already recorded in
data/federation_migration_map.json (i.e. already exported by
scripts/export_federation_group_memberships.py), so that those users can sign in
fresh via the new federated IdP without hitting the "account already exists"
collision.

Entra soft-deletes users (recoverable from the Deleted Users / Deleted Items
blade for up to 30 days), but this still touches real production accounts -
ALWAYS run with --dry-run first and review the printed list before --confirm.

Usage:
    # Preview only, no deletions:
    python scripts/delete_migrated_local_accounts.py --domain globalfoundries.com --dry-run

    # Actually delete (only emails that have a migration map entry):
    python scripts/delete_migrated_local_accounts.py --domain globalfoundries.com --confirm
"""
import argparse
import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv
load_dotenv(ROOT / ".env.local")

import os
import httpx
from utils.graph_client import GraphAPIClient

MAP_PATH = ROOT / "data" / "federation_migration_map.json"


def _load_map() -> dict:
    if not MAP_PATH.exists():
        print(f"No migration map found at {MAP_PATH}. Run the export script first.")
        return {}
    with open(MAP_PATH, "r") as f:
        return json.load(f)


async def delete_user(client: GraphAPIClient, object_id: str) -> bool:
    token = await client.get_app_token()
    async with httpx.AsyncClient(timeout=15.0) as http:
        response = await http.delete(
            f"{client.base_url}/users/{object_id}",
            headers={"Authorization": f"Bearer {token}"},
        )
        return response.status_code == 204


async def run(domain: str, confirm: bool) -> None:
    migration_map = _load_map()
    domain = domain.strip().lower()
    entries = {
        email: entry
        for email, entry in migration_map.items()
        if email.endswith(f"@{domain}")
    }

    if not entries:
        print(f"No migration map entries found for @{domain}. Nothing to do.")
        return

    print(f"Found {len(entries)} migrated-and-exported account(s) for @{domain}:")
    for email, entry in entries.items():
        print(f"  - {email} (object {entry['objectId']}, {len(entry.get('groupIds', []))} group(s))")

    if not confirm:
        print("\nDry run only - no accounts were deleted. Re-run with --confirm to actually delete them.")
        return

    client = GraphAPIClient(
        tenant_id=os.environ["EXTERNAL_AZURE_TENANT_ID"],
        client_id=os.environ["EXTERNAL_AZURE_CLIENT_ID"],
        client_secret=os.environ["EXTERNAL_AZURE_CLIENT_SECRET"],
    )

    print("\nDeleting...")
    for email, entry in entries.items():
        ok = await delete_user(client, entry["objectId"])
        status = "OK (soft-deleted)" if ok else "FAILED"
        print(f"  [{status}] {email} (object {entry['objectId']})")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--domain", required=True, help="Email domain to delete migrated local accounts for, e.g. globalfoundries.com")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--dry-run", action="store_true", help="List what would be deleted, without deleting anything.")
    group.add_argument("--confirm", action="store_true", help="Actually delete the accounts listed in the migration map.")
    args = parser.parse_args()

    asyncio.run(run(args.domain, confirm=args.confirm))


if __name__ == "__main__":
    main()
