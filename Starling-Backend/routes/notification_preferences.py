from fastapi import APIRouter, Depends, Request, HTTPException
from pydantic import BaseModel
from typing import List, Optional

from services.notification_preferences_repo import (
    get_notification_preferences_repo,
)
from utils.session import require_session

router = APIRouter()
class NotificationPreference(BaseModel):
    l1Id: str
    allL2: bool
    l2Ids: Optional[List[str]] = None

class UpdateNotificationPreferencesRequest(BaseModel):
    notificationPreferences: List[NotificationPreference]
    accountId: str

@router.put("/notification-preferences")
async def update_notification_preferences(
    request: Request,
    body: UpdateNotificationPreferencesRequest,
    session: dict = Depends(require_session),
):
    try:
        account_type = (session.get("accountType") or "").strip().lower()
        if account_type not in ("atlassian", "readonlyagent"):
            raise HTTPException(
                status_code=403,
                detail="Only agents can update notification preferences",
            )

        if session.get("accountId") != body.accountId:
            raise HTTPException(status_code=403, detail="Access denied")

        get_notification_preferences_repo().update_notification_preferences(
            account_id=body.accountId,
            notification_preferences=[
                pref.model_dump()
                for pref in body.notificationPreferences
            ],
            display_name=session.get("displayName") or session.get("name"),
            email=session.get("email"),
            role="Agent",
        )

        return {
            "message": "Notification preferences updated successfully"
        }

    except HTTPException:
        raise

    except ValueError as e:
        raise HTTPException(
            status_code=400,
            detail=str(e)
        )

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to update notification preferences: {str(e)}"
        )

@router.get("/notification-preferences/{account_id}")
async def get_notification_preferences(
    account_id: str,
    session: dict = Depends(require_session),
):
    try:
        if session.get("accountId") != account_id:
            raise HTTPException(status_code=403, detail="Access denied")

        preferences = (
            get_notification_preferences_repo()
            .get_notification_preferences(
                account_id=account_id
            )
        )

        return {
            "notificationPreferences": preferences
        }

    except HTTPException:
        raise

    except ValueError as e:
        raise HTTPException(
            status_code=400,
            detail=str(e)
        )

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch notification preferences: {str(e)}"
        )