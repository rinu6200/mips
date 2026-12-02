import os
from decimal import Decimal
from typing import Dict, Any, List
import boto3
from utils.logger import logger


def _convert_decimals(obj: Any) -> Any:
    if isinstance(obj, list):
        return [_convert_decimals(i) for i in obj]
    elif isinstance(obj, dict):
        return {k: _convert_decimals(v) for k, v in obj.items()}
    elif isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    return obj


class CustomerMasterService:

    def __init__(self):
        self.table_name = os.getenv("DYNAMODB_ACCOUNT_MASTER_TABLE")

        self.dynamodb = boto3.resource(
            "dynamodb",
            region_name=os.getenv("AWS_REGION", "us-west-2"),
            aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
            aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY"),
        )

        self.table = self.dynamodb.Table(self.table_name) if self.table_name else None

    def get_all_records(self) -> Dict[str, Any]:
        table_name = self.table_name or os.getenv("DYNAMODB_ACCOUNT_MASTER_TABLE")
        if not table_name:
            logger.error("DYNAMODB_ACCOUNT_MASTER_TABLE environment variable is not set")
            raise ValueError("DYNAMODB_ACCOUNT_MASTER_TABLE environment variable is not set")

        table = self.table if (self.table and self.table_name == table_name) else self.dynamodb.Table(table_name)

        all_items: List[Dict[str, Any]] = []
        scan_kwargs: Dict[str, Any] = {}

        try:
            while True:
                response = table.scan(**scan_kwargs)
                raw_items = response.get('Items', [])
                for item in raw_items:
                    all_items.append(_convert_decimals(item))

                last_key = response.get('LastEvaluatedKey')
                if not last_key:
                    break
                scan_kwargs['ExclusiveStartKey'] = last_key

            return {
                'success': True,
                'table': table_name,
                'count': len(all_items),
                'items': all_items,
            }
        except Exception as ex:
            logger.error(f"Failed to scan customer master table {table_name}: {ex}")
            raise
