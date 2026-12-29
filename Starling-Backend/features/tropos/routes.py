"""
Tropos (code translation) endpoints. The browser calls only these; the backend calls Nova.

Nova's JSON is returned as is. Failures are `{"error_id", "message"}`, using Nova's
error ids where it supplies one.
"""

from typing import Annotated, Any, Awaitable

from fastapi import APIRouter, Depends, HTTPException, Path
from fastapi.responses import JSONResponse

from features.tropos.access import has_tropos_access
from features.tropos.schemas import TroposSubmitRequest
from features.tropos.services import tropos_service
from features.tropos.services.tropos_service import TroposError
from utils.session import require_session

router = APIRouter(prefix="/tropos")

# The id becomes part of Nova's URL path, so nothing that could alter the path is allowed.
SessionId = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,128}$")]


def require_tropos_access(session: dict = Depends(require_session)) -> dict:
    """Signed in, not in Customer View, and in the tropos-internal group."""
    if session.get("isImpersonating"):
        raise HTTPException(status_code=403, detail="Tropos is not available in Customer View")
    if not has_tropos_access(session):
        raise HTTPException(status_code=403, detail="You don't have access to Tropos")

    return session


async def _respond(call: Awaitable[Any]) -> Any:
    try:
        return await call
    except TroposError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={"error_id": exc.error_id, "message": exc.message},
        )


@router.post("/requests")
async def submit_request(payload: TroposSubmitRequest, session: dict = Depends(require_tropos_access)):
    return await _respond(tropos_service.submit_request(payload, session["email"]))


@router.get("/requests")
async def list_requests(session: dict = Depends(require_tropos_access)):
    return await _respond(tropos_service.list_requests(session["email"]))


@router.get("/requests/{session_id}")
async def get_request(session_id: SessionId, session: dict = Depends(require_tropos_access)):
    return await _respond(tropos_service.get_request(session_id, session["email"]))


@router.post("/requests/{session_id}/cancel")
async def cancel_request(session_id: SessionId, session: dict = Depends(require_tropos_access)):
    return await _respond(tropos_service.cancel_request(session_id, session["email"]))


@router.get("/requests/{session_id}/artifact")
async def get_artifact(session_id: SessionId, session: dict = Depends(require_tropos_access)):
    return await _respond(tropos_service.get_artifact(session_id, session["email"]))
