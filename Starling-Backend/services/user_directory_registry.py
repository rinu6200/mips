"""
Cached, read-only views of the people directories used to resolve legacy
comment authors (see utils/comment_author_matching.py):

- Entra users   (DynamoDB ``starling-entra-users``: {id, displayName, email})  -> email -> displayName
- JSM agents    (DynamoDB ``starling-jsm-agents`` via DynamoDbService.get_all_agents)
- Org members   (Jira ``/rest/servicedeskapi/organization/{id}/user``), cached per org id

Each dataset is loaded at most once per TTL window, including on failure: a
missing table or a Jira error logs a warning and caches an empty result so the
cost is bounded to one attempt per window rather than one per request. Nothing
here ever raises to the caller.

Modelled on configurator/ip_names.py IpNamesRegistry, but async: that class
holds a threading.RLock, which must not be held across an ``await``.
"""

import asyncio
import time
from typing import Any, Awaitable, Callable, Dict, List, Optional, Set

import aioboto3
from cachetools import TTLCache

from config.settings import settings
from services.dynamo_db_service import DynamoDbService
from utils.comment_author_matching import build_entra_name_index, is_email_shaped
from utils.logger import logger

_CACHE_TTL_SECONDS = 300
_ORG_CACHE_SIZE = 256
_SNAPSHOT_KEY = "snapshot"

ScanEntra = Callable[[], Awaitable[List[Dict[str, Any]]]]
FetchAgents = Callable[[], Awaitable[List[Dict[str, Any]]]]


def is_usable_agent_record(record: Any) -> bool:
    """
    Same predicate as the /jira/get-all-agents route: real agent records carry no
    ``accountType`` at all, so only an explicit non-atlassian type excludes one.
    Additionally requires an email, since that is what the record is used for.
    """
    if not isinstance(record, dict):
        return False
    account_type = record.get("accountType")
    if account_type and account_type != "atlassian":
        return False
    return is_email_shaped(record.get("email"))


async def _scan_entra_table() -> List[Dict[str, Any]]:
    session = aioboto3.Session()
    async with session.resource("dynamodb", region_name=settings.AWS_REGION) as dynamodb:
        table = await dynamodb.Table(settings.DYNAMODB_ENTRA_USERS_TABLE)
        response = await table.scan()
        items = list(response.get("Items", []))
        while "LastEvaluatedKey" in response:
            response = await table.scan(ExclusiveStartKey=response["LastEvaluatedKey"])
            items.extend(response.get("Items", []))
        return items


async def _fetch_agents() -> List[Dict[str, Any]]:
    return await DynamoDbService().get_all_agents()


class UserDirectoryRegistry:
    def __init__(
        self,
        scan_entra: Optional[ScanEntra] = None,
        fetch_agents: Optional[FetchAgents] = None,
        ttl_seconds: int = _CACHE_TTL_SECONDS,
    ) -> None:
        self._scan_entra = scan_entra or _scan_entra_table
        self._fetch_agents = fetch_agents or _fetch_agents
        self._entra_cache: TTLCache = TTLCache(maxsize=1, ttl=ttl_seconds)
        self._agents_cache: TTLCache = TTLCache(maxsize=1, ttl=ttl_seconds)
        self._org_cache: TTLCache = TTLCache(maxsize=_ORG_CACHE_SIZE, ttl=ttl_seconds)
        self._entra_lock = asyncio.Lock()
        self._agents_lock = asyncio.Lock()
        self._org_lock = asyncio.Lock()

    async def _get_entra_snapshot(self) -> "tuple[Dict[str, str], Dict[str, Set[str]]]":
        """(email -> displayName, normalized name -> {emails}), loaded by one scan and cached together."""
        cached = self._entra_cache.get(_SNAPSHOT_KEY)
        if cached is not None:
            return cached
        async with self._entra_lock:
            cached = self._entra_cache.get(_SNAPSHOT_KEY)
            if cached is not None:
                return cached
            by_email: Dict[str, str] = {}
            started = time.monotonic()
            try:
                for item in await self._scan_entra():
                    if not isinstance(item, dict):
                        continue
                    email = item.get("email")
                    display_name = item.get("displayName")
                    if is_email_shaped(email) and isinstance(display_name, str) and display_name.strip():
                        by_email[email.strip().lower()] = display_name.strip()
                logger.info(
                    f"[user-directory] Loaded {len(by_email)} Entra users from "
                    f"{settings.DYNAMODB_ENTRA_USERS_TABLE} in {time.monotonic() - started:.2f}s"
                )
            except Exception as e:
                logger.warning(
                    f"[user-directory] Could not load Entra users from "
                    f"{settings.DYNAMODB_ENTRA_USERS_TABLE}; caching empty for {_CACHE_TTL_SECONDS}s: {e}"
                )
            snapshot = (by_email, build_entra_name_index(by_email))
            self._entra_cache[_SNAPSHOT_KEY] = snapshot
            return snapshot

    async def get_entra_by_email(self) -> Dict[str, str]:
        """``email (lower) -> displayName`` for every Entra user with both fields."""
        return (await self._get_entra_snapshot())[0]

    async def get_entra_by_name(self) -> Dict[str, Set[str]]:
        """``normalized displayName -> {emails}`` over the whole directory (same scan as above)."""
        return (await self._get_entra_snapshot())[1]

    async def get_agent_records(self) -> List[Dict[str, Any]]:
        """JSM agent records that carry an email (see is_usable_agent_record)."""
        cached = self._agents_cache.get(_SNAPSHOT_KEY)
        if cached is not None:
            return cached
        async with self._agents_lock:
            cached = self._agents_cache.get(_SNAPSHOT_KEY)
            if cached is not None:
                return cached
            agents: List[Dict[str, Any]] = []
            try:
                raw = await self._fetch_agents()
                if isinstance(raw, list):
                    agents = [a for a in raw if is_usable_agent_record(a)]
            except Exception as e:
                logger.warning(f"[user-directory] Could not load JSM agents; caching empty: {e}")
            self._agents_cache[_SNAPSHOT_KEY] = agents
            return agents

    async def get_org_member_records(self, org_id: str, jira_client: Any) -> List[Dict[str, Any]]:
        """Members of one JSM organization, cached per org id."""
        key = str(org_id)
        cached = self._org_cache.get(key)
        if cached is not None:
            return cached
        async with self._org_lock:
            cached = self._org_cache.get(key)
            if cached is not None:
                return cached
            members: List[Dict[str, Any]] = []
            try:
                result = await jira_client.get_organization_users(key)
                if isinstance(result, dict):
                    if result.get("error"):
                        logger.warning(f"[user-directory] Organization {key} users error: {result['error']}")
                    members = [m for m in result.get("values", []) if isinstance(m, dict)]
            except Exception as e:
                logger.warning(f"[user-directory] Could not load organization {key} users; caching empty: {e}")
            self._org_cache[key] = members
            return members


_registry: Optional[UserDirectoryRegistry] = None


def get_user_directory_registry() -> UserDirectoryRegistry:
    global _registry
    if _registry is None:
        _registry = UserDirectoryRegistry()
    return _registry
