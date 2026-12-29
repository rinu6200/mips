"""Server-side IP-country verification for evaluation questionnaire routing.

The client-reported geolocation is display-only. Routing uses the country of the IP
address the request actually came from, resolved behind a configured number of trusted
reverse proxies (EVAL_TRUSTED_PROXY_HOPS). Each trusted proxy appends the address it
received the request from to X-Forwarded-For, so the client address is found by walking
`hops` entries in from the right of [X-Forwarded-For..., immediate peer]. Entries further
left were supplied by the client and are never trusted.

Without a configured hop count there is no safe way to identify the client, so
verification fails closed. The local development override is honoured only when
ENVIRONMENT=development outside Elastic Beanstalk.
"""

import ipaddress
import os
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx

from config.settings import settings
from utils.logger import logger

LOOKUP_URL = "http://ip-api.com/json/{ip}?fields=status,message,country,countryCode,regionName,city"
LOOKUP_TIMEOUT_SECONDS = 5.0
CACHE_SECONDS = 600
DEV_OVERRIDES = {"US": "United States"}

_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}


class IpVerificationError(Exception):
    def __init__(self, message: str, code: str, status_code: int = 422):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def is_local_development() -> bool:
    on_elastic_beanstalk = os.path.exists("/var/app/current") or os.path.exists("/opt/python")
    return (settings.ENVIRONMENT or "").strip().lower() == "development" and not on_elastic_beanstalk


def is_configured() -> bool:
    return settings.EVAL_TRUSTED_PROXY_HOPS is not None or is_local_development()


def forwarded_chain(headers: Any, peer: Optional[str]) -> List[str]:
    raw = headers.get("x-forwarded-for") or ""
    chain = [part.strip() for part in raw.split(",") if part.strip()]
    if peer:
        chain.append(peer)
    return chain


def client_ip(headers: Any, peer: Optional[str], hops: int) -> str:
    """The address `hops` trusted proxies in from the right of the forwarding chain."""
    chain = forwarded_chain(headers, peer)
    index = len(chain) - 1 - hops
    if hops < 0 or index < 0:
        raise IpVerificationError(
            "Your location could not be verified because the request did not arrive through the expected network path.",
            "ip_chain_too_short",
        )
    candidate = chain[index]
    try:
        return str(ipaddress.ip_address(candidate.split("%")[0]))
    except ValueError:
        raise IpVerificationError("Your location could not be verified (invalid client address).", "ip_invalid")


def _is_public(ip: str) -> bool:
    address = ipaddress.ip_address(ip)
    return address.is_global


async def _lookup(ip: str) -> Dict[str, Any]:
    cached = _cache.get(ip)
    if cached and cached[0] > time.monotonic():
        return cached[1]
    try:
        async with httpx.AsyncClient(timeout=LOOKUP_TIMEOUT_SECONDS) as http:
            response = await http.get(LOOKUP_URL.format(ip=ip))
        data = response.json() if response.status_code == 200 else {}
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning(f"[ip_verification] lookup failed: {exc}")
        data = {}
    code = str(data.get("countryCode") or "").upper()
    if data.get("status") != "success" or len(code) != 2:
        raise IpVerificationError(
            "Your location could not be verified right now. Please retry, or contact Atlas Portal support if it keeps failing.",
            "ip_lookup_failed",
            503,
        )
    result = {
        "countryCode": code,
        "country": data.get("country") or "",
        "location": ", ".join(p for p in (data.get("city"), data.get("regionName"), data.get("country")) if p),
    }
    _cache[ip] = (time.monotonic() + CACHE_SECONDS, result)
    return result


def _dev_override() -> Optional[Dict[str, Any]]:
    if not is_local_development():
        return None
    configured = (settings.EVAL_DEV_GEOLOCATION_COUNTRY or "").strip().upper()
    if not configured:
        return None
    if configured not in DEV_OVERRIDES:
        logger.warning(f"[ip_verification] Ignoring unsupported EVAL_DEV_GEOLOCATION_COUNTRY={configured!r}")
        return None
    logger.warning(f"[ip_verification] DEV ONLY: IP country override active (EVAL_DEV_GEOLOCATION_COUNTRY={configured})")
    return {
        "status": "success",
        "countryCode": configured,
        "country": DEV_OVERRIDES[configured],
        "location": "Development test override",
        "source": "dev_override",
        "verifiedAt": _now(),
    }


async def verify_request_country(headers: Any, peer: Optional[str]) -> Dict[str, Any]:
    """Resolve the requester's IP country on the server. Raises IpVerificationError (fail closed)."""
    override = _dev_override()
    if override:
        return override

    hops = settings.EVAL_TRUSTED_PROXY_HOPS
    if hops is None:
        if not is_local_development():
            logger.error("[ip_verification] EVAL_TRUSTED_PROXY_HOPS is not configured; IP country cannot be verified")
            raise IpVerificationError(
                "Location verification is not configured for this environment. Contact Atlas Portal support.",
                "ip_verification_not_configured",
                503,
            )
        hops = 0

    ip = client_ip(headers, peer, hops)
    if not _is_public(ip):
        if not is_local_development():
            logger.error(f"[ip_verification] resolved a non-public client address (hops={hops}); check EVAL_TRUSTED_PROXY_HOPS")
            raise IpVerificationError(
                "Your location could not be verified. Contact Atlas Portal support if this keeps happening.",
                "ip_not_public",
                503,
            )
        # Local development: the browser and backend share a machine, so ip-api's
        # "caller" lookup returns this machine's own public address.
        ip = ""

    result = await _lookup(ip)
    return {"status": "success", **result, "source": "server", "verifiedAt": _now()}
