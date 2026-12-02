"""
Logging utility
"""

import logging
import sys

from config.settings import settings

# ---------------------------------------------------------------------------
# Log format with Datadog trace correlation placeholders.
#
# When setup_datadog() runs patch_all(logging=True), ddtrace's logging
# integration automatically sets dd.trace_id, dd.span_id, dd.service,
# dd.env, and dd.version on every LogRecord — no manual injection needed.
#
# When ddtrace is absent or disabled, the custom record factory below
# supplies "0" defaults so the format string always resolves cleanly.
# ---------------------------------------------------------------------------
_DD_FORMAT = (
    "%(asctime)s - %(name)s - %(levelname)s "
    "[dd.trace_id=%(dd.trace_id)s dd.span_id=%(dd.span_id)s] "
    "%(message)s"
)

# --- Fallback defaults for dd.* attributes when ddtrace is not active ------
_original_record_factory = logging.getLogRecordFactory()


def _dd_record_factory(*args, **kwargs):
    """Ensure dd.* attributes always exist on every LogRecord."""
    record = _original_record_factory(*args, **kwargs)
    # ddtrace's logging patch will overwrite these with real values.
    # The setdefault-style check keeps them as-is if ddtrace already set them.
    record.__dict__.setdefault("dd.trace_id", "0")
    record.__dict__.setdefault("dd.span_id", "0")
    record.__dict__.setdefault("dd.service", settings.DD_SERVICE)
    record.__dict__.setdefault("dd.env", settings.DD_ENV or settings.ENVIRONMENT)
    record.__dict__.setdefault("dd.version", settings.DD_VERSION or "")
    return record


logging.setLogRecordFactory(_dd_record_factory)

# Configure logging
logging.basicConfig(
    level=getattr(logging, settings.LOG_LEVEL),
    format=_DD_FORMAT,
    handlers=[
        logging.StreamHandler(sys.stdout)
    ]
)

logger = logging.getLogger("mips-api")


def log_with_context(level: str, message: str, **context):
    """
    Log message with additional key=value context pairs appended.

    Trace / span IDs are injected automatically into every log record by
    ddtrace's logging patch (enabled via setup_datadog → patch_all(logging=True)).
    No manual dd.trace_id injection is needed here.
    """
    context_str = " | ".join([f"{k}={v}" for k, v in context.items()])
    full_message = f"{message} | {context_str}" if context else message

    if level == "INFO":
        logger.info(full_message)
    elif level == "WARNING":
        logger.warning(full_message)
    elif level == "ERROR":
        logger.error(full_message)
    elif level == "DEBUG":
        logger.debug(full_message)
