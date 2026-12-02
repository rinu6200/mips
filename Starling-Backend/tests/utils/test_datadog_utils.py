import pytest
from unittest.mock import MagicMock, patch
from utils.datadog import (
    is_datadog_enabled,
    setup_datadog,
    current_trace_ids,
    format_trace_id,
)

def test_is_datadog_enabled():
    with patch("utils.datadog.settings") as mock_settings:
        with patch("utils.datadog.tracer", MagicMock()):
            with patch("utils.datadog.patch_all", MagicMock()):
                mock_settings.DD_TRACE_ENABLED = True
                assert is_datadog_enabled() is True

                mock_settings.DD_TRACE_ENABLED = False
                assert is_datadog_enabled() is False

def test_setup_datadog_enabled_and_already_initialized():
    with patch("utils.datadog._DATADOG_INITIALIZED", True):
        assert setup_datadog() is True

    with patch("utils.datadog._DATADOG_INITIALIZED", False):
        with patch("utils.datadog.is_datadog_enabled", return_value=False):
            assert setup_datadog() is False

        with patch("utils.datadog.is_datadog_enabled", return_value=True):
            with patch("utils.datadog.patch_all") as mock_patch:
                with patch("utils.datadog.tracer") as mock_tracer:
                    with patch("utils.datadog.config", MagicMock()):
                        with patch("utils.datadog.settings") as mock_settings:
                            mock_settings.DD_SERVICE = "mips-api"
                            mock_settings.DD_ENV = "production"
                            mock_settings.DD_VERSION = "1.0.0"
                            mock_settings.DD_AGENT_HOST = "localhost"
                            mock_settings.DD_TRACE_AGENT_PORT = 8126
                            mock_settings.DD_LOGS_INJECTION = True
                            mock_settings.DD_RUNTIME_METRICS_ENABLED = True

                            res = setup_datadog()
                            assert res is True
                            mock_patch.assert_called_once()
                            mock_tracer.set_tags.assert_called()

def test_current_trace_ids_and_format():
    assert format_trace_id(None) is None
    assert format_trace_id(12345) == "00000000000000000000000000003039"

    # tracer is None
    with patch("utils.datadog.tracer", None):
        assert current_trace_ids() == (None, None)

    # tracer present but no active span
    mock_tracer = MagicMock()
    mock_tracer.current_span.return_value = None
    with patch("utils.datadog.tracer", mock_tracer):
        assert current_trace_ids() == (None, None)

    # active span present
    mock_span = MagicMock()
    mock_span.trace_id = 100
    mock_span.span_id = 200
    mock_tracer.current_span.return_value = mock_span
    with patch("utils.datadog.tracer", mock_tracer):
        assert current_trace_ids() == (100, 200)
