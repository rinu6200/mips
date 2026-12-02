import pytest
from unittest.mock import patch, MagicMock
from configurator.ddb import _require_env, get_dynamodb_resource, get_configurator_tables

def test_require_env():
    with patch.dict("os.environ", {"TEST_VAR": "val123"}):
        assert _require_env("TEST_VAR") == "val123"

    with patch.dict("os.environ", {}, clear=True):
        with pytest.raises(RuntimeError) as exc_info:
            _require_env("MISSING_VAR")
        assert "Missing required environment variable: MISSING_VAR" in str(exc_info.value)

def test_get_configurator_tables():
    env_vars = {
        "AWS_REGION": "us-west-2",
        "DDB_PROJECTS_TABLE": "proj-table",
        "DDB_CONFIGURATIONS_TABLE": "cfg-table",
        "DDB_IP_NAMES_TABLE": "ip-table",
    }
    with patch.dict("os.environ", env_vars):
        with patch("boto3.resource") as mock_boto:
            mock_dynamodb = MagicMock()
            mock_boto.return_value = mock_dynamodb

            # Clear lru_cache for get_dynamodb_resource
            get_dynamodb_resource.cache_clear()

            tables = get_configurator_tables()
            assert tables.projects is not None
            assert tables.configurations is not None
            assert tables.ip_names is not None
            mock_dynamodb.Table.assert_any_call("proj-table")
            mock_dynamodb.Table.assert_any_call("cfg-table")
            mock_dynamodb.Table.assert_any_call("ip-table")
