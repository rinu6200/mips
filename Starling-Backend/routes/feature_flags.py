from fastapi import APIRouter, HTTPException, Cookie
from pydantic import BaseModel
from services.app_users_repo import AppUsersRepo
from services.feature_flag_service import FeatureFlagService
from utils.session import get_user_session_data
from typing import Optional

router = APIRouter()
service = FeatureFlagService()
app_user_repo = AppUsersRepo()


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


# GET ALL FLAGS
@router.get("/feature-flags")
def get_all_flags(user_session: Optional[str] = Cookie(None)):
    """Retrieve all feature flags for authenticated users."""
    session_data = validate_session(user_session)
    user_email = session_data.get("email")

    if not user_email:
        raise HTTPException(status_code=401, detail="Invalid session")

    try:
        user = app_user_repo.get_by_email(user_email)
        if not user:
            raise HTTPException(
                status_code=403,
                detail="Access denied: Unauthorized user"
            )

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
    session_data = validate_session(user_session)
    user_email = session_data.get("email")

    if not user_email:
        raise HTTPException(status_code=401, detail="Invalid session")

    try:
        user = app_user_repo.get_by_email(user_email)
        if not user:
            raise HTTPException(
                status_code=403,
                detail="Access denied: Unauthorized user"
            )
        return service.get_flag(feature, env)

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {str(e)}"
        )


# CREATE FLAG
@router.post("/feature-flags")
def create_flag(payload: FeatureFlagModel, user_session: Optional[str] = Cookie(None)):
    """Create a new feature flag entry."""
    session_data = validate_session(user_session)
    user_email = session_data.get("email")

    if not user_email:
        raise HTTPException(status_code=401, detail="Invalid session")

    try:
        user = app_user_repo.get_by_email(user_email)
        if not user:
            raise HTTPException(
                status_code=403,
                detail="Access denied: Unauthorized user"
            )
        return service.create_flag(
            payload.feature,
            payload.env,
            payload.status
        )

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {str(e)}"
        )


# UPDATE FLAG
@router.put("/feature-flags")
def update_flag(payload: FeatureFlagModel, user_session: Optional[str] = Cookie(None)):
    """Update an existing feature flag status."""
    session_data = validate_session(user_session)
    user_email = session_data.get("email")

    if not user_email:
        raise HTTPException(status_code=401, detail="Invalid session")

    try:
        user = app_user_repo.get_by_email(user_email)
        if not user:
            raise HTTPException(
                status_code=403,
                detail="Access denied: Unauthorized user"
            )
        return service.update_flag(
            payload.feature,
            payload.env,
            payload.status
        )

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Internal server error: {str(e)}"
        )