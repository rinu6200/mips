"""
JWT Token Verification for Azure AD
Port of TypeScript tokenVerification.ts
"""

import jwt
from jwt import PyJWKClient
from typing import Dict, Any, FrozenSet, List, NamedTuple, Optional, Union, Iterable
from config.settings import settings
from utils.logger import logger
from utils.graph_client import external_graph_client, resolve_graph_client_and_user_for_email
import re

# Cache for JWKS clients per JWKS URI
jwks_clients: Dict[str, PyJWKClient] = {}

_TENANT_ID = (
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
)
# v2 issuers. The CIAM alternative is one DNS label so a suffix such as
# evil.ciamlogin.com.attacker.example cannot match.
_V2_ISSUER = re.compile(
    rf"^https://(?P<host>login\.microsoftonline\.com|(?P<ciam>[A-Za-z0-9-]+)\.ciamlogin\.com)"
    rf"/(?P<tenant>{_TENANT_ID})/v2\.0/?$",
    re.IGNORECASE,
)
# v1 access tokens. Keys are published on login.microsoftonline.com, not on sts.windows.net.
_V1_ISSUER = re.compile(
    rf"^https://sts\.windows\.net/(?P<tenant>{_TENANT_ID})/?$",
    re.IGNORECASE,
)


# Claims every token must carry (INC1570589)
REQUIRED_CLAIMS = ["iss", "aud", "tid", "exp", "nbf"]


def get_trusted_tenant_id() -> str:
    """Return the only tenant whose tokens are accepted, from server configuration."""
    tenant_id = (settings.EXTERNAL_AZURE_TENANT_ID or "").strip().lower()
    if not tenant_id:
        raise ValueError("EXTERNAL_AZURE_TENANT_ID is not configured")
    return tenant_id


def trusted_id_token_issuers() -> FrozenSet[str]:
    """The exact issuer of ID tokens from our tenant."""
    tenant_id = get_trusted_tenant_id()
    return frozenset({f"https://{tenant_id}.ciamlogin.com/{tenant_id}/v2.0"})


def trusted_access_token_issuers() -> FrozenSet[str]:
    """Exact issuers of access tokens from our tenant (CIAM v2, Entra v2, Entra v1)."""
    tenant_id = get_trusted_tenant_id()
    return trusted_id_token_issuers() | {
        f"https://login.microsoftonline.com/{tenant_id}/v2.0",
        f"https://sts.windows.net/{tenant_id}/",
    }


def require_trusted_issuer(issuer: Any, trusted: FrozenSet[str]) -> str:
    """Return the issuer only if it exactly matches configuration. Run before fetching keys.

    A Microsoft host is not enough: every Entra customer shares those hosts.
    """
    if not isinstance(issuer, str) or issuer not in trusted:
        logger.warning(f"Rejected token from untrusted issuer: {str(issuer)[:200]!r}")
        raise ValueError("Untrusted token issuer")
    return issuer


def require_trusted_tenant(payload: Dict[str, Any]) -> None:
    """Raise if a verified token's tid is not the configured tenant."""
    if payload.get("tid") != get_trusted_tenant_id():
        logger.warning(f"Rejected token from untrusted tenant: {str(payload.get('tid'))[:64]!r}")
        raise ValueError("Untrusted token tenant")


class EntraIssuer(NamedTuple):
    """Issuer claim that passed the trusted-authority check, plus its key URL."""

    issuer: str
    tenant_id: str
    jwks_uri: str


def parse_entra_issuer(issuer: str) -> EntraIssuer:
    """Accept an Entra issuer and return the tenant id and a constructed JWKS URL.

    The URL is built from a fixed host and the tenant id. It is never the raw
    ``iss`` string with a path appended, so a caller cannot choose where keys
    are downloaded from.
    """
    if not isinstance(issuer, str) or not issuer.strip():
        raise ValueError("Token missing issuer claim")

    candidate = issuer.strip()
    v2_match = _V2_ISSUER.fullmatch(candidate)
    if v2_match:
        host = v2_match.group("host").lower()
        tenant_id = v2_match.group("tenant").lower()
        return EntraIssuer(
            issuer=candidate,
            tenant_id=tenant_id,
            jwks_uri=f"https://{host}/{tenant_id}/discovery/v2.0/keys",
        )

    v1_match = _V1_ISSUER.fullmatch(candidate)
    if v1_match:
        tenant_id = v1_match.group("tenant").lower()
        return EntraIssuer(
            issuer=candidate,
            tenant_id=tenant_id,
            jwks_uri=f"https://login.microsoftonline.com/{tenant_id}/discovery/v2.0/keys",
        )

    raise ValueError("Token issuer is not a trusted Entra authority")


def get_jwks_client(issuer: str) -> PyJWKClient:
    """
    Get or create a JWKS client for a trusted Entra issuer.

    Accepts login.microsoftonline.com, a single-label ``*.ciamlogin.com`` host,
    and sts.windows.net. Any other issuer is rejected before a request is made.

    Args:
        issuer: Token issuer claim

    Returns:
        PyJWKClient instance
    """
    jwks_uri = parse_entra_issuer(issuer).jwks_uri

    if jwks_uri not in jwks_clients:
        if settings.ENVIRONMENT != "production":
            logger.info(f"Using JWKS URI: {jwks_uri}")
        jwks_clients[jwks_uri] = PyJWKClient(jwks_uri, cache_keys=True)

    return jwks_clients[jwks_uri]

def verify_id_token(id_token: str, expected_client_id: str = None) -> Dict[str, Any]:
    """
    Verify and decode an ID token from Microsoft Entra ID
    
    Args:
        id_token: The ID token to verify
        expected_client_id: Optional client ID to expect (overrides tenant-based detection)
        
    Returns:
        Decoded token payload
        
    Raises:
        jwt.InvalidTokenError: If token is invalid, expired, or verification fails
        ValueError: If token format is invalid or required claims are missing
    """
    try:
        # First decode without verification to get header and payload
        unverified_header = jwt.get_unverified_header(id_token)
        unverified_payload = jwt.decode(id_token, options={"verify_signature": False})
        
        issuer = unverified_payload.get("iss")
        if not issuer:
            raise ValueError("Token missing issuer claim")
        
        # Determine which client ID to expect
        if expected_client_id:
            # Use explicitly provided client ID
            expected_audience = expected_client_id
        elif settings.EXTERNAL_AZURE_CLIENT_ID:
            expected_audience = settings.EXTERNAL_AZURE_CLIENT_ID
            logger.info("Using external tenant client ID for token verification")
        else:
            raise ValueError("EXTERNAL_AZURE_CLIENT_ID is not configured")
        
        # Log token details in development
        if settings.ENVIRONMENT != "production":
            logger.info(f"Token issuer: {issuer}")
            logger.info(f"Token tenant ID: {unverified_payload.get('tid')}")
            logger.info(f"Token audience: {unverified_payload.get('aud')}")
            logger.info(f"Expected audience: {expected_audience}")
            logger.info(f"Token kid (key ID): {unverified_header.get('kid')}")
        
        # Reject any other issuer before fetching keys
        trusted_issuer = require_trusted_issuer(issuer, trusted_id_token_issuers())
        jwks_client = get_jwks_client(trusted_issuer)
        signing_key = jwks_client.get_signing_key_from_jwt(id_token)
        
        # Verify signature, audience, issuer and expiry
        verified_payload = jwt.decode(
            id_token,
            signing_key.key,
            algorithms=["RS256"],
            audience=expected_audience,
            issuer=trusted_issuer,
            options={"require": REQUIRED_CLAIMS},
        )
        require_trusted_tenant(verified_payload)
        
        if settings.ENVIRONMENT != "production":
            logger.info("✅ Token verified successfully")
        
        return verified_payload
        
    except jwt.ExpiredSignatureError:
        logger.error("Token has expired")
        raise ValueError("Token has expired")
    except jwt.InvalidTokenError as e:
        logger.error(f"Token verification failed: {str(e)}")
        raise ValueError(f"Token verification failed: {str(e)}")
    except ValueError:
        raise
    except Exception as e:
        logger.error(f"Unexpected error during token verification: {str(e)}")
        raise ValueError(f"Token verification error: {str(e)}")


def verify_access_token(access_token: str, aud: str) -> Dict[str, Any]:
    """Verify an Entra access token for this API. Only our own tenant's tokens are accepted."""
    try:
        unverified_payload = jwt.decode(access_token, options={"verify_signature": False})
        issuer = unverified_payload.get("iss")
        if not issuer:
            raise ValueError("Token missing issuer claim")

        trusted_issuer = require_trusted_issuer(issuer, trusted_access_token_issuers())
        signing_key = get_jwks_client(trusted_issuer).get_signing_key_from_jwt(access_token)
        payload = jwt.decode(
            access_token,
            signing_key.key,
            algorithms=["RS256"],
            audience=aud,
            issuer=trusted_issuer,
            options={"require": REQUIRED_CLAIMS},
        )
        require_trusted_tenant(payload)
        return payload
    except jwt.ExpiredSignatureError:
        raise ValueError("Token has expired")
    except jwt.PyJWTError as e:
        raise ValueError(f"Token verification failed: {str(e)}")


def extract_user_info(token_payload: Dict[str, Any]) -> Dict[str, str]:
    """
    Extract user information from verified token payload
    
    Args:
        token_payload: Decoded and verified token payload
        
    Returns:
        Dictionary with user info (mail, displayName, oid, tid)
    """
    # Try different possible email claims
    email = (
        token_payload.get("email") or 
        token_payload.get("preferred_username") or 
        token_payload.get("upn") or
        token_payload.get("unique_name")
    )
    
    # Get display name
    display_name = (
        token_payload.get("name") or
        token_payload.get("preferred_username") or
        (email.split("@")[0] if email else "Unknown")
    )
    
    if not email:
        raise ValueError("Could not extract email from token. Token must contain email, preferred_username, upn, or unique_name claim.")
    
    return {
        "mail": email,
        "displayName": display_name,
        "oid": token_payload.get("oid"),  # Object ID (user ID in Azure AD)
        "tid": token_payload.get("tid"),  # Tenant ID
        "upn": token_payload.get("upn"),  # User Principal Name
    }

def get_user_groups_from_token(token_payload: Dict[str, Any]) -> list:
    """
    Extract group IDs from token if present
    Note: This requires groups claim to be configured in Azure AD app

    Args:
        token_payload: Decoded and verified token payload

    Returns:
        List of group IDs (empty list if no groups claim)
    """
    return token_payload.get("groups", [])

async def get_user_partner_groups(token_payload: Dict[str, Any]) -> List[str]:
    """
    Fetch raw group names for the user from Graph API.
    """
    user_email = token_payload.get("email")
    if not user_email:
        logger.error("No email found in token payload")
        return []

    try:
        resolved = await resolve_graph_client_and_user_for_email(user_email)
        if not resolved:
            logger.error(f"User not found in Graph API for email: {user_email}")
            return []

        g_client, graph_user, _ = resolved
        return await g_client.get_user_group_names(graph_user["id"])
    except Exception as exc:
        logger.error(f"Error fetching partner groups for {user_email}: {exc}")
        return []


async def get_user_site_groups_mapping(token_payload: Dict[str, Any]) -> Dict[str, str]:
    """
    Extract mapping of site_id -> group_type ('mips' or 'pyrenees') from user groups.
    """
    group_list = await get_user_partner_groups(token_payload)
    mapping = {}
    pyrenees_pattern = re.compile(r"^partner-.+-pyrenees-([a-z0-9_-]+)$", re.IGNORECASE)
    mips_pattern = re.compile(r"^partner-.+-mips-([a-z0-9_-]+)$", re.IGNORECASE)

    for group in group_list:
        p_match = pyrenees_pattern.match(group)
        if p_match:
            mapping[p_match.group(1)] = "pyrenees"
            continue
        m_match = mips_pattern.match(group)
        if m_match:
            mapping[m_match.group(1)] = "mips"

    return mapping


async def is_mips_site_for_user(token_payload: Dict[str, Any], site_id: Union[str, Iterable[str], None]) -> bool:
    """
    Check if the given site_id (or any site_id in the collection) belongs to a MIPS group for this user.
    """
    if site_id is None:
        return False
    mapping = await get_user_site_groups_mapping(token_payload)
    if isinstance(site_id, (list, tuple, set)) or (isinstance(site_id, Iterable) and not isinstance(site_id, (str, bytes, dict))):
        return any(mapping.get(str(s).strip()) == "mips" for s in site_id if s is not None)
    return mapping.get(str(site_id).strip()) == "mips"


async def is_pyrenees_site_for_user(token_payload: Dict[str, Any], site_id: Union[str, Iterable[str], None]) -> bool:
    """
    Check if the given site_id (or any site_id in the collection) belongs to a Pyrenees group for this user.
    """
    if site_id is None:
        return False
    mapping = await get_user_site_groups_mapping(token_payload)
    if isinstance(site_id, (list, tuple, set)) or (isinstance(site_id, Iterable) and not isinstance(site_id, (str, bytes, dict))):
        return any(mapping.get(str(s).strip()) == "pyrenees" for s in site_id if s is not None)
    return mapping.get(str(site_id).strip()) == "pyrenees"


async def get_account_ids_from_groups(token_payload: Dict[str, Any]) -> List[str]:
    """
    Extract account IDs from both Pyrenees and MIPS groups in the token payload.

    Args:
        token_payload: Decoded and verified token payload

    Returns:
        List of account/site IDs (empty list if no partner groups)
        Eg: "partner-abc-pyrenees-12345" -> account_id = "12345"
            "partner-abc-mips-4567"      -> account_id = "4567"
    """
    mapping = await get_user_site_groups_mapping(token_payload)
    return list(mapping.keys())
