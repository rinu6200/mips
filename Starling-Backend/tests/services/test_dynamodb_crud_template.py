"""
Unit tests for services/dynamodb_crud_template.py
"""
import pytest
from unittest.mock import patch, MagicMock
from botocore.exceptions import ClientError
from services.dynamodb_crud_template import (
    DynamoCrudTemplateRepo,
    get_dynamodb_crud_template_repo,
    safe_create_no_overwrite,
)


@patch("boto3.resource")
def test_dynamodb_crud_template_init(mock_resource):
    with patch.dict("os.environ", {
        "AWS_REGION": "us-west-2",
        "DYNAMODB_EXAMPLE_TABLE": "my-table",
        "AWS_ACCESS_KEY_ID": "k",
        "AWS_SECRET_ACCESS_KEY": "s",
    }):
        repo = DynamoCrudTemplateRepo(
            table_env_var="DYNAMODB_EXAMPLE_TABLE",
            table_default_name="default-table"
        )
        assert repo.table_name == "my-table"

    # Missing region raises ValueError
    with patch.dict("os.environ", {"AWS_REGION": ""}, clear=True):
        with pytest.raises(ValueError):
            DynamoCrudTemplateRepo(
                table_env_var="DYNAMODB_EXAMPLE_TABLE",
                table_default_name="default-table"
            )


@patch("boto3.resource")
def test_create_get_batch_get(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2"}):
        repo = DynamoCrudTemplateRepo(
            table_env_var="DYNAMODB_EXAMPLE_TABLE",
            table_default_name="default-table"
        )
        repo.table = mock_table

        # 1. create_item
        item = {"pk": "1", "data": "test"}
        created = repo.create_item(
            item,
            condition_expression="attribute_not_exists(pk)",
            expression_attribute_names={"#pk": "pk"},
            expression_attribute_values={":val": "1"}
        )
        assert created == item
        mock_table.put_item.assert_called_once()

        # 2. get_item
        mock_table.get_item.return_value = {"Item": item}
        assert repo.get_item({"pk": "1"}) == item

        # 3. batch_get_items empty
        assert repo.batch_get_items([]) == []

        # 4. batch_get_items with keys
        mock_client = MagicMock()
        mock_client.batch_get_item.return_value = {"Responses": {"default-table": [item]}}
        mock_table.meta.client = mock_client
        res_batch = repo.batch_get_items([{"pk": "1"}])
        assert len(res_batch) == 1


@patch("boto3.resource")
def test_update_upsert_delete(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2"}):
        repo = DynamoCrudTemplateRepo(
            table_env_var="DYNAMODB_EXAMPLE_TABLE",
            table_default_name="default-table"
        )
        repo.table = mock_table

        # 1. update_item empty updates raises ValueError
        with pytest.raises(ValueError):
            repo.update_item(key={"pk": "1"}, updates={})

        # 2. update_item success
        mock_table.update_item.return_value = {"Attributes": {"pk": "1", "status": "done"}}
        res_up = repo.update_item(
            key={"pk": "1"},
            updates={"status": "done"},
            condition_expression="attribute_exists(pk)"
        )
        assert res_up["status"] == "done"

        # 3. upsert_item
        item = {"pk": "1", "name": "new"}
        assert repo.upsert_item(item) == item

        # 4. batch_upsert_items
        assert repo.batch_upsert_items([]) == 0
        written = repo.batch_upsert_items([{"pk": "1"}, {"pk": "2"}])
        assert written == 2

        # 5. delete_item
        assert repo.delete_item(key={"pk": "1"}, condition_expression="attribute_exists(pk)") is True
        repo.delete_item(
            key={"pk": "1"},
            condition_expression="#s = :v",
            expression_attribute_names={"#s": "status"},
            expression_attribute_values={":v": "pending"},
        )
        mock_table.delete_item.assert_called_with(
            Key={"pk": "1"},
            ConditionExpression="#s = :v",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":v": "pending"},
        )


@patch("boto3.resource")
def test_query_and_scan(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2"}):
        repo = DynamoCrudTemplateRepo(
            table_env_var="DYNAMODB_EXAMPLE_TABLE",
            table_default_name="default-table"
        )
        repo.table = mock_table

        # 1. query_by_pk
        mock_table.query.return_value = {"Items": [{"pk": "val"}]}
        items = repo.query_by_pk(pk_name="pk", pk_value="val", index_name="GSI-1", limit=10)
        assert len(items) == 1

        # 2. scan_all with pagination & max_pages
        mock_table.scan.side_effect = [
            {"Items": [{"id": 1}], "LastEvaluatedKey": "k1"},
            {"Items": [{"id": 2}], "LastEvaluatedKey": None},
        ]
        scanned = repo.scan_all(limit_per_page=1, max_pages=2)
        assert len(scanned) == 2


def test_safe_create_and_singleton():
    repo = MagicMock()
    # 1. safe_create_no_overwrite success
    repo.create_item.return_value = {"pk": "1"}
    ok, item = safe_create_no_overwrite(repo, {"pk": "1"})
    assert ok is True
    assert item == {"pk": "1"}

    # 2. safe_create_no_overwrite conditional check failed
    repo.create_item.side_effect = ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "put_item")
    ok2, item2 = safe_create_no_overwrite(repo, {"pk": "1"})
    assert ok2 is False
    assert item2 is None

    # 3. safe_create_no_overwrite generic client error
    repo.create_item.side_effect = ClientError({"Error": {"Code": "InternalError"}}, "put_item")
    with pytest.raises(ClientError):
        safe_create_no_overwrite(repo, {"pk": "1"})

    # 4. now_iso
    assert DynamoCrudTemplateRepo.now_iso().endswith("Z")

    # 5. Singleton
    with patch("services.dynamodb_crud_template.DynamoCrudTemplateRepo") as mock_cls:
        mock_cls.return_value = MagicMock()
        with patch("services.dynamodb_crud_template._template_repo", None):
            r1 = get_dynamodb_crud_template_repo()
            r2 = get_dynamodb_crud_template_repo()
            assert r1 is r2

