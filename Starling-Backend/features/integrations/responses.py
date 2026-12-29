"""
One response shape for every integration endpoint, success or failure:

    {"status": "<outcome>", "message": "<text>", "errors": [{"field": ..., "message": ...}]}

`status` is the outcome (Created / Updated / Ignored / Accepted on success,
Rejected for a 4xx, Error for a 5xx); `errors` is always present and empty
unless the request failed validation.

Errors raised before the route runs (401/403/503 from the token check, 404/405
from routing) would otherwise use FastAPI's `{"detail": ...}`; the handler
below gives them this shape too, for integration paths only.
"""

from typing import Optional

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

INTEGRATIONS_PATH_PREFIX = "/api/integrations/"


def integration_response(
    status_code: int,
    status: str,
    message: str,
    errors: Optional[list[dict]] = None,
    headers: Optional[dict] = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"status": status, "message": message, "errors": errors or []},
        headers=headers,
    )


def add_integration_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(StarletteHTTPException)
    async def _http_exception(request: Request, exc: StarletteHTTPException):
        if not request.url.path.startswith(INTEGRATIONS_PATH_PREFIX):
            return await http_exception_handler(request, exc)
        return integration_response(
            status_code=exc.status_code,
            status="Error" if exc.status_code >= 500 else "Rejected",
            message=str(exc.detail),
            headers=getattr(exc, "headers", None),
        )
