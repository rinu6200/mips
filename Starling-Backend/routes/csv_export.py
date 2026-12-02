"""
FastAPI router for CSV export jobs.
Endpoints:
- POST /api/csv-export: Initiate CSV export job
- GET  /api/csv-export/status/{job_id}: Check CSV export job status
- GET  /api/csv-export/jobs/{job_id}: Alias for status endpoint
- GET  /api/csv-export/user/{user_email}: Get all export jobs for a user
"""
import asyncio
import uuid
from datetime import datetime, timezone
from typing import Optional, Dict, Any, List
from fastapi import APIRouter, Depends, HTTPException, Cookie, Path, Body

from models.csv_export_models import (
    CsvExportRequest,
    CsvExportInitResponse,
    CsvExportStatusResponse,
)
from services.csv_export_repo import get_csv_export_repo
from services.csv_export_service import get_csv_export_service
from utils.session import get_user_session_data, require_session
from utils.logger import logger

router = APIRouter(prefix="/csv-export", tags=["CSV Export"])

# Keep strong references to background tasks so Python's GC doesn't
# collect them before they finish — a common silent failure with create_task.
_running_tasks: set = set()


@router.post("", response_model=CsvExportInitResponse, status_code=202)
@router.post("/", response_model=CsvExportInitResponse, status_code=202)
@router.post("/jobs", response_model=CsvExportInitResponse, status_code=202)
async def initiate_csv_export(
    request: CsvExportRequest = Body(...),
    _:dict = Depends(require_session),
    user_session: Optional[str] = Cookie(None),
):
    """
    Initiate a CSV export workflow:
    1. Validates user email from payload or active session.
    2. Generates a unique job_id.
    3. Creates initial record in DynamoDB with download_csv_job = 0.
    4. Triggers non-blocking background task via asyncio.create_task().
    5. Returns immediately to client with 202 Accepted.
    """
    repo = get_csv_export_repo()
    service = get_csv_export_service()

    # Determine user email
    user_email = request.resolved_email()
    session_data = None

    if user_session:
        try:
            session_data = get_user_session_data(user_session)
            if not user_email and session_data:
                user_email = session_data.get("email") or session_data.get("username") or ""
        except Exception as e:
            logger.debug(f"Session parsing error: {e}")

    if not user_email:
        raise HTTPException(
            status_code=400,
            detail="user_email (or userEmail) is required to initiate CSV export."
        )

    # Generate unique job_id and timestamp
    job_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()

    created_job = None
    try:
        # Create DynamoDB record via thread pool so event loop is never blocked
        created_job = await asyncio.to_thread(
            repo.create_job,
            job_id=job_id,
            user_email=user_email,
            created_at=now_iso
        )
    except Exception as e:
        logger.error(f"Failed to create DynamoDB job record for {job_id}: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to initialize CSV export job: {str(e)}"
        )

    # Build params payload for background task
    payload_dict = request.model_dump(by_alias=True)
    payload_dict["user_email"] = user_email

    # Spawn non-blocking background task — endpoint returns immediately.
    # IMPORTANT: store the task in _running_tasks to prevent Python GC from
    # silently discarding it before it finishes (asyncio weak-refs tasks).
    task = asyncio.create_task(
        service.process_csv_export_job(
            job_id=job_id,
            request_params=payload_dict,
            session_data=session_data,
            user_session_str=user_session
        )
    )
    _running_tasks.add(task)
    task.add_done_callback(_running_tasks.discard)
    logger.info(f"Background CSV export task spawned for job {job_id} (active tasks: {len(_running_tasks)})")

    return CsvExportInitResponse(
        job_id=job_id,
        user_email=user_email,
        download_csv_job=0,
        s3_url=None,
        created_at=now_iso,
        completed_at=None,
        error=None,
        ttl=created_job.get("ttl") if created_job else None,
        message="CSV export job initiated. Poll /api/csv-export/status/{job_id} for progress."
    )


# NOTE: specific literal paths must come before parameterised paths to avoid ambiguity.
@router.get("/user/{user_email}", response_model=List[CsvExportStatusResponse])
async def get_user_csv_export_jobs(
    session: dict = Depends(require_session),
    user_email: str = Path(..., description="User email to query jobs for"),
):
    """
    Get all export jobs associated with a given user email (sorted newest first).
    Requires a GSI on `user_email` in DynamoDB; falls back to scan if GSI is absent.
    """
    if session.get("email", "").lower() != user_email.lower():
        raise HTTPException(status_code=403, detail="Access denied: you can only view your own export jobs")
    repo = get_csv_export_repo()
    try:
        jobs = await asyncio.to_thread(repo.get_jobs_by_user, user_email)
        return [
            CsvExportStatusResponse(
                job_id=j["job_id"],
                user_email=j.get("user_email"),
                download_csv_job=j.get("download_csv_job", 0),
                s3_url=j.get("s3_url"),
                created_at=j.get("created_at"),
                completed_at=j.get("completed_at"),
                error=j.get("error"),
                ttl=j.get("ttl")
            )
            for j in jobs
        ]
    except Exception as e:
        logger.error(f"Error querying jobs for {user_email}: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Error retrieving user export jobs: {str(e)}"
        )


@router.get("/status/{job_id}", response_model=CsvExportStatusResponse)
@router.get("/jobs/{job_id}", response_model=CsvExportStatusResponse)
@router.get("/{job_id}", response_model=CsvExportStatusResponse)
async def get_csv_export_status(
    _: dict = Depends(require_session),
    job_id: str = Path(..., description="The unique export job ID"),
):
    """
    Get the current status of a CSV export job.

    Response interpretation:
    - download_csv_job = 0 → CSV is still being generated (or failed, check `error`).
    - download_csv_job = 1 → CSV completed; `s3_url` contains the presigned download link.
    - error             → populated with the error message if generation failed.

    Available at:
      GET /api/csv-export/{job_id}
      GET /api/csv-export/status/{job_id}
      GET /api/csv-export/jobs/{job_id}
    """
    repo = get_csv_export_repo()

    try:
        job = await asyncio.to_thread(repo.get_job, job_id)
    except Exception as e:
        logger.error(f"Error fetching status for CSV export job {job_id}: {e}")
        raise HTTPException(
            status_code=500,
            detail=f"Error retrieving export job status: {str(e)}"
        )

    if not job:
        raise HTTPException(
            status_code=404,
            detail=f"Export job with ID '{job_id}' not found."
        )

    return CsvExportStatusResponse(
        job_id=job["job_id"],
        user_email=job.get("user_email"),
        download_csv_job=job.get("download_csv_job", 0),
        s3_url=job.get("s3_url"),
        created_at=job.get("created_at"),
        completed_at=job.get("completed_at"),
        error=job.get("error"),
        ttl=job.get("ttl")
    )

