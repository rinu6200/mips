from fastapi import APIRouter, HTTPException, Cookie, Request
from pydantic import BaseModel
from config.settings import settings
from services.app_users_repo import AppUsersRepo
from services.feature_flag_service import FeatureFlagService
from utils.session import get_user_session_data
from typing import Optional

router = APIRouter()
service = FeatureFlagService()
app_user_repo = AppUsersRepo()

# Same super-admin group ID used in routes/admin.py and routes/knowledgebase.py
# without coupling to admin.py's external_graph_client role resolution.
_ADMIN_GROUP_ID = settings.ADMIN_GROUP_ID or "1c4ed51f-f724-4e51-ac82-3bd332876652"


class FeatureFlagModel(BaseModel):
    feature: str
    env: str
    status: int


# Common Auth Function (Reusable)
def validate_session(user_session: Optional[str]):
    if not user_session:
        raise HTTPException(status_code=401, detail="Not authenticated")

    session_data = get_user_session_data(user_session)

    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    return session_data


def _require_authenticated_email(user_session: Optional[str]) -> tuple[dict, str]:
    session_data = validate_session(user_session)
    user_email = session_data.get("email")

    if not user_email:
        raise HTTPException(status_code=401, detail="Invalid session")

    return session_data, user_email


def _require_registered_user(user_email: str):
    user = app_user_repo.get_by_email(user_email)
    if not user:
        raise HTTPException(
            status_code=403,
            detail="Access denied: Unauthorized user"
        )
    return user


def _require_admin_user(session_data: dict, request: Optional[Request] = None) -> None:
    if session_data.get("isImpersonating") or getattr(
        getattr(request, "state", None), "impersonation_token", None
    ):
        raise HTTPException(
            status_code=403,
            detail="Access denied: Feature flag changes are not permitted while impersonating"
        )

    user_groups = session_data.get("groups") or []
    if _ADMIN_GROUP_ID not in user_groups:
        raise HTTPException(
            status_code=403,
            detail="Access denied: Administrator privileges required"
        )


# GET ALL FLAGS
@router.get("/feature-flags")
def get_all_flags(user_session: Optional[str] = Cookie(None)):
    """Retrieve all feature flags for authenticated users."""
    _, user_email = _require_authenticated_email(user_session)

    try:
        _require_registered_user(user_email)
        return service.get_all_flags()

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {str(e)}"
        )


# GET SINGLE FLAG
@router.get("/feature-flags/{feature}/{env}")
def get_flag(feature: str, env: str, user_session: Optional[str] = Cookie(None)):
    """Fetch a specific feature flag by feature name and environment."""
    _, user_email = _require_authenticated_email(user_session)

    try:
        _require_registered_user(user_email)
        return service.get_flag(feature, env)

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {str(e)}"
        )


# CREATE FLAG
@router.post("/feature-flags")
def create_flag(
    payload: FeatureFlagModel,
    request: Request,
    user_session: Optional[str] = Cookie(None),
):
    """Create a new feature flag entry (administrators only)."""
    session_data, user_email = _require_authenticated_email(user_session)

    try:
        _require_admin_user(session_data, request)
        _require_registered_user(user_email)
        return service.create_flag(
            payload.feature,
            payload.env,
            payload.status
        )

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {str(e)}"
        )


# UPDATE FLAG
@router.put("/feature-flags")
def update_flag(
    payload: FeatureFlagModel,
    request: Request,
    user_session: Optional[str] = Cookie(None),
):
    """Update an existing feature flag status (administrators only)."""
    session_data, user_email = _require_authenticated_email(user_session)

    try:
        _require_admin_user(session_data, request)
        _require_registered_user(user_email)
        return service.update_flag(
            payload.feature,
            payload.env,
            payload.status
        )

    except HTTPException:
        raise

    except ValueError as e:
        raise HTTPException(
            status_code=404,
            detail=str(e)
        )

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {str(e)}"
        )