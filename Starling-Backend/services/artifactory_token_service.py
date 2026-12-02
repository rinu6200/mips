# services/artifactory_token_service.py

from typing import Any
from urllib import response
from pydantic import BaseModel, Field
from typing import Optional

import httpx
from services.dynamo_db_service import DynamoDbService
from utils.date_time import artifactory_format_date, unix_to_human
from utils.logger import logger
from typing import Any, Dict, List

class CreateTokenRequest(BaseModel):
    tokenName: str = Field(..., min_length=3, max_length=50)


class JFrogTokenResponse(BaseModel):
    token_id: Optional[str] = None
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    expires_in: Optional[int] = None
    scope: Optional[str] = None
    token_type: Optional[str] = None

class ArtifactoryTokenService:

    def __init__(
        self,
        jfrog_url: str,
        admin_token: str,
    ):
        self.jfrog_url = jfrog_url.rstrip("/")
        self.admin_token = admin_token

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.admin_token}",
            "Content-Type": "application/json",
        }


    async def check_user_in_artifactory(
            self,
            username: str
        ) -> dict[str, Any]:
            try:
                
                logger.info(f"Checking for user in artifactory: {username} ")
                
                url = f"{self.jfrog_url}/access/api/v2/users/{username}"
    
                async with httpx.AsyncClient() as client:
                    response = await client.get(
                        url,
                        headers=self._headers(),
                    )
                
                logger.info(f"Response from Artifactory user check: {response.json()}")
                if response.status_code == 200:
                    return True
                else:
                    return False
            except Exception as e:
                return False
            
    async def create_token(
            self,
            username: str,
            token_name: str,
            existing_user_in_intra: dict[str, Any] | None = None,
        ) -> dict[str, Any]:
            try:

                user_exist_in_artifactory = await self.check_user_in_artifactory(username)
                if not user_exist_in_artifactory:
                    logger.error(f"Failed to create or verify user in Artifactory: {username}")
                    raise Exception(f"Failed to verify user in Artifactory: {username}")

                payload = {
                    "username":username,
                    "grant_type": "client_credentials",
                    "description": f"Artifactory access token for {token_name}",
                    "scope": "applied-permissions/user",
                    "expires_in": 86400,
                    "refreshable": False,
                }
                
                logger.info(f"Creating Artifactory token for user: {username} with name: {token_name}")
                logger.info(f"Payload for token creation: {payload}")
                
                url = f"{self.jfrog_url}/access/api/v1/tokens"

                async with httpx.AsyncClient() as client:
                    response = await client.post(
                        url,
                        headers=self._headers(),
                        json=payload,
                    )
                logger.info(f"Response from Artifactory token creation: {response.json()}")
                response.raise_for_status()
                return response.json()
            except Exception as e:

                logger.error(f"Error creating Artifactory token: {e}")
                raise

    async def list_tokens(self) -> dict[str, Any]:
        
        url = f"{self.jfrog_url}/access/api/v1/tokens"

        async with httpx.AsyncClient() as client:
            response = await client.get(
                url,
                headers=self._headers(),
            )

        response.raise_for_status()

        return response.json()

    async def revoke_token(
        self,
        token_id: str,
    ) -> dict[str, Any]:
        try:
            url = f"{self.jfrog_url}/access/api/v1/tokens/revoke"

            payload = {
                "token_id": token_id,
            }

            async with httpx.AsyncClient() as client:
                response = await client.post(
                    url,
                    headers=self._headers(),
                    json=payload,
                )

            response.raise_for_status()

            return response.json()
        except Exception as e:
            logger.error(f"Error revoking Artifactory token: {e}")
            raise


async def _get_users_artifactory_tokens(created_by: str) -> List[Dict[str, Any]]:
    try:
        dynamo_db_service = DynamoDbService()
        list_token_response = await dynamo_db_service.get_artifactory_tokens(created_by=created_by)
        if not list_token_response:
            return [], 0
        list_token = list_token_response.get("tokens", [])
        total_tokens = list_token_response.get("total", 0)
        for token in list_token:
            token['id'] = token.get('token_id')
            for field in ["createdAt", "expires_at"]:
                if token.get(field):
                    token[field] = artifactory_format_date(token[field])
            for field in ["expiry", "issued_at", "last_used"]:
                if token.get(field):
                    token[field] = unix_to_human(token[field])

        return list_token, total_tokens
    except Exception as e:
        logger.error(f"Error fetching user's Artifactory tokens: {e}")
        return [], 0