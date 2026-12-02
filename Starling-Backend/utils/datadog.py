"""
Datadog bootstrap helpers.
"""

from __future__ import annotations

import os
import logging as _stdlib_logging
from typing import Optional

from config.settings import settings

try:
    from ddtrace import config, patch_all, tracer
except ImportError:  # pragma: no cover - handled at runtime when ddtrace is absent
    config = None
    patch_all = None
    tracer = None


_DATADOG_INITIALIZED = False


def is_datadog_enabled() -> bool:
    """Return True when Datadog tracing is configured and importable."""
    return bool(settings.DD_TRACE_ENABLED and tracer is not None and patch_all is not None)


def setup_datadog() -> bool:
    """
    Initialize Datadog tracing before the app imports instrumented libraries.

    Returns:
        True  — initialization succeeded.
        False — Datadog is disabled OR initialization raised an exception
                (the exception is logged; the app continues without APM).
    """
    global _DATADOG_INITIALIZED

    if _DATADOG_INITIALIZED:
        return True

    if not is_datadog_enabled():
        return False

    try:
        os.environ.setdefault("DD_SERVICE", settings.DD_SERVICE)
        os.environ.setdefault("DD_ENV", settings.DD_ENV or settings.ENVIRONMENT)
        if settings.DD_VERSION:
            os.environ.setdefault("DD_VERSION", settings.DD_VERSION)
        os.environ.setdefault("DD_AGENT_HOST", settings.DD_AGENT_HOST)
        os.environ.setdefault("DD_TRACE_AGENT_PORT", str(settings.DD_TRACE_AGENT_PORT))
        os.environ.setdefault("DD_LOGS_INJECTION", str(settings.DD_LOGS_INJECTION).lower())
        os.environ.setdefault(
            "DD_RUNTIME_METRICS_ENABLED",
            str(settings.DD_RUNTIME_METRICS_ENABLED).lower(),
        )

        # logging=True patches Python's stdlib logging so that dd.trace_id /
        # dd.span_id attributes are automatically populated on every LogRecord,
        # enabling log-to-trace correlation in the Datadog UI without any
        # manual injection in application code.
        patch_all(fastapi=True, httpx=True, requests=True, redis=True, logging=True)

        tracer.set_tags(
            {
                "env": settings.DD_ENV or settings.ENVIRONMENT,
                "service": settings.DD_SERVICE,
            }
        )
        if settings.DD_VERSION:
            tracer.set_tags({"version": settings.DD_VERSION})

        if config is not None:
            config.fastapi["service_name"] = settings.DD_SERVICE
            config.httpx["service"] = f"{settings.DD_SERVICE}-http"
            config.requests["service"] = f"{settings.DD_SERVICE}-http"
            config.redis["service"] = f"{settings.DD_SERVICE}-redis"

        _DATADOG_INITIALIZED = True
        return True

    except Exception as exc:  # pragma: no cover
        # Use stdlib directly to avoid importing the project logger (circular risk)
        _stdlib_logging.getLogger("mips-api").error(
            "Datadog initialization failed — running without APM: %s", exc
        )
        return False


def current_trace_ids() -> tuple[Optional[int], Optional[int]]:
    """Expose the active trace and span ids for log correlation."""
    if tracer is None:
        return None, None

    span = tracer.current_span()
    if span is None:
        return None, None

    return span.trace_id, span.span_id


def format_trace_id(trace_id: Optional[int]) -> Optional[str]:
    """Return the trace id in the hex format shown in Datadog."""
    if trace_id is None:
        return None
    return f"{trace_id:032x}"
