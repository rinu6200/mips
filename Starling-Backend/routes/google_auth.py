"""
Google OAuth Authentication Routes
Handles Google sign-in flow
COMMENTED OUT - NOT IN USE
"""

# ALL GOOGLE AUTH CODE COMMENTED OUT - To enable, uncomment all code below

from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import RedirectResponse, JSONResponse
from pydantic import BaseModel
from typing import Optional
import os
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests
from datetime import datetime, timedelta
import json
import base64

from utils.logger import logger
from routes.session import create_session_token
from utils.graph_client import GraphAPIClient
from config.settings import settings

router = APIRouter()

class GoogleTokenRequest(BaseModel):
    credential: str  # Google ID token

@router.get("/auth/google/login")
async def google_login():
	"""
	Initiate Google OAuth login flow
	"""
	if not settings.GOOGLE_CLIENT_ID:
		raise HTTPException(status_code=500, detail="Google OAuth not configured")
	redirect_uri = f"{settings.FRONTEND_URL}/api/auth/google/callback"
	oauth_url = (
		f"https://accounts.google.com/o/oauth2/v2/auth?"
		f"client_id={settings.GOOGLE_CLIENT_ID}&"
		f"redirect_uri={redirect_uri}&"
		f"response_type=code&"
		f"scope=openid%20email%20profile"
	)
	return RedirectResponse(url=oauth_url)

@router.get("/auth/google/callback")
async def google_callback(code: Optional[str] = None):
	"""
	Handle Google OAuth callback
	"""
	if not code:
		raise HTTPException(status_code=400, detail="Missing code")
	token_url = "https://oauth2.googleapis.com/token"
	redirect_uri = f"{settings.FRONTEND_URL}/api/auth/google/callback"
	data = {
		"code": code,
		"client_id": settings.GOOGLE_CLIENT_ID,
		"client_secret": settings.GOOGLE_CLIENT_SECRET,
		"redirect_uri": redirect_uri,
		"grant_type": "authorization_code"
	}
	import requests as py_requests
	token_resp = py_requests.post(token_url, data=data)
	if token_resp.status_code != 200:
		raise HTTPException(status_code=401, detail="Failed to exchange code for token")
	tokens = token_resp.json()
	id_token_str = tokens.get("id_token")
	if not id_token_str:
		raise HTTPException(status_code=401, detail="No id_token in response")
	idinfo = id_token.verify_oauth2_token(
		id_token_str,
		google_requests.Request(),
		settings.GOOGLE_CLIENT_ID,
		clock_skew_in_seconds=10
	)
	user_email = idinfo.get('email')
	user_name = idinfo.get('name')
	logger.info(f"✅ Google OAuth callback for: {user_email}")
	user_groups = []
	try:
		external_client = GraphAPIClient(
			tenant_id=settings.EXTERNAL_AZURE_TENANT_ID,
			client_id=settings.EXTERNAL_AZURE_CLIENT_ID,
			client_secret=settings.EXTERNAL_AZURE_CLIENT_SECRET
		)
		existing_user = await external_client.search_user(user_email)
		if not existing_user:
			logger.info(f"Creating Google user in External Entra ID: {user_email} ({user_name})")
			await external_client.create_user(user_email, user_name or user_email.split('@')[0], external=True)
		else:
			logger.info(f"Google user already exists in External Entra ID: {user_email}")
	except Exception as e:
		logger.error(f"Failed to sync Google user to External Entra ID: {str(e)}")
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
