"""
Registration gate middleware

Invited users (Admin Panel -> Create Customer) who set a password via CIAM "Forgot password"
instead of the invitation link can sign in with RegistrationStatus=pending. Their session JWT
carries registrationPending=true (signed, so the client cannot remove it), and every request
made with it is refused except the few needed to complete registration or sign out.

Applied to all routes, so endpoints that decode the session themselves are covered too.
"""

from typing import Optional

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from utils.logger import logger
from utils.session import decode_session_token

REGISTRATION_INCOMPLETE_CODE = "REGISTRATION_INCOMPLETE"

# Paths a pending user may call (any method)
ALLOWED_PATHS = {
    "/api/auth/session",  # sign in, session check, sign out
    "/api/auth/registration",  # registration form
    "/api/auth/invitation/verify",
    "/api/auth/invitation/complete",
    "/api/health",
    "/health",
}


def _is_registration_pending(token: Optional[str]) -> bool:
    if not token:
        return False
    try:
        return bool(decode_session_token(token).get("registrationPending"))
    except Exception:
        # Invalid/expired session or a non-session bearer token: routes handle authentication
        return False


def add_registration_gate(app: FastAPI) -> None:
    @app.middleware("http")
    async def registration_gate(request: Request, call_next):
        if request.method == "OPTIONS" or request.url.path.rstrip("/") in ALLOWED_PATHS:
            return await call_next(request)

        authorization = request.headers.get("authorization") or ""
        bearer = authorization.split(" ", 1)[1] if authorization.startswith("Bearer ") else None

        if _is_registration_pending(request.cookies.get("user_session")) or _is_registration_pending(bearer):
            logger.warning(f"Blocked {request.method} {request.url.path}: registration incomplete")
            return JSONResponse(
                status_code=403,
                content={
                    "detail": "Registration incomplete. Please complete your registration to continue.",
                    "code": REGISTRATION_INCOMPLETE_CODE,
                },
            )

        return await call_next(request)
