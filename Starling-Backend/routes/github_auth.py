from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import RedirectResponse, JSONResponse
from typing import Optional
import requests as py_requests
from utils.logger import logger
from routes.session import create_session_token
from utils.graph_client import GraphAPIClient
from config.settings import settings

router = APIRouter()

@router.get("/auth/github/login")
async def github_login():
    """
    Initiate GitHub OAuth login flow
    """
    if not settings.GITHUB_CLIENT_ID:
        raise HTTPException(status_code=500, detail="GitHub OAuth not configured")
    redirect_uri = f"{settings.FRONTEND_URL}/api/auth/github/callback"
    oauth_url = (
        f"https://github.com/login/oauth/authorize?"
        f"client_id={settings.GITHUB_CLIENT_ID}&"
        f"redirect_uri={redirect_uri}&"
        f"scope=user:email"
    )
    return RedirectResponse(url=oauth_url)

@router.get("/auth/github/callback")
async def github_callback(code: Optional[str] = None):
    """
    Handle GitHub OAuth callback
    """
    if not code:
        raise HTTPException(status_code=400, detail="Missing code")
    token_url = "https://github.com/login/oauth/access_token"
    redirect_uri = f"{settings.FRONTEND_URL}/api/auth/github/callback"
    data = {
        "code": code,
        "client_id": settings.GITHUB_CLIENT_ID,
        "client_secret": settings.GITHUB_CLIENT_SECRET,
        "redirect_uri": redirect_uri
    }
    headers = {"Accept": "application/json"}
    token_resp = py_requests.post(token_url, data=data, headers=headers)
    if token_resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Failed to exchange code for token")
    tokens = token_resp.json()
    access_token = tokens.get("access_token")
    if not access_token:
        raise HTTPException(status_code=401, detail="No access_token in response")
    # Get user info from GitHub
    user_resp = py_requests.get("https://api.github.com/user", headers={"Authorization": f"token {access_token}"})
    if user_resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Failed to fetch user info")
    user_info = user_resp.json()
    user_email = user_info.get("email")
    user_name = user_info.get("name") or user_info.get("login")
    if not user_email:
        # Fallback: fetch emails endpoint
        emails_resp = py_requests.get("https://api.github.com/user/emails", headers={"Authorization": f"token {access_token}"})
        if emails_resp.status_code == 200:
            emails = emails_resp.json()
            primary_email = next((e['email'] for e in emails if e.get('primary')), None)
            user_email = primary_email or (emails[0]['email'] if emails else None)
    if not user_email:
        raise HTTPException(status_code=401, detail="No email found for GitHub user")
    logger.info(f"✅ GitHub OAuth callback for: {user_email}")
    user_groups = []
    try:
        external_client = GraphAPIClient(
            tenant_id=settings.EXTERNAL_AZURE_TENANT_ID,
            client_id=settings.EXTERNAL_AZURE_CLIENT_ID,
            client_secret=settings.EXTERNAL_AZURE_CLIENT_SECRET
        )
        existing_user = await external_client.search_user(user_email)
        if not existing_user:
            logger.info(f"Creating GitHub user in External Entra ID: {user_email} ({user_name})")
            await external_client.create_user(user_email, user_name or user_email.split('@')[0], external=True)
        else:
            logger.info(f"GitHub user already exists in External Entra ID: {user_email}")
    except Exception as e:
        logger.error(f"Failed to sync GitHub user to External Entra ID: {str(e)}")
    session_token = create_session_token(user_email, user_groups, user_name)
    is_production = settings.ENVIRONMENT == 'production'
    cookie_domain = None if is_production else "localhost"
    redirect_response = RedirectResponse(url=f"{settings.FRONTEND_URL}/customerportal")
    redirect_response.set_cookie(
        key="user_session",
        value=session_token,
        httponly=True,
        secure=is_production,
        samesite="lax",
        max_age=3600,
        path="/",
        domain=cookie_domain
    )
    redirect_response.set_cookie(
        key="session_token",
        value="active",
        httponly=True,
        secure=is_production,
        samesite="lax",
        max_age=3600,
        path="/",
        domain=cookie_domain
    )
    return redirect_response