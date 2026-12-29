"""
System-integration endpoints, authenticated with Entra client-credentials tokens
(see utils/integration_auth.py) instead of the user session cookie.

Every response, success or failure, has the shape agreed with the integration
team (see features/integrations/responses.py): `status`, `message`, `errors`.
Validation failures are 400 (not FastAPI's 422) with one entry per field in
`errors`; unexpected failures are 500 with a reference to quote in `message`.
"""

import json
import uuid

from fastapi import APIRouter, Depends, Request, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from features.integrations.responses import integration_response
from features.integrations.schemas import ProductMasterEvent
from features.integrations.services.product_master_feed_service import (
    process_product_master_event,
)
from utils.integration_auth import IntegrationClient, require_integration_client
from utils.logger import logger

router = APIRouter(prefix="/integrations")

_LOG_PREFIX = "[integrations.routes] [product_master]"
MAX_BODY_BYTES = 1_000_000  # largest real product is ~21 KB


def _rejected(message: str, errors: list[dict] | None = None) -> JSONResponse:
    logger.warning(f"{_LOG_PREFIX} 400 message={message} errors={errors}")
    return integration_response(status.HTTP_400_BAD_REQUEST, "Rejected", message, errors)


def _too_large() -> JSONResponse:
    return integration_response(
        status.HTTP_413_CONTENT_TOO_LARGE, "Rejected", "Payload too large. The limit is 1 MB."
    )


def _field_path(loc: tuple) -> str:
    return ".".join(str(part) for part in loc)


@router.post("/product-master")
async def receive_product_master_event(
    request: Request,
    caller: IntegrationClient = Depends(require_integration_client),
):
    # The token is verified (dependency) before the body is read.
    declared_length = request.headers.get("content-length")
    if declared_length and declared_length.isdigit() and int(declared_length) > MAX_BODY_BYTES:
        return _too_large()

    raw = await request.body()
    if len(raw) > MAX_BODY_BYTES:
        return _too_large()

    try:
        body = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return _rejected("Body must be UTF-8 encoded JSON.")

    if not isinstance(body, dict):
        return _rejected("Body must be a JSON object.")

    try:
        event = ProductMasterEvent.model_validate(body)
    except ValidationError as exc:
        errors = [{"field": _field_path(err["loc"]), "message": err["msg"]} for err in exc.errors()]
        return _rejected("The message failed validation. No data was changed.", errors)

    try:
        result = await run_in_threadpool(process_product_master_event, event, caller)
    except Exception:
        reference = str(uuid.uuid4())
        product_id = event.Request.Product.ProductID if event.Request.Product else None
        logger.exception(f"{_LOG_PREFIX} 500 reference={reference} productId={product_id}")
        return integration_response(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "Error",
            f"Unexpected error. Quote reference {reference} when reporting it.",
        )

    # 202: acknowledged, but the message had no rows to save (feature versions without features).
    return integration_response(
        status.HTTP_202_ACCEPTED if result["status"] == "Accepted" else status.HTTP_200_OK,
        result["status"],
        result["message"],
    )
