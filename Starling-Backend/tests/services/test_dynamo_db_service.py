"""
Unit tests for services/dynamo_db_service.py (DynamoDB service operations)
"""

import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from services.dynamo_db_service import DynamoDbService


@pytest.fixture
def service():
    return DynamoDbService()


def setup_mock_dynamo_tables(service, tables_list):
    mock_dynamo_resource = MagicMock()
    mock_dynamo_resource.Table = AsyncMock(side_effect=tables_list)

    mock_resource_cm = AsyncMock()
    mock_resource_cm.__aenter__.return_value = mock_dynamo_resource
    mock_resource_cm.__aexit__.return_value = None

    service.session = MagicMock()
    service.session.resource = MagicMock(return_value=mock_resource_cm)


class TestGetComponentFiles:
    @pytest.mark.asyncio
    async def test_get_component_files_primary_hit(self, service):
        mock_product_table = MagicMock()
        mock_product_table.get_item = AsyncMock(return_value={
            "Item": {"product_id": "P-100", "components": ["COMP-1", "COMP-2"]}
        })

        mock_component_table = MagicMock()
        mock_component_table.query = AsyncMock(side_effect=[
            {"Items": [{"componentId": "COMP-1", "file": "f1.pdf"}]},
            {"Items": [{"componentId": "COMP-2", "file": "f2.pdf"}]},
        ])

        setup_mock_dynamo_tables(service, [mock_product_table, mock_component_table])

        files = await service.get_component_files("P-100")
        assert len(files) == 2
        assert files[0]["file"] == "f1.pdf"
        assert files[1]["file"] == "f2.pdf"

    @pytest.mark.asyncio
    async def test_get_component_files_alt_hit(self, service):
        mock_product_table = MagicMock()
        mock_product_table.get_item = AsyncMock(side_effect=[
            {},
            {"Item": {"product_id": "P-100-0", "components": ["COMP-3"]}},
        ])

        mock_component_table = MagicMock()
        mock_component_table.query = AsyncMock(return_value={"Items": [{"componentId": "COMP-3"}]})

        setup_mock_dynamo_tables(service, [mock_product_table, mock_component_table])

        files = await service.get_component_files("P-100-1")
        assert len(files) == 1
        assert files[0]["componentId"] == "COMP-3"

    @pytest.mark.asyncio
    async def test_get_component_files_not_found(self, service):
        mock_product_table = MagicMock()
        mock_product_table.get_item = AsyncMock(return_value={})
        mock_component_table = MagicMock()

        setup_mock_dynamo_tables(service, [mock_product_table, mock_component_table])

        files = await service.get_component_files("NOT-EXIST")
        assert files == []

    @pytest.mark.asyncio
    async def test_get_component_files_empty_components_and_zero_suffix_fallback(self, service):
        product_table = MagicMock()
        product_table.get_item = AsyncMock(side_effect=[
            {"Item": {"product_id": "P-100-0", "components": []}},
            {},
            {"Item": {"product_id": "P-100-1", "components": ["COMP-1"]}},
        ])
        component_table = MagicMock()
        component_table.query = AsyncMock(return_value={"Items": [{"file": "file.pdf"}]})
        setup_mock_dynamo_tables(service, [product_table, component_table])

        assert await service.get_component_files("P-100-0") == []
        product_table.get_item.side_effect = [
            {},
            {"Item": {"product_id": "P-100-1", "components": ["COMP-1"]}},
        ]
        setup_mock_dynamo_tables(service, [product_table, component_table])
        files = await service.get_component_files("P-100-0")
        assert files == [{"file": "file.pdf"}]
        assert product_table.get_item.call_args_list[2].kwargs["Key"] == {
            "product_id": "P-100-1"
        }


class TestGetGroupByAsync:
    @pytest.mark.asyncio
    async def test_get_group_by_id_async_success(self, service):
        mock_table = MagicMock()
        mock_table.get_item = AsyncMock(return_value={"Item": {"groupId": "grp-1", "name": "Partners"}})

        setup_mock_dynamo_tables(service, [mock_table])

        res = await service.get_group_by_id_async("grp-1")
        assert res == {"groupId": "grp-1", "name": "Partners"}

    @pytest.mark.asyncio
    async def test_get_group_by_id_async_error(self, service):
        service.session.resource = MagicMock(side_effect=Exception("Dynamo Error"))

        res = await service.get_group_by_id_async("grp-1")
        assert res is None


class TestGetAllAgents:
    @pytest.mark.asyncio
    async def test_get_all_agents_paginated(self, service):
        mock_table = MagicMock()
        mock_table.scan = AsyncMock(side_effect=[
            {"Items": [{"accountId": "acc-1"}], "LastEvaluatedKey": {"accountId": "acc-1"}},
            {"Items": [{"accountId": "acc-2"}]},
        ])

        setup_mock_dynamo_tables(service, [mock_table])

        agents = await service.get_all_agents()
        assert len(agents) == 2
        assert agents[0]["accountId"] == "acc-1"
        assert agents[1]["accountId"] == "acc-2"

    @pytest.mark.asyncio
    async def test_get_all_agents_exception(self, service):
        service.session.resource = MagicMock(side_effect=Exception("Scan failure"))
        agents = await service.get_all_agents()
        assert agents == []


class TestLogPermissionHistoryAsync:
    @pytest.mark.asyncio
    async def test_log_permission_history_missing_permission_name(self, service):
        with pytest.raises(ValueError, match="permission_name is required"):
            await service.log_permission_history_async({})

    @pytest.mark.asyncio
    async def test_log_permission_history_success(self, service):
        mock_table = MagicMock()
        mock_table.put_item = AsyncMock(return_value={})

        setup_mock_dynamo_tables(service, [mock_table])

        item = {"permission_name": "ReadRepo"}
        res = await service.log_permission_history_async(item)
        assert res["permission_name"] == "ReadRepo"
        assert "id" in res
        assert "createdAt" in res
        mock_table.put_item.assert_called_once_with(Item=res)


class TestGetAgentByAccountId:
    @pytest.mark.asyncio
    async def test_get_agent_by_account_id_success(self, service):
        mock_table = MagicMock()
        mock_table.get_item = AsyncMock(return_value={"Item": {"accountId": "a-123", "name": "Agent 1"}})

        setup_mock_dynamo_tables(service, [mock_table])

        res = await service.get_agent_by_account_id("a-123")
        assert res == {"accountId": "a-123", "name": "Agent 1"}

    @pytest.mark.asyncio
    async def test_get_agent_by_account_id_exception(self, service):
        service.session.resource = MagicMock(side_effect=Exception("DB Error"))
        res = await service.get_agent_by_account_id("a-123")
        assert res is None


class TestArtifactoryTokensDynamo:
    @pytest.mark.asyncio
    async def test_store_artifactory_token_missing_payload(self, service):
        with pytest.raises(ValueError, match="token_response is required"):
            await service.store_artifactory_token_async({})

    @pytest.mark.asyncio
    async def test_store_artifactory_token_success(self, service):
        mock_table = MagicMock()
        mock_table.put_item = AsyncMock(return_value={})

        setup_mock_dynamo_tables(service, [mock_table])

        payload = {"token_id": "t-1", "access_token": "secret"}
        res = await service.store_artifactory_token_async(payload)
        assert res["token_id"] == "t-1"
        assert res["id"] == "t-1"
        mock_table.put_item.assert_called_once()

    @pytest.mark.asyncio
    async def test_get_artifactory_tokens_success(self, service):
        mock_table = MagicMock()
        mock_table.scan = AsyncMock(side_effect=[
            {"Items": [{"token_id": "t1"}], "LastEvaluatedKey": {"token_id": "t1"}},
            {"Items": [{"token_id": "t2"}]},
        ])

        setup_mock_dynamo_tables(service, [mock_table])

        res = await service.get_artifactory_tokens("user@mips.com")
        assert res["total"] == 2
        assert len(res["tokens"]) == 2

    @pytest.mark.asyncio
    async def test_get_artifactory_token_by_token_id_found(self, service):
        mock_table = MagicMock()
        mock_table.query = AsyncMock(return_value={"Items": [{"token_id": "t-99"}]})

        setup_mock_dynamo_tables(service, [mock_table])

        res = await service.get_artifactory_token_by_token_id("t-99", "user@mips.com")
        assert res == {"token": {"token_id": "t-99"}}

    @pytest.mark.asyncio
    async def test_get_artifactory_token_by_token_id_not_found(self, service):
        mock_table = MagicMock()
        mock_table.query = AsyncMock(return_value={"Items": []})

        setup_mock_dynamo_tables(service, [mock_table])

        res = await service.get_artifactory_token_by_token_id("t-none", "user@mips.com")
        assert res == {"token": None, "message": "Token not found"}

    @pytest.mark.asyncio
    async def test_get_artifactory_token_by_token_id_exception(self, service):
        service.session.resource = MagicMock(side_effect=Exception("Query error"))
        with pytest.raises(RuntimeError, match="Error fetching token by token_id"):
            await service.get_artifactory_token_by_token_id("t-err", "user@mips.com")

    @pytest.mark.asyncio
    async def test_log_permission_history_admin_activity_marks_failure(self, service):
        mock_table = MagicMock()
        mock_table.put_item = AsyncMock(return_value={})
        setup_mock_dynamo_tables(service, [mock_table])

        result = await service.log_permission_history_admin_activity_async(
            {"permission_name": "read", "error_details": "denied"}
        )

        assert result["outcome"] == "failure"
        assert result["metadata"]["error_details"] == "denied"
        mock_table.put_item.assert_awaited_once_with(Item=result)

    @pytest.mark.asyncio
    async def test_log_permission_history_admin_activity_requires_item(self, service):
        with pytest.raises(ValueError, match="log_item is required"):
            await service.log_permission_history_admin_activity_async({})
