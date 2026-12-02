import os
from decimal import Decimal
from unittest.mock import MagicMock, patch

import pytest

from services.customer_master_service import CustomerMasterService, _convert_decimals


def test_convert_decimals_recurses_through_nested_values():
    assert _convert_decimals(
        {"whole": Decimal("4"), "fraction": Decimal("1.25"), "values": [Decimal("2"), {"x": Decimal("3.5")}]}
    ) == {"whole": 4, "fraction": 1.25, "values": [2, {"x": 3.5}]}


def test_get_all_records_paginates_and_uses_table_name_from_environment():
    resource = MagicMock()
    table = resource.Table.return_value
    table.scan.side_effect = [
        {"Items": [{"id": "1", "value": Decimal("2")}], "LastEvaluatedKey": {"id": "1"}},
        {"Items": [{"id": "2", "value": Decimal("3.5")}]},
    ]
    with patch.dict(os.environ, {"DYNAMODB_ACCOUNT_MASTER_TABLE": "accounts"}), patch(
        "services.customer_master_service.boto3.resource", return_value=resource
    ):
        service = CustomerMasterService()
        result = service.get_all_records()

    assert result == {
        "success": True,
        "table": "accounts",
        "count": 2,
        "items": [{"id": "1", "value": 2}, {"id": "2", "value": 3.5}],
    }
    assert table.scan.call_args_list[1].kwargs == {"ExclusiveStartKey": {"id": "1"}}


def test_get_all_records_requires_table_name_and_surfaces_scan_errors():
    resource = MagicMock()
    with patch.dict(os.environ, {}, clear=True), patch(
        "services.customer_master_service.boto3.resource", return_value=resource
    ):
        service = CustomerMasterService()
        with pytest.raises(ValueError, match="DYNAMODB_ACCOUNT_MASTER_TABLE"):
            service.get_all_records()

    service.table_name = "accounts"
    service.table = resource.Table.return_value
    service.table.scan.side_effect = RuntimeError("scan failed")
    with pytest.raises(RuntimeError, match="scan failed"):
        service.get_all_records()
