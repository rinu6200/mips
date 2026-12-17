"""
Microsoft Graph API client
Handles authentication and API calls to Microsoft Graph
"""

from __future__ import annotations

import httpx
from typing import Dict, Any, List, Optional, Tuple
from config.settings import settings
from utils.logger import logger
import secrets
import time
import uuid


def generate_temporary_password() -> str:
    """Random password that satisfies Entra complexity rules (upper, lower, digit, symbol)."""
    return f"S!{secrets.token_hex(6)}aA9"


def external_extension_attribute(name: str) -> Optional[str]:
    """Graph name of a custom user attribute in the external tenant, or None if not configured."""
    app_id = (settings.EXTERNAL_EXTENSION_APP_ID or "").strip().replace("-", "")
    return f"extension_{app_id}_{name}" if app_id else None


class GraphRequestError(Exception):
    """Graph call failed; keeps the status and body so callers can map specific errors."""

    def __init__(self, message: str, status_code: int, body: str = ""):
        super().__init__(message)
        self.status_code = status_code
        self.body = body


class GraphAPIClient:
    """Client for Microsoft Graph API operations"""

    def __init__(self, tenant_id: str, client_id: str, client_secret: str):
        """
        Initialize Graph API client for a specific tenant

        Args:
            tenant_id: Azure AD tenant ID
            client_id: Azure AD client/application ID
            client_secret: Azure AD client secret
        """
        self.base_url = "https://graph.microsoft.com/v1.0"
        self.token_url = f"https://login.microsoftonline.com/{tenant_id}/oauth2/v2.0/token"
        self.tenant_id = tenant_id
        self.client_id = client_id
        self.client_secret = client_secret
        self._access_token: Optional[str] = None
        self._token_expiry: float = 0

    async def get_app_token(self) -> str:
        """
        Get application-only access token for Microsoft Graph API with caching

        Returns:
            Access token string
        """
        # Return cached token if still valid (with 5-minute buffer)
        if self._access_token and time.time() < (self._token_expiry - 300):
            return self._access_token

        async with httpx.AsyncClient() as client:
            response = await client.post(
                self.token_url,
                data={
                    "client_id": self.client_id,
                    "client_secret": self.client_secret,
                    "scope": "https://graph.microsoft.com/.default",
                    "grant_type": "client_credentials",
                },
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )

            if response.status_code != 200:
                logger.error(f"Failed to acquire access token for tenant {self.tenant_id}: {response.text}")
                raise Exception(f"Token acquisition failed: {response.status_code}")

            token_data = response.json()
            self._access_token = token_data["access_token"]
            self._token_expiry = time.time() + token_data.get("expires_in", 3600)

            if settings.ENVIRONMENT != "production":
                logger.info(f"Token acquired, expires in: {token_data.get('expires_in')} seconds")

            return self._access_token
    
    async def get_user_groups(self, email: str) -> List[Dict[str, Any]]:
        """
        Get groups that a user is a member of
        
        Args:
            email: User's email address
            
        Returns:
            List of group objects
        """
        token = await self.get_app_token()
        
        # First, search for the user to get their ID
        user = await self.search_user(email)
        if not user:
            logger.error(f"User not found: {email}")
            raise Exception(f"User not found: {email}")
        
        user_id = user["id"]
        logger.info(f"Found user ID for {email}: {user_id}")
        
        # Now get groups using user ID
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                f"{self.base_url}/users/{user_id}/memberOf",
                headers={"Authorization": f"Bearer {token}"}
            )
            
            if response.status_code != 200:
                logger.error(f"Failed to get user groups: {response.text}")
                raise Exception(f"Failed to get user groups: {response.status_code}")
            
            data = response.json()
            return data.get("value", [])
    
    async def get_user(self, email: str) -> Optional[Dict[str, Any]]:
        """
        Get user details by email
        
        Args:
            email: User's email address
            
        Returns:
            User object or None if not found
        """
        token = await self.get_app_token()
        
        select_fields = [
            "id",
            "displayName",
            "companyName",
            "givenName",
            "surname",
            "mail",
            "userPrincipalName",
            "otherMails",
            "identities",
            "mobilePhone",
            "businessPhones",
            "jobTitle",
            "streetAddress",
            "city",
            "state",
            "postalCode",
            "country",
        ]

        # Reduced timeout for faster response
        async with httpx.AsyncClient(timeout=8.0) as client:
            try:
                response = await client.get(
                    f"{self.base_url}/users/{email}",
                    params={"$select": ",".join(select_fields)},
                    headers={"Authorization": f"Bearer {token}"}
                )
                
                if response.status_code == 404:
                    return None
                
                if response.status_code != 200:
                    logger.error(f"Failed to get user: {response.text}")
                    raise Exception(f"Failed to get user: {response.status_code}")
                
                return response.json()
                
            except httpx.HTTPStatusError as e:
                if e.response.status_code == 404:
                    return None
                raise

    async def update_user(self, user_id: str, updates: Dict[str, Any]) -> bool:
        """
        Update user fields in Microsoft Graph.

        Args:
            user_id: User's object ID
            updates: Graph user fields to patch

        Returns:
            True if successful
        """
        token = await self.get_app_token()

        payload = {k: v for k, v in updates.items() if v is not None}

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.patch(
                f"{self.base_url}/users/{user_id}",
                json=payload,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                },
            )

            if response.status_code not in [200, 204]:
                logger.error(f"Failed to update user {user_id}: {response.text}")
                raise GraphRequestError(
                    f"Failed to update user: {response.status_code}", response.status_code, response.text
                )

        return True

    async def get_user_by_id_with_fields(self, user_id: str, select_fields: List[str]) -> Optional[Dict[str, Any]]:
        """Get a user by object ID with an explicit $select (e.g. extension attributes). None if not found."""
        token = await self.get_app_token()

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                f"{self.base_url}/users/{user_id}",
                params={"$select": ",".join(select_fields)},
                headers={"Authorization": f"Bearer {token}"},
            )

            if response.status_code == 404:
                return None

            if response.status_code != 200:
                logger.error(f"Failed to get user {user_id}: {response.text}")
                raise GraphRequestError(
                    f"Failed to get user: {response.status_code}", response.status_code, response.text
                )

            return response.json()
    
    async def search_user(self, email: str) -> Optional[Dict[str, Any]]:
        """
        Search for user by email using filter query
        
        Args:
            email: User's email address
            
        Returns:
            User object or None if not found
        """
        token = await self.get_app_token()
        filter_query = f"mail eq '{email}' or userPrincipalName eq '{email}' or otherMails/any(x:x eq '{email}')"
        
        # Reduced timeout for faster response
        async with httpx.AsyncClient(timeout=8.0) as client:
            response = await client.get(
                f"{self.base_url}/users",
                params={"$filter": filter_query},
                headers={"Authorization": f"Bearer {token}"}
            )
            
            if response.status_code != 200:
                logger.error(f"Failed to search user: {response.text}")
                raise Exception(f"Failed to search user: {response.status_code}")
            
            data = response.json()
            users = data.get("value", [])
            return users[0] if users else None

    async def search_user_by_identity_email(self, email: str, issuer: Optional[str] = None) -> Optional[Dict[str, Any]]:
        """
        Search user by local identity issuerAssignedId.

        Args:
            email: Identity email value
            issuer: Optional identity issuer (for tighter matching)

        Returns:
            User object or None if not found
        """
        token = await self.get_app_token()
        safe_email = (email or "").replace("'", "''")
        safe_issuer = (issuer or "").replace("'", "''")

        if safe_issuer:
            filter_query = (
                "identities/any(x:x/issuerAssignedId eq "
                f"'{safe_email}' and x/issuer eq '{safe_issuer}')"
            )
        else:
            filter_query = f"identities/any(x:x/issuerAssignedId eq '{safe_email}')"

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                f"{self.base_url}/users",
                params={
                    "$filter": filter_query,
                    "$select": "id,displayName,mail,userPrincipalName,otherMails,identities,companyName",
                },
                headers={"Authorization": f"Bearer {token}"},
            )

            if response.status_code != 200:
                logger.error(f"Failed to search user by identity: {response.text}")
                raise Exception(f"Failed to search user by identity: {response.status_code}")

            data = response.json()
            users = data.get("value", [])
            return users[0] if users else None

    async def create_local_account_user(
        self,
        *,
        email: str,
        display_name: str,
        given_name: Optional[str] = None,
        surname: Optional[str] = None,
        job_title: Optional[str] = None,
        issuer: Optional[str] = None,
        company_name: Optional[str] = None,
        street_address: Optional[str] = None,
        city: Optional[str] = None,
        state: Optional[str] = None,
        postal_code: Optional[str] = None,
        extra_attributes: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Create a local account user in External ID tenant.
        The password is random and never shared; invited users set their own during registration.
        `extra_attributes` is merged into the payload as-is (e.g. custom extension attributes).
        """
        token = await self.get_app_token()

        local_issuer = (issuer or settings.EXTERNAL_LOCAL_ACCOUNT_ISSUER or "starlingext.onmicrosoft.com").strip()
        mail_nickname = (email.split("@")[0] if "@" in email else email).lower()
        mail_nickname = "".join(ch for ch in mail_nickname if ch.isalnum())[:40] or f"user{uuid.uuid4().hex[:10]}"
        temporary_password = generate_temporary_password()

        payload: Dict[str, Any] = {
            "accountEnabled": True,
            "displayName": display_name,
            "mailNickname": mail_nickname,
            "mail": email,
            "otherMails": [email],
            "identities": [
                {
                    "signInType": "emailAddress",
                    "issuer": local_issuer,
                    "issuerAssignedId": email,
                }
            ],
            "passwordProfile": {
                "password": temporary_password,
                "forceChangePasswordNextSignIn": False,
            },
            "passwordPolicies": "DisablePasswordExpiration",
        }

        if company_name is not None and str(company_name).strip() != "":
            payload["companyName"] = str(company_name).strip()

        optional_fields = {
            "givenName": given_name,
            "surname": surname,
            "jobTitle": job_title,
            "streetAddress": street_address,
            "city": city,
            "state": state,
            "postalCode": postal_code,
        }
        for key, value in optional_fields.items():
            if value is not None and str(value).strip() != "":
                payload[key] = str(value).strip()

        if extra_attributes:
            payload.update(extra_attributes)

        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(
                f"{self.base_url}/users",
                json=payload,
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            )

            if response.status_code not in [200, 201]:
                # Some tenants reject setting `mail` at create-time. Retry without it.
                if response.status_code == 400 and "mail" in (response.text or "").lower():
                    payload_without_mail = {k: v for k, v in payload.items() if k != "mail"}
                    retry = await client.post(
                        f"{self.base_url}/users",
                        json=payload_without_mail,
                        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                    )
                    if retry.status_code in [200, 201]:
                        logger.info(f"✅ Created local account user in Entra ID: {email} ({display_name})")
                        return retry.json()
                    logger.error(f"Failed to create local account user (retry): {retry.text}")
                    raise Exception(f"Failed to create local account user: {retry.status_code}")

                logger.error(f"Failed to create local account user: {response.text}")
                raise Exception(f"Failed to create local account user: {response.status_code}")

            logger.info(f"✅ Created local account user in Entra ID: {email} ({display_name})")
            logger.info(f"Response: {response.json()}")
            return response.json()
    
    async def create_user(self, email: str, display_name: str, external: bool = True) -> Dict[str, Any]:
        """
        Create a new user in Entra ID (Azure AD)
        
        Args:
            email: User's email address
            display_name: User's display name
            external: If True, create as external/guest user. If False, create as member user.
            
        Returns:
            User object of the created user
        """
        token = await self.get_app_token()
        
        if external:
            # Create guest/external user via invitation
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await client.post(
                    f"{self.base_url}/invitations",
                    json={
                        "invitedUserDisplayName": display_name,
                        "invitedUserEmailAddress": email,
                        "sendInvitationMessage": False,
                        "inviteRedirectUrl": settings.NEXT_PUBLIC_REDIRECT_URL
                    },
                    headers={"Authorization": f"Bearer {token}"}
                )
                
                if response.status_code not in [200, 201]:
                    logger.error(f"Failed to create external user: {response.text}")
                    raise Exception(f"Failed to create external user: {response.status_code}")
                
                invitation = response.json()
                logger.info(f"✅ Created external user in Entra ID: {email} ({display_name})")
                return invitation.get("invitedUser", {})
        else:
            raise ValueError("Internal tenant user creation is not supported in external-only deployment")
    
    async def invite_user(self, email: str, display_name: str) -> Dict[str, Any]:
        """
        Create guest user invitation (wrapper for create_user with external=True)
        
        Args:
            email: User's email address
            display_name: User's display name
            
        Returns:
            Invitation response object
        """
        return await self.create_user(email, display_name, external=True)
    
    async def add_user_to_group(self, user_id: str, group_id: str) -> bool:
        """
        Add user to an Azure AD group
        
        Args:
            user_id: User's object ID
            group_id: Group's object ID
            
        Returns:
            True if successful
        """
        token = await self.get_app_token()
        
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(
                f"{self.base_url}/groups/{group_id}/members/$ref",
                json={
                    "@odata.id": f"https://graph.microsoft.com/v1.0/directoryObjects/{user_id}"
                },
                headers={"Authorization": f"Bearer {token}"}
            )
            
            if response.status_code not in [200, 201, 204]:
                # Membership can already exist (or be added between the check
                # and this write). Graph returns 400 for that idempotent case.
                if response.status_code == 400:
                    try:
                        error = response.json().get("error", {})
                        message = str(error.get("message", "")).lower()
                        if (
                            error.get("code") == "Request_BadRequest"
                            and "added object references already exist" in message
                            and "members" in message
                        ):
                            return True
                    except (ValueError, AttributeError):
                        pass
                logger.error(f"Failed to add user to group: {response.text}")
                return False
            
            return True
    
    async def check_user_in_group(self, user_id: str, group_id: str) -> bool:
        """
        Check if user is already a member of a group
        
        Args:
            user_id: User's object ID
            group_id: Group's object ID
            
        Returns:
            True if user is in the group
        """
        token = await self.get_app_token()
        
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                f"{self.base_url}/groups/{group_id}/members/{user_id}",
                headers={"Authorization": f"Bearer {token}"}
            )
            
            if response.status_code != 200:
                return False
            
            return response.json().get("id") == user_id
    
    async def get_user_group_memberships(self, user_id: str) -> List[str]:
        """
        Get all group IDs that a user is a member of (optimized single call)
        
        Args:
            user_id: User's object ID
            
        Returns:
            List of group IDs
        """
        token = await self.get_app_token()
        
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                f"{self.base_url}/users/{user_id}/memberOf/microsoft.graph.group",
                params={"$select": "id"},
                headers={"Authorization": f"Bearer {token}"}
            )
            
            if response.status_code != 200:
                logger.error(f"Failed to get user memberships: {response.text}")
                return []
            
            data = response.json()
            return [group["id"] for group in data.get("value", [])]

    async def get_user_group_names(self, user_id: str) -> List[str]:
        """
        Get all names that a user is a member of (optimized single call)

        Args:
            user_id: User's object ID

        Returns:
            List of group display names
        """
        token = await self.get_app_token()

        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                f"{self.base_url}/users/{user_id}/memberOf/microsoft.graph.group",
                params={"$select": "displayName"},
                headers={"Authorization": f"Bearer {token}"}
            )

            if response.status_code != 200:
                logger.error(f"Failed to get user group names: {response.text}")
                return []

            data = response.json()
            return [group["displayName"] for group in data.get("value", [])]

    async def get_user_group_display_names(self, user_id: str) -> List[str]:
        """
        All Entra group display names for a user (directory security groups only),
        following Graph pagination via @odata.nextLink.
        """
        token = await self.get_app_token()
        names: List[str] = []
        url: Optional[str] = (
            f"{self.base_url}/users/{user_id}/memberOf/microsoft.graph.group"
            f"?$select=displayName"
        )

        async with httpx.AsyncClient(timeout=30.0) as client:
            while url:
                response = await client.get(
                    url,
                    headers={"Authorization": f"Bearer {token}"},
                )
                if response.status_code != 200:
                    logger.error(
                        f"Failed to list group display names for user {user_id}: {response.text}"
                    )
                    break
                data = response.json()
                for group in data.get("value", []):
                    dn = group.get("displayName")
                    if dn:
                        names.append(dn)
                url = data.get("@odata.nextLink")

        return names

    async def get_group_display_name(self, group_id: str) -> Optional[str]:
        """
        Fetch a single group's displayName or mailNickname by group ID.
        """
        token = await self.get_app_token()
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                f"{self.base_url}/groups/{group_id}",
                params={"$select": "id,displayName,mailNickname"},
                headers={"Authorization": f"Bearer {token}"},
            )
            if response.status_code == 200:
                data = response.json()
                return data.get("displayName") or data.get("mailNickname")
        return None

# Global instances for both tenants
# Internal tenant (Entra ID)
graph_client = GraphAPIClient(
    tenant_id=settings.NEXT_PUBLIC_AZURE_TENANT_ID,
    client_id=settings.NEXT_PUBLIC_AZURE_CLIENT_ID,
    client_secret=settings.AZURE_CLIENT_SECRET
)

# External tenant (External ID) - only initialize if credentials are available
external_graph_client = None
if settings.EXTERNAL_AZURE_TENANT_ID and settings.EXTERNAL_AZURE_CLIENT_ID and settings.EXTERNAL_AZURE_CLIENT_SECRET:
    external_graph_client = GraphAPIClient(
        tenant_id=settings.EXTERNAL_AZURE_TENANT_ID,
        client_id=settings.EXTERNAL_AZURE_CLIENT_ID,
        client_secret=settings.EXTERNAL_AZURE_CLIENT_SECRET
    )
    logger.info("✅ External Graph API client initialized")
else:
    logger.warning("⚠️  External tenant credentials not configured - external_graph_client not available")


async def resolve_graph_client_and_user_for_email(
    email: str,
) -> Optional[Tuple[GraphAPIClient, Dict[str, Any], str]]:
    """
    Resolve the Graph client and user object for an email.

    Prefers the external tenant when configured and the user exists there;
    otherwise uses the internal tenant. Matches account/session routes.
    """

    logger.info(f"🔎 Resolving Entra user for email: {email}")
    if external_graph_client:
        try:
            external_user = await external_graph_client.search_user(email)
            if external_user:
                logger.info(
                    f"✅ Entra external user found: "
                    f"email={email}, "
                    f"displayName={external_user.get('displayName')}, "
                    f"userPrincipalName={external_user.get('userPrincipalName')}"
                )
                return external_graph_client, external_user, "external"
        except Exception as exc:
            logger.warning(f"External user lookup failed for {email}: {exc}")

    try:
        internal_user = await graph_client.search_user(email)
        if internal_user:
            logger.info(
                f"✅ Entra internal user found: "
                f"email={email}, "
                f"displayName={internal_user.get('displayName')}, "
                f"userPrincipalName={internal_user.get('userPrincipalName')}"
            )
            return graph_client, internal_user, "internal"
    except Exception as exc:
        logger.warning(f"Internal user lookup failed for {email}: {exc}")

    logger.warning(f"⚠️ Entra user not found for email: {email}")
    return None
