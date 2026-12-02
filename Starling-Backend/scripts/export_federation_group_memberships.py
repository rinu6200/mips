"""
Export step of the local-account -> federated-account migration flow.

For a given list of emails (or all local/non-federated accounts under a given
domain), records each user's current Entra ID group memberships into
data/federation_migration_map.json, keyed by lowercased email.

This mapping is read by routes/session.py (ensure_user_in_entra_id) to restore
group memberships automatically when a brand-new federated account is created
for the same email after the old local account is deleted.

Usage:
    python scripts/export_federation_group_memberships.py --email sidharrth.gandhi@globalfoundries.com
    python scripts/export_federation_group_memberships.py --domain globalfoundries.com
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


def _load_existing_map() -> dict:
    if MAP_PATH.exists():
        with open(MAP_PATH, "r") as f:
            return json.load(f)
    return {}


def _save_map(data: dict) -> None:
    MAP_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(MAP_PATH, "w") as f:
        json.dump(data, f, indent=2, sort_keys=True)


async def discover_local_account_emails_for_domain(client: GraphAPIClient, domain: str) -> list[str]:
    """
    Find all LOCAL (non-federated) accounts whose mail ends with @domain.
    "Local" means their signed-in identity is an emailAddress identity issued by
    this tenant (the local-account issuer), as opposed to a federated/social IdP.
    """
    token = await client.get_app_token()
    domain = domain.strip().lower()
    local_issuer = os.environ.get("EXTERNAL_LOCAL_ACCOUNT_ISSUER", "starlingext.onmicrosoft.com")

    emails: list[str] = []
    params = {
        "$select": "id,mail,userPrincipalName,identities,userType",
        "$top": "100",
        "$filter": f"endswith(mail,'{domain}')",
    }
    next_link = None

    async with httpx.AsyncClient(timeout=20.0) as http:
        while True:
            url = next_link or f"{client.base_url}/users"
            response = await http.get(
                url,
                params=params if not next_link else {},
                headers={"Authorization": f"Bearer {token}", "ConsistencyLevel": "eventual"},
            )
            if response.status_code != 200:
                print(f"  [ERROR] Failed to list users for domain {domain}: {response.text}")
                break

            data = response.json()
            for user in data.get("value", []):
                mail = (user.get("mail") or "").strip().lower()
                if not mail.endswith(f"@{domain}"):
                    continue
                identities = user.get("identities") or []
                is_local = any(
                    isinstance(i, dict)
                    and i.get("signInType") == "emailAddress"
                    and i.get("issuer") == local_issuer
                    for i in identities
                )
                if is_local:
                    emails.append(mail)

            next_link = data.get("@odata.nextLink")
            if not next_link:
                break

    return emails


async def export_for_emails(emails: list[str]) -> dict:
    client = GraphAPIClient(
        tenant_id=os.environ["EXTERNAL_AZURE_TENANT_ID"],
        client_id=os.environ["EXTERNAL_AZURE_CLIENT_ID"],
        client_secret=os.environ["EXTERNAL_AZURE_CLIENT_SECRET"],
    )

    migration_map = _load_existing_map()

    for email in emails:
        normalized = email.strip().lower()
        user = await client.search_user(normalized)
        if not user:
            print(f"  [SKIP] No Entra user found for {normalized}")
            continue

        user_id = user.get("id")
        memberships = await client.get_user_group_memberships(user_id)
        migration_map[normalized] = {
            "objectId": user_id,
            "groupIds": memberships,
        }
        print(f"  [OK] {normalized} -> object {user_id} -> {len(memberships)} group(s): {memberships}")

    _save_map(migration_map)
    print(f"\nSaved migration map to {MAP_PATH}")
    return migration_map


async def export_for_domain(domain: str) -> dict:
    client = GraphAPIClient(
        tenant_id=os.environ["EXTERNAL_AZURE_TENANT_ID"],
        client_id=os.environ["EXTERNAL_AZURE_CLIENT_ID"],
        client_secret=os.environ["EXTERNAL_AZURE_CLIENT_SECRET"],
    )
    print(f"Discovering local (non-federated) accounts for @{domain} ...")
    emails = await discover_local_account_emails_for_domain(client, domain)
    print(f"Found {len(emails)} local account(s) for @{domain}: {emails}\n")
    if not emails:
        return {}
    return await export_for_emails(emails)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", action="append", default=[], help="Specific email(s) to export. Can be passed multiple times.")
    parser.add_argument("--domain", default=None, help="Export all local (non-federated) accounts for this email domain.")
    args = parser.parse_args()

    if not args.email and not args.domain:
        parser.error("Provide at least one --email or a --domain")

    if args.domain:
        asyncio.run(export_for_domain(args.domain))
    if args.email:
        asyncio.run(export_for_emails(args.email))


if __name__ == "__main__":
    main()

