# api/artifactory_tokens.py


# POST https://atlasportal.jfrog.io/access/api/v1/tokens
 
# {

#   "username": "john.doe",

#   "scope": "applied-permissions/user",

#   "expires_in": 31536000,

#   "refreshable": false,

#   "description": "User API token"

# }

# Try this header. Description will be taken from user input
 

import email
from typing import Optional
from urllib.request import Request
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, Cookie
from services.dynamo_db_service import DynamoDbService
from utils.graph_client import external_graph_client
from routes.admin import _get_user_details_by_id
from routes.fno import get_user_session_data
from services.artifactory_token_service import ArtifactoryTokenService, _get_users_artifactory_tokens
from pydantic import BaseModel, Field
from config.settings import settings
from utils.date_time import unix_to_human

router = APIRouter()

def get_artifactory_service() -> ArtifactoryTokenService:
    return ArtifactoryTokenService(
        jfrog_url=settings.JFROG_ACCESS_BASE_URL,
        admin_token=settings.JFROG_TOKEN,
    )


class CreateTokenRequest(BaseModel):
    tokenName: str = Field(..., min_length=3, max_length=50)

@router.post("/artifactory-tokens/create-token")
async def create_token(
    request: CreateTokenRequest,
    user_session: Optional[str] = Cookie(None),
    service: ArtifactoryTokenService = Depends(get_artifactory_service),
):
    try:
        token_name = request.tokenName
        if not token_name:
            return {"error": "Token name is required."}
        
        session_data = get_user_session_data(user_session) or {}
        if not session_data:
            return {"error": "User session data not found."}
        
        email = (session_data.get("email") or "").strip()

        existing_user = await external_graph_client.search_user(email)

        if existing_user is None:
            return {"error": "User not found in Azure AD."}
        
        userPrincipalName = existing_user.get("userPrincipalName")

        if userPrincipalName is None:
            return {"error": "User name not found."}
        
        token_response = await service.create_token(username=userPrincipalName, token_name=token_name)
        token_response['token_name'] = token_name
        token_response['userPrincipalName'] = userPrincipalName
        token_response['created_by'] = email
        expires_in = token_response.get('expires_in', 3600)
        expires_at = (datetime.now(timezone.utc) + timedelta(seconds=expires_in)).isoformat().replace("+00:00", "Z")
        token_response['expires_at'] = expires_at
        access_token = token_response.get('access_token')
        token_response.pop("access_token", None)
        token_response.pop("refresh_token", None)
        dynamo_db_service = DynamoDbService()
        if dynamo_db_service is None:
            return {"error": "Failed to initialize DynamoDB service."}  
        await dynamo_db_service.store_artifactory_token_async(token_response)

        token_response['access_token'] = access_token
        return token_response
    except Exception as e:
        return {"error": f"An error occurred while creating the token: {str(e)}"}

@router.get("/artifactory-tokens/get-tokens")
async def get_tokens(
    user_session: Optional[str] = Cookie(None),
    service: ArtifactoryTokenService = Depends(
        get_artifactory_service
    ),
):

    try:
        session_data = get_user_session_data(user_session) or {}
        if not session_data:
            return {"error": "User session data not found."}
        
        email = (session_data.get("email") or "").strip()
        list_token, total_tokens = await _get_users_artifactory_tokens(created_by=email)

        return {"tokens": list_token, "total": total_tokens}
    except Exception as e:  
        return {"tokens": [], "total": 0, "error": f"An error occurred while fetching tokens: {str(e)}"}
        
    

@router.delete("/artifactory-tokens/{token_id}")
async def delete_token(
    token_id: str,
    user_session: Optional[str] = Cookie(None),
):
    try:
        session_data = get_user_session_data(user_session) or {}

        if not session_data:
            return {"error": "User session data not found."}

        email = (session_data.get("email") or "").strip()

        dynamo_db_service = DynamoDbService()

        token_response = (
            await dynamo_db_service.get_artifactory_token_by_token_id(
                token_id=token_id,
                created_by=email,
            )
        )

        if not token_response or not token_response.get("token"):
            return {
                "error": "Token not found or does not belong to the user."
            }

        service = ArtifactoryTokenService(
            jfrog_url=settings.JFROG_URL,
            admin_token=settings.JFROG_ADMIN_TOKEN,
        )

        return await service.revoke_token(
            token_id=token_id,
        )

    except Exception as e:
        return {
            "error": f"An error occurred while deleting the token: {str(e)}"
        }