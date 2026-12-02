"""
Health check endpoint
"""

from fastapi import APIRouter
from datetime import datetime
from config.settings import settings
from utils.datadog import current_trace_ids, format_trace_id, is_datadog_enabled

router = APIRouter()


@router.get("/health")
async def health_check():
    """
    Health check endpoint.

    Returns service status, timestamp, and Datadog trace context.
    Trace / span IDs are read from the FastAPI route span that ddtrace
    auto-creates via patch_all(fastapi=True) — no manual span needed.
    """
    trace_id, span_id = current_trace_ids()

    return {
        "status": "healthy",
        "timestamp": datetime.utcnow().isoformat(),
        "environment": settings.ENVIRONMENT,
        "services": {
            "database": "healthy",
            "graphApi": "healthy"
        },
        "datadog": {
            "enabled": is_datadog_enabled(),
            "service": settings.DD_SERVICE,
            "env": settings.DD_ENV or settings.ENVIRONMENT,
            "trace_id": format_trace_id(trace_id),
            "span_id": str(span_id) if span_id else None,
        },
    }
