"""
Entra ID client-credentials authentication for system-to-system integrations
(e.g. Boomi pushing Teamcenter Product Master changes).

The caller obtains an app-only access token from the MIPS Entra tenant for the
"Starling Integration API" registration and sends it as a Bearer token. Starling
never requests tokens itself, so it holds no secret: it only verifies them.

Verification rules:
  - signing keys come from the configured tenant's fixed JWKS URL, never from
    anything inside the token (deliberately unlike utils/token_verification.py)
  - RS256 only
  - exact iss / aud / tid, exp / nbf checked with a small leeway
  - app-only tokens only: a token carrying `scp` (delegated / user) is rejected
  - the required app role must be present            -> otherwise 403
  - the calling client (`azp`) must be on the allowlist -> otherwise 403
  - any other failure                                  -> 401
  - integration not configured, or keys unreachable    -> 503
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from typing import Optional

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from config.settings import settings
from utils.logger import logger

_LOG_PREFIX = "[integration_auth] [require_integration_client]"
_ALGORITHM = "RS256"
_LEEWAY_SECONDS = 60
_JWKS_TIMEOUT_SECONDS = 10
_JWKS_CACHE_SECONDS = 3600

_bearer = HTTPBearer(auto_error=False)

_jwks_clients: dict[str, jwt.PyJWKClient] = {}
_jwks_lock = threading.Lock()


@dataclass(frozen=True)
class IntegrationConfig:
    tenant_id: str
    audience: str
    allowed_client_ids: frozenset[str]
    required_role: str

    @property
    def issuer(self) -> str:
        return f"https://login.microsoftonline.com/{self.tenant_id}/v2.0"

    @property
    def jwks_url(self) -> str:
        return f"https://login.microsoftonline.com/{self.tenant_id}/discovery/v2.0/keys"


@dataclass(frozen=True)
class IntegrationClient:
    """The authenticated caller, as identified by its verified token."""

    client_id: str  # azp: the caller's app registration client ID
    object_id: Optional[str]  # oid: the caller's service principal
    roles: tuple[str, ...]


def load_integration_config() -> Optional[IntegrationConfig]:
    """Read the integration settings; None when they are incomplete."""
    tenant_id = (settings.INTEGRATION_TENANT_ID or "").strip()
    audience = (settings.INTEGRATION_API_AUDIENCE or "").strip()
    allowed = frozenset(
        cid.strip().lower()
        for cid in (settings.INTEGRATION_ALLOWED_CLIENT_IDS or "").split(",")
        if cid.strip()
    )
    required_role = (settings.INTEGRATION_REQUIRED_ROLE or "").strip()

    if not (tenant_id and audience and allowed and required_role):
        return None

    return IntegrationConfig(
        tenant_id=tenant_id,
        audience=audience,
        allowed_client_ids=allowed,
        required_role=required_role,
    )


def _get_jwks_client(config: IntegrationConfig) -> jwt.PyJWKClient:
    """One cached key client per configured tenant URL."""
    url = config.jwks_url
    with _jwks_lock:
        client = _jwks_clients.get(url)
        if client is None:
            client = jwt.PyJWKClient(
                url,
                cache_keys=True,
                lifespan=_JWKS_CACHE_SECONDS,
                timeout=_JWKS_TIMEOUT_SECONDS,
            )
            _jwks_clients[url] = client
        return client


def _unauthorized(reason: str) -> HTTPException:
    logger.warning(f"{_LOG_PREFIX} 401: {reason}")
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or missing access token",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _forbidden(reason: str) -> HTTPException:
    logger.warning(f"{_LOG_PREFIX} 403: {reason}")
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Caller is not allowed to use this endpoint",
    )


def _unavailable(reason: str) -> HTTPException:
    logger.error(f"{_LOG_PREFIX} 503: {reason}")
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Integration authentication is unavailable",
    )


def verify_integration_token(token: str, config: IntegrationConfig) -> IntegrationClient:
    """Verify an Entra app-only access token against `config`; raises HTTPException."""
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise _unauthorized(f"malformed token header ({type(exc).__name__})")

    if header.get("alg") != _ALGORITHM:
        raise _unauthorized(f"unexpected alg {header.get('alg')!r}")

    try:
        signing_key = _get_jwks_client(config).get_signing_key_from_jwt(token)
    except jwt.PyJWKClientConnectionError as exc:
        raise _unavailable(f"signing keys unreachable ({exc})")
    except jwt.PyJWTError as exc:
        raise _unauthorized(f"no matching signing key ({type(exc).__name__})")

    try:
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=[_ALGORITHM],
            audience=config.audience,
            issuer=config.issuer,
            leeway=_LEEWAY_SECONDS,
            options={"require": ["exp", "nbf", "iss", "aud", "tid", "azp"]},
        )
    except jwt.PyJWTError as exc:
        raise _unauthorized(f"token rejected ({type(exc).__name__})")

    if str(claims.get("tid", "")).lower() != config.tenant_id.lower():
        raise _unauthorized("tenant mismatch")

    if "scp" in claims:
        raise _unauthorized("delegated (user) token, app-only token required")

    client_id = str(claims.get("azp", ""))
    roles = claims.get("roles") or []
    if not isinstance(roles, list):
        roles = []

    if config.required_role not in roles:
        raise _forbidden(f"azp={client_id} lacks role {config.required_role}")

    if client_id.lower() not in config.allowed_client_ids:
        raise _forbidden(f"azp={client_id} not in allowlist")

    return IntegrationClient(
        client_id=client_id,
        object_id=claims.get("oid"),
        roles=tuple(str(r) for r in roles),
    )


def require_integration_client(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
) -> IntegrationClient:
    """FastAPI dependency for integration endpoints."""
    config = load_integration_config()
    if config is None:
        raise _unavailable("INTEGRATION_* settings are not configured")

    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise _unauthorized("missing bearer token")

    client = verify_integration_token(credentials.credentials, config)
    logger.info(f"{_LOG_PREFIX} authenticated azp={client.client_id}")
    return client
