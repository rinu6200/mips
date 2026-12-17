import pytest
from unittest.mock import AsyncMock, patch, MagicMock
from fastapi.testclient import TestClient
from application import app

client = TestClient(app)

@pytest.fixture
def mock_session_agent():
    with patch("routes.jira.validate_user_session") as mock_val:
        mock_val.return_value = {
            "email": "agent@mips.com",
            "accountType": "atlassian",
            "accountId": "agent-acc-123",
            "groups": []
        }
        yield mock_val

@pytest.mark.asyncio
async def test_get_product_hierarchy_non_configured_project(mock_session_agent):
    """Projects not in DynamoDB should return hasProductHierarchy=False."""
    with patch("routes.jira.is_jira_enabled", return_value=True), \
         patch("routes.jira.DynamoDbService.get_product_hierarchy_for_project", new_callable=AsyncMock) as mock_get_hier:
        mock_get_hier.return_value = []
        response = client.get("/api/jira/projects/OTHER/product-hierarchy?project_name=OTHER")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["hasProductHierarchy"] is False
        assert data["l1"] is None
        assert data["l2Options"] == []

@pytest.mark.asyncio
async def test_get_product_hierarchy_by_project_name(mock_session_agent):
    """Project name matching DynamoDB items returns L1 and L2 options with 'None' first."""
    mock_items = [
        {"projectKey": "ASIP", "l1": "ASIP DESIGNER - ASIP PROGRAMMER", "l2": "COMPILER", "productId": "10103486"},
        {"projectKey": "ASIP", "l1": "ASIP DESIGNER - ASIP PROGRAMMER", "l2": "None", "productId": "10103481"},
        {"projectKey": "ASIP", "l1": "ASIP DESIGNER - ASIP PROGRAMMER", "l2": "CHESSDE IDE", "productId": "10103482"},
    ]
    with patch("routes.jira.is_jira_enabled", return_value=True), \
         patch("routes.jira.DynamoDbService.get_product_hierarchy_for_project", new_callable=AsyncMock) as mock_get_hier:
        mock_get_hier.return_value = mock_items

        response = client.get("/api/jira/projects/10400/product-hierarchy?project_name=ASIP")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["hasProductHierarchy"] is True
        assert data["projectName"] == "ASIP"
        # L1 is extracted dynamically from DynamoDB record, NOT hardcoded
        assert data["l1"] == "ASIP DESIGNER - ASIP PROGRAMMER"
        
        # 'None' must be the first option
        assert data["l2Options"][0] == {"value": "None", "label": "None"}
        # Remaining options sorted alphabetically
        labels = [opt["label"] for opt in data["l2Options"]]
        assert labels == ["None", "CHESSDE IDE", "COMPILER"]

@pytest.mark.asyncio
async def test_get_product_hierarchy_dynamic_future_project(mock_session_agent):
    """Any new future project added to DynamoDB is automatically discovered with zero code changes."""
    mock_items = [
        {"projectKey": "NEW_FUTURE_PROJ", "l1": "CUSTOM FUTURE L1 SUITE", "l2": "SubModule A", "productId": "555001"},
        {"projectKey": "NEW_FUTURE_PROJ", "l1": "CUSTOM FUTURE L1 SUITE", "l2": "None", "productId": "555000"},
    ]
    with patch("routes.jira.is_jira_enabled", return_value=True), \
         patch("routes.jira.DynamoDbService.get_product_hierarchy_for_project", new_callable=AsyncMock) as mock_get_hier:
        mock_get_hier.return_value = mock_items

        response = client.get("/api/jira/projects/99999/product-hierarchy?project_name=NEW_FUTURE_PROJ")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["hasProductHierarchy"] is True
        assert data["projectName"] == "NEW_FUTURE_PROJ"
        assert data["l1"] == "CUSTOM FUTURE L1 SUITE"
        assert data["l2Options"][0] == {"value": "None", "label": "None"}
        assert data["l2Options"][1] == {"value": "SubModule A", "label": "SubModule A"}

@pytest.mark.asyncio
async def test_create_linked_request_validation_errors(mock_session_agent):
    """Test validation errors when L1 doesn't match DynamoDB's L1, or L2 is invalid/missing."""
    mock_items = [
        {"projectKey": "ASIP", "l1": "ASIP DESIGNER - ASIP PROGRAMMER", "l2": "None", "productId": "10103481"}
    ]
    with patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.validate_user_session", return_value={
             "email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-acc-123", "groups": []
         }), \
         patch("features.jira.services.linked_issue_service.LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD", "customfield_10763"), \
         patch("features.jira.routes.get_jira_client") as mock_client_getter, \
         patch("features.jira.services.linked_issue_service._resolve_account_info", new_callable=AsyncMock) as mock_res_acc, \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_linked_product_hierarchy_project_keys", new_callable=AsyncMock, return_value={"ASIP"}), \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_product_hierarchy_for_project", new_callable=AsyncMock) as mock_get_hier:
        mock_client = MagicMock()
        mock_client.get_all_projects = AsyncMock(return_value={"success": True, "data": [{"id": "10400", "key": "ASIP2", "name": "ASIP"}]})
        mock_client.get_priorities = AsyncMock(return_value={"success": True, "data": [{"id": "1", "name": "High"}]})
        mock_client.get_custom_field_options = AsyncMock(
            return_value={"success": True, "options": [{"value": "Regression Testing", "label": "Regression Testing"}]}
        )
        mock_client_getter.return_value = mock_client
        mock_res_acc.return_value = ("atlassian", None)
        mock_get_hier.return_value = mock_items

        # 0. Missing Priority or Occurred At when configured on the issue type
        res0 = client.post("/api/jira/tickets/UN-100/linked-requests", json={
            "projectId": "10400",
            "projectName": "ASIP",
            "issueTypeId": "10001",
            "priorityId": "",
            "summary": "Test Summary",
            "description": "Test Desc",
            "occurredAt": "",
            "productL1": "ASIP DESIGNER - ASIP PROGRAMMER",
            "productL2": "None"
        })
        assert res0.status_code == 400
        assert "Priority" in res0.json()["error"]
        assert "Occurred At" in res0.json()["error"]

        # 1. Incorrect L1
        res = client.post("/api/jira/tickets/UN-100/linked-requests", json={
            "projectId": "10400",
            "projectName": "ASIP",
            "issueTypeId": "10001",
            "priorityId": "2",
            "occurredAt": "Regression Testing",
            "summary": "Test Summary",
            "description": "Test Desc",
            "productL1": "INCORRECT L1",
            "productL2": "None"
        })
        assert res.status_code == 400
        assert "Invalid Product L1" in res.json()["error"]

        # 2. Missing L2
        res2 = client.post("/api/jira/tickets/UN-100/linked-requests", json={
            "projectId": "10400",
            "projectName": "ASIP",
            "issueTypeId": "10001",
            "priorityId": "2",
            "occurredAt": "Regression Testing",
            "summary": "Test Summary",
            "description": "Test Desc",
            "productL1": "ASIP DESIGNER - ASIP PROGRAMMER",
            "productL2": ""
        })
        assert res2.status_code == 400
        assert "Product L2 is required" in res2.json()["error"]

        # 3. Invalid L2 (not found in DynamoDB)
        with patch("features.jira.services.linked_issue_service.DynamoDbService.get_product_id_for_l2", new_callable=AsyncMock) as mock_pid:
            mock_pid.return_value = None
            res3 = client.post("/api/jira/tickets/UN-100/linked-requests", json={
                "projectId": "10400",
                "projectName": "ASIP",
                "issueTypeId": "10001",
                "priorityId": "2",
                "occurredAt": "Regression Testing",
                "summary": "Test Summary",
                "description": "Test Desc",
                "productL1": "ASIP DESIGNER - ASIP PROGRAMMER",
                "productL2": "NonExistent"
            })
            assert res3.status_code == 400
            assert "Invalid Product L2" in res3.json()["error"]

@pytest.mark.asyncio
async def test_create_linked_request_success(mock_session_agent):
    """Test successful linked request creation with 5-key Forge Product Hierarchy payload dynamically fetched."""
    mock_items = [
        {"projectKey": "ASIP", "l1": "ASIP DESIGNER - ASIP PROGRAMMER", "l2": "None", "productId": "10103481"}
    ]
    with patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.validate_user_session", return_value={
             "email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-acc-123", "groups": []
         }), \
         patch("features.jira.services.linked_issue_service.LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD", "customfield_10763"), \
         patch("features.jira.routes.get_jira_client") as mock_client_getter, \
         patch("features.jira.services.linked_issue_service._resolve_account_info", new_callable=AsyncMock) as mock_res_acc, \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_linked_product_hierarchy_project_keys", new_callable=AsyncMock, return_value={"ASIP"}), \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_product_hierarchy_for_project", new_callable=AsyncMock) as mock_get_hier, \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_product_id_for_l2", new_callable=AsyncMock) as mock_pid:
        
        mock_client = MagicMock()
        mock_client.get_all_projects = AsyncMock(return_value={"success": True, "data": [{"id": "10400", "key": "ASIP2", "name": "ASIP"}]})
        mock_client.create_core_issue = AsyncMock(return_value={"success": True, "data": {"key": "ASIP-101"}})
        mock_client.link_issues = AsyncMock(return_value={"success": True})
        mock_client_getter.return_value = mock_client
        mock_res_acc.return_value = ("atlassian", None)
        mock_get_hier.return_value = mock_items
        mock_pid.return_value = "10103481"

        res = client.post("/api/jira/tickets/UN-100/linked-requests", json={
            "projectId": "10400",
            "projectName": "ASIP",
            "issueTypeId": "10001",
            "priorityId": "2",
            "occurredAt": "Regression Testing",
            "summary": "Test Summary",
            "description": "Test Desc",
            "productL1": "ASIP DESIGNER - ASIP PROGRAMMER",
            "productL2": "None"
        })
        assert res.status_code == 200
        assert res.json()["success"] is True

        call_args = mock_client.create_core_issue.call_args[0][0]
        fields = call_args["fields"]
        
        field_id = "customfield_10763"
        assert field_id in fields
        assert fields[field_id] == {
            "L1": "ASIP DESIGNER - ASIP PROGRAMMER",
            "L2": "None",
            "L3": "",
            "L4": "",
            "productId": "10103481"
        }


@pytest.mark.asyncio
async def test_get_projects_linked_only_filters_by_dynamodb_table(mock_session_agent):
    """When linkedOnly=true, only Jira projects present in DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE are returned."""
    all_jira_projects = [
        {"id": "10400", "key": "ASIP2", "name": "ASIP"},
        {"id": "10401", "key": "P10047092", "name": "ARC Infrastructure"},
        {"id": "10402", "key": "OTHER", "name": "Unrelated Project"},
    ]

    with patch("routes.jira.is_jira_enabled", return_value=True), \
         patch("routes.jira.get_jira_client") as mock_client_getter, \
         patch(
             "routes.jira.DynamoDbService.get_linked_product_hierarchy_project_keys",
             new_callable=AsyncMock,
         ) as mock_get_keys:
        mock_client = MagicMock()
        mock_client.get_all_projects = AsyncMock(return_value={"success": True, "data": all_jira_projects})
        mock_client_getter.return_value = mock_client
        mock_get_keys.return_value = {"ASIP", "P10047092"}

        # With linkedOnly=true: only ASIP (matched by name) and P10047092 (matched by key)
        res_linked = client.get("/api/jira/projects?linkedOnly=true")
        assert res_linked.status_code == 200
        data_linked = res_linked.json()
        assert data_linked["success"] is True
        assert [p["id"] for p in data_linked["projects"]] == ["10400", "10401"]
        mock_get_keys.assert_awaited_once()

        # Without linkedOnly: all Jira projects are returned
        mock_get_keys.reset_mock()
        res_all = client.get("/api/jira/projects")
        assert res_all.status_code == 200
        data_all = res_all.json()
        assert data_all["success"] is True
        assert [p["id"] for p in data_all["projects"]] == ["10400", "10401", "10402"]
        mock_get_keys.assert_not_awaited()


@pytest.mark.asyncio
async def test_create_linked_request_succeeds_without_priority_and_occurred_at_for_story_epic(mock_session_agent):
    """Creating a linked Story/Epic where Priority and Occurred At are not configured should succeed and omit both fields."""
    mock_items = [
        {"projectKey": "ASIP", "l1": "ASIP DESIGNER - ASIP PROGRAMMER", "l2": "None", "productId": "10103481"}
    ]
    with patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.validate_user_session", return_value={
             "email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-acc-123", "groups": []
         }), \
         patch("features.jira.services.linked_issue_service.LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD", "customfield_10763"), \
         patch("features.jira.services.linked_issue_service.OCCURRED_AT_CUSTOM_FIELD", "customfield_10354"), \
         patch("features.jira.routes.get_jira_client") as mock_client_getter, \
         patch("features.jira.services.linked_issue_service._resolve_account_info", new_callable=AsyncMock) as mock_res_acc, \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_linked_product_hierarchy_project_keys", new_callable=AsyncMock, return_value={"ASIP"}), \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_product_hierarchy_for_project", new_callable=AsyncMock) as mock_get_hier, \
         patch("features.jira.services.linked_issue_service.DynamoDbService.get_product_id_for_l2", new_callable=AsyncMock) as mock_pid:

        mock_client = MagicMock()
        mock_client.get_priorities = AsyncMock(return_value={"success": True, "data": []})
        mock_client.get_custom_field_options = AsyncMock(return_value={"success": True, "options": []})
        mock_client.get_all_projects = AsyncMock(return_value={"success": True, "data": [{"id": "10400", "key": "ASIP2", "name": "ASIP"}]})
        mock_client.create_core_issue = AsyncMock(return_value={"success": True, "data": {"key": "ASIP-202"}})
        mock_client.link_issues = AsyncMock(return_value={"success": True})
        mock_client_getter.return_value = mock_client
        mock_res_acc.return_value = ("atlassian", None)
        mock_get_hier.return_value = mock_items
        mock_pid.return_value = "10103481"

        res = client.post("/api/jira/tickets/UN-100/linked-requests", json={
            "projectId": "10400",
            "projectName": "ASIP",
            "issueTypeId": "20002",
            "summary": "Story without priority or occurredAt",
            "description": "Test Story Desc",
            "productL1": "ASIP DESIGNER - ASIP PROGRAMMER",
            "productL2": "None"
        })
        assert res.status_code == 200
        assert res.json()["success"] is True

        fields = mock_client.create_core_issue.call_args[0][0]["fields"]
        assert "priority" not in fields
        assert "customfield_10354" not in fields
        assert fields["project"] == {"id": "10400"}
        assert fields["issuetype"] == {"id": "20002"}
        assert fields["summary"] == "Story without priority or occurredAt"


@pytest.mark.asyncio
async def test_create_linked_request_partial_priority_only_validation(mock_session_agent):
    """When only Priority is configured on the issue type (and Occurred At is not), missing Priority returns 400 listing only Priority."""
    with patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.validate_user_session", return_value={
             "email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-acc-123", "groups": []
         }), \
         patch("features.jira.services.linked_issue_service.OCCURRED_AT_CUSTOM_FIELD", "customfield_10354"), \
         patch("features.jira.routes.get_jira_client") as mock_client_getter, \
         patch("features.jira.services.linked_issue_service._resolve_account_info", new_callable=AsyncMock) as mock_res_acc:
        mock_client = MagicMock()
        mock_client.get_priorities = AsyncMock(return_value={"success": True, "data": [{"id": "1", "name": "High"}]})
        mock_client.get_custom_field_options = AsyncMock(return_value={"success": True, "options": []})
        mock_client_getter.return_value = mock_client
        mock_res_acc.return_value = ("atlassian", None)

        res = client.post("/api/jira/tickets/UN-100/linked-requests", json={
            "projectId": "10400",
            "issueTypeId": "10001",
            "summary": "Missing only priority",
            "description": "Desc",
        })
        assert res.status_code == 400
        assert res.json()["error"] == "Missing required fields: Priority"


@pytest.mark.asyncio
async def test_get_projects_linked_only_returns_500_on_dynamodb_error(mock_session_agent):
    """When DynamoDB scan fails, GET /api/jira/projects?linkedOnly=true returns HTTP 500 instead of 200 []."""
    with patch("routes.jira.is_jira_enabled", return_value=True), \
         patch("routes.jira.get_jira_client") as mock_client_getter, \
         patch(
             "routes.jira.DynamoDbService.get_linked_product_hierarchy_project_keys",
             new_callable=AsyncMock,
             side_effect=RuntimeError("DynamoDB unavailable"),
         ):
        mock_client = MagicMock()
        mock_client.get_all_projects = AsyncMock(return_value={"success": True, "data": []})
        mock_client_getter.return_value = mock_client

        res = client.get("/api/jira/projects?linkedOnly=true")
        assert res.status_code == 500


@pytest.mark.asyncio
async def test_dynamo_get_linked_product_hierarchy_project_keys_pagination_and_errors():
    """Unit test DynamoDbService.get_linked_product_hierarchy_project_keys pagination, missing table, and scan failure."""
    from services.dynamo_db_service import DynamoDbService

    service = DynamoDbService()

    # 1. Missing table config raises RuntimeError
    with patch("services.dynamo_db_service.settings") as mock_settings:
        mock_settings.DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE = None
        with pytest.raises(RuntimeError, match="not configured"):
            await service.get_linked_product_hierarchy_project_keys()

    # 2. Pagination via LastEvaluatedKey collects all distinct trimmed keys
    mock_table = AsyncMock()
    mock_table.scan.side_effect = [
        {
            "Items": [{"projectKey": " ASIP "}, {"projectKey": "P10047092"}, {"projectKey": ""}],
            "LastEvaluatedKey": {"projectKey": "P10047092"},
        },
        {
            "Items": [{"projectKey": "P10019796"}, {"projectKey": "ASIP"}],
        },
    ]
    mock_dynamodb = MagicMock()
    mock_dynamodb.Table = AsyncMock(return_value=mock_table)
    mock_cm = AsyncMock()
    mock_cm.__aenter__.return_value = mock_dynamodb
    mock_cm.__aexit__.return_value = False
    service.session = MagicMock()
    service.session.resource.return_value = mock_cm

    with patch("services.dynamo_db_service.settings") as mock_settings:
        mock_settings.DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE = "starling-jira-product-hierarchy"
        mock_settings.AWS_REGION = "us-west-2"
        keys = await service.get_linked_product_hierarchy_project_keys()
        assert keys == {"ASIP", "P10047092", "P10019796"}
        assert mock_table.scan.await_count == 2

    # 3. Scan error raises RuntimeError
    mock_table.scan.side_effect = Exception("AccessDenied")
    with patch("services.dynamo_db_service.settings") as mock_settings:
        mock_settings.DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE = "starling-jira-product-hierarchy"
        mock_settings.AWS_REGION = "us-west-2"
        with pytest.raises(RuntimeError, match="AccessDenied"):
            await service.get_linked_product_hierarchy_project_keys()


@pytest.mark.asyncio
async def test_create_linked_request_blocks_disallowed_and_spoofed_projects(mock_session_agent):
    """Direct API calls targeting a project outside the DynamoDB allowlist (even with spoofed projectName) return 403 before create_core_issue."""
    with patch("features.jira.routes.is_jira_enabled", return_value=True), \
         patch("features.jira.routes.validate_user_session", return_value={
             "email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-acc-123", "groups": []
         }), \
         patch("features.jira.routes.get_jira_client") as mock_client_getter, \
         patch("features.jira.services.linked_issue_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", None)), \
         patch(
             "features.jira.services.linked_issue_service.DynamoDbService.get_linked_product_hierarchy_project_keys",
             new_callable=AsyncMock,
             return_value={"ASIP", "P10047092"},
         ):
        mock_client = MagicMock()
        mock_client.get_all_projects = AsyncMock(
            return_value={
                "success": True,
                "data": [
                    {"id": "10400", "key": "ASIP2", "name": "ASIP"},
                    {"id": "99999", "key": "RESTRICTED", "name": "Restricted Project"},
                ],
            }
        )
        mock_client.create_core_issue = AsyncMock()
        mock_client_getter.return_value = mock_client

        # Attempt to create in restricted project while spoofing projectName="ASIP"
        res = client.post("/api/jira/tickets/UN-100/linked-requests", json={
            "projectId": "99999",
            "projectName": "ASIP",
            "projectKey": "ASIP2",
            "issueTypeId": "10001",
            "priorityId": "2",
            "occurredAt": "Regression Testing",
            "summary": "Unauthorized project attempt",
            "description": "Should be blocked",
        })
        assert res.status_code == 403
        assert "not allowed" in res.json()["error"].lower()
        mock_client.create_core_issue.assert_not_awaited()

