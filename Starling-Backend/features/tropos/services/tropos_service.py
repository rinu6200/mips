"""Calls to Nova's code-translation (Tropos) API."""

from typing import Any, Dict, Optional

from cachetools import TTLCache

from config.settings import settings
from features.tropos.schemas import TroposSubmitRequest
from services.http_client import HttpClient
from utils.graph_client import external_graph_client
from utils.logger import logger

_LOG_PREFIX = "[tropos_service]"
# Nova's docs omit the /api prefix, but anything outside /api redirects to the Nova web console.
_NOVA_PATH = "/api/v1/private/agents/translate"

# Nova refused our credentials. These are configuration problems, not the user's.
_CREDENTIAL_ERROR_IDS = {"unauthorized", "entra_jwt_required"}

# Email -> Entra object ID, so the status page's polling doesn't query Graph every time.
_object_ids: TTLCache = TTLCache(maxsize=1000, ttl=600)


class TroposError(Exception):
    """A Tropos call failed; carries what the route returns to the browser."""

    def __init__(self, status_code: int, error_id: str, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.error_id = error_id
        self.message = message


def _get_client() -> HttpClient:
    if not settings.NOVA_TROPOS_BASE_URL or not settings.NOVA_TROPOS_API_KEY:
        logger.error(f"{_LOG_PREFIX} NOVA_TROPOS_BASE_URL or NOVA_TROPOS_API_KEY is not configured")
        raise TroposError(503, "not_configured", "Tropos is not configured")
    return HttpClient(
        base_url=settings.NOVA_TROPOS_BASE_URL,
        token=settings.NOVA_TROPOS_API_KEY,
        timeout=settings.NOVA_REQUEST_TIMEOUT_SECONDS,
    )


def _to_error(status_code: int, body: Any) -> TroposError:
    body = body if isinstance(body, dict) else {}
    error_id = str(body.get("error_id") or "nova_error")
    message = str(body.get("message") or "The translation service returned an error")

    # Never pass Nova's 401 on: the portal reads any 401 as its own session expiring
    # and sends the user to the login page.
    if status_code == 401 or error_id in _CREDENTIAL_ERROR_IDS:
        return TroposError(502, error_id, "The translation service rejected our credentials")
    if 400 <= status_code < 500:
        return TroposError(status_code, error_id, message)
    return TroposError(502, error_id, message)


async def _get_object_id(user_email: str) -> str:
    """The user's Entra object ID, found the same way sign-in finds the account."""
    key = user_email.strip().lower()
    if key in _object_ids:
        return _object_ids[key]

    user = None
    try:
        # search_user() puts the email in a quoted Graph filter, so double any apostrophes.
        user = await external_graph_client.search_user(key.replace("'", "''"))
    except Exception as exc:
        logger.error(f"{_LOG_PREFIX} Entra lookup failed for {user_email}: {exc}")

    object_id = (user or {}).get("id")
    if not object_id:
        logger.error(f"{_LOG_PREFIX} no Entra object ID for {user_email}")
        raise TroposError(503, "user_lookup_failed", "We couldn't verify your account. Try again later.")

    _object_ids[key] = object_id
    return object_id


async def _get_user_header(user_email: str) -> Dict[str, str]:
    """
    Tell Nova which portal user a service-key call is for. Never call Nova with the service
    key and no user: everyone would share one request list.
    """
    # A personal Nova token (a JWT, for local testing) already identifies its owner,
    # and Nova's public address refuses the header.
    if settings.NOVA_TROPOS_API_KEY.count(".") == 2:
        return {}
    return {"X-Nova-Impersonate-User": await _get_object_id(user_email)}


async def _call_nova(
    method: str, path: str, user_email: str, json: Optional[Dict[str, Any]] = None
) -> Any:
    client = _get_client()
    headers = await _get_user_header(user_email)

    result = await client.request(method, f"{_NOVA_PATH}{path}", json=json, headers=headers)
    status_code, data = result["status_code"], result["data"]

    if not result["success"]:
        logger.error(
            f"{_LOG_PREFIX} {method} {path} failed for {user_email}: "
            f"HTTP {status_code} {result['message']} {str(data)[:500]}"
        )
        raise _to_error(status_code, data)

    if not isinstance(data, (dict, list)):
        # E.g. an HTML page from a proxy or a wrong base URL.
        logger.error(f"{_LOG_PREFIX} {method} {path} returned a non-JSON body: {str(data)[:200]}")
        raise TroposError(502, "nova_error", "The translation service returned an unexpected response")

    return data


async def submit_request(payload: TroposSubmitRequest, user_email: str) -> Any:
    return await _call_nova("POST", "/session", user_email, json=payload.model_dump(exclude_none=True))


async def list_requests(user_email: str) -> Any:
    return await _call_nova("GET", "/sessions", user_email)


async def get_request(session_id: str, user_email: str) -> Any:
    return await _call_nova("GET", f"/session/{session_id}", user_email)


async def cancel_request(session_id: str, user_email: str) -> Any:
    return await _call_nova("POST", f"/session/{session_id}/cancel", user_email)


async def get_artifact(session_id: str, user_email: str) -> Any:
    return await _call_nova("GET", f"/session/{session_id}/artifacts", user_email)
