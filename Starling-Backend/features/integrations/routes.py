"""
System-integration endpoints, authenticated with Entra client-credentials tokens
(see utils/integration_auth.py) instead of the user session cookie.

Responses follow the contract agreed with the integration team rather than
FastAPI defaults: validation failures are 400 with an `errors` list (not 422),
and unexpected failures are 500 with a `reference` to quote when reporting.
"""

import json
import uuid
from typing import Any, Optional

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from features.integrations.schemas import ProductMasterEvent
from features.integrations.services.product_master_feed_service import (
    accept_product_master_event,
)
from utils.integration_auth import IntegrationClient, require_integration_client
from utils.logger import logger

router = APIRouter(prefix="/integrations")

_LOG_PREFIX = "[integrations.routes] [product_master]"
MAX_BODY_BYTES = 1_000_000  # largest real product is ~21 KB


def _rejected(errors: list[dict], correlation_id: Optional[str] = None) -> JSONResponse:
    logger.warning(f"{_LOG_PREFIX} 400 correlationId={correlation_id} errors={errors}")
    return JSONResponse(
        status_code=status.HTTP_400_BAD_REQUEST,
        content={"status": "Rejected", "correlationId": correlation_id, "errors": errors},
    )


def _field_path(loc: tuple) -> str:
    return ".".join(str(part) for part in loc)


def _correlation_id_of(body: Any) -> Optional[str]:
    if isinstance(body, dict) and isinstance(body.get("CorrelationId"), str):
        return body["CorrelationId"].strip()[:128] or None
    return None


@router.post("/product-master", status_code=status.HTTP_202_ACCEPTED)
async def receive_product_master_event(
    request: Request,
    caller: IntegrationClient = Depends(require_integration_client),
):
    # The token is verified (dependency) before the body is read.
    declared_length = request.headers.get("content-length")
    if declared_length and declared_length.isdigit() and int(declared_length) > MAX_BODY_BYTES:
        return JSONResponse(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            content={"status": "Rejected", "errors": [{"field": None, "message": "Payload too large"}]},
        )

    raw = await request.body()
    if len(raw) > MAX_BODY_BYTES:
        return JSONResponse(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            content={"status": "Rejected", "errors": [{"field": None, "message": "Payload too large"}]},
        )

    try:
        body = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return _rejected([{"field": None, "message": "Body must be UTF-8 encoded JSON"}])

    correlation_id = _correlation_id_of(body)

    if not isinstance(body, dict):
        return _rejected([{"field": None, "message": "Body must be a JSON object"}], correlation_id)

    try:
        event = ProductMasterEvent.model_validate(body)
    except ValidationError as exc:
        errors = [{"field": _field_path(err["loc"]), "message": err["msg"]} for err in exc.errors()]
        return _rejected(errors, correlation_id)

    try:
        return accept_product_master_event(event, caller)
    except Exception:
        reference = str(uuid.uuid4())
        logger.exception(
            f"{_LOG_PREFIX} 500 reference={reference} correlationId={event.CorrelationId}"
        )
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"status": "Error", "correlationId": event.CorrelationId, "reference": reference},
        )
