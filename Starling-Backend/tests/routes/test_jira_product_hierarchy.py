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
    with patch("routes.jira.is_jira_enabled", return_value=True), \
         patch("routes.jira.LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD", "customfield_10763"), \
         patch("routes.jira.get_jira_client") as mock_client_getter, \
         patch("routes.jira._resolve_account_info", new_callable=AsyncMock) as mock_res_acc, \
         patch("routes.jira.DynamoDbService.get_product_hierarchy_for_project", new_callable=AsyncMock) as mock_get_hier:
        mock_client = MagicMock()
        mock_client_getter.return_value = mock_client
        mock_res_acc.return_value = ("atlassian", None)
        mock_get_hier.return_value = mock_items

        # 1. Incorrect L1
        res = client.post("/api/jira/tickets/UN-100/linked-requests", json={
            "projectId": "10400",
            "projectName": "ASIP",
            "issueTypeId": "10001",
            "priorityId": "2",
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
            "summary": "Test Summary",
            "description": "Test Desc",
            "productL1": "ASIP DESIGNER - ASIP PROGRAMMER",
            "productL2": ""
        })
        assert res2.status_code == 400
        assert "Product L2 is required" in res2.json()["error"]

        # 3. Invalid L2 (not found in DynamoDB)
        with patch("routes.jira.DynamoDbService.get_product_id_for_l2", new_callable=AsyncMock) as mock_pid:
            mock_pid.return_value = None
            res3 = client.post("/api/jira/tickets/UN-100/linked-requests", json={
                "projectId": "10400",
                "projectName": "ASIP",
                "issueTypeId": "10001",
                "priorityId": "2",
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
    with patch("routes.jira.is_jira_enabled", return_value=True), \
         patch("routes.jira.LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD", "customfield_10763"), \
         patch("routes.jira.get_jira_client") as mock_client_getter, \
         patch("routes.jira._resolve_account_info", new_callable=AsyncMock) as mock_res_acc, \
         patch("routes.jira.DynamoDbService.get_product_hierarchy_for_project", new_callable=AsyncMock) as mock_get_hier, \
         patch("routes.jira.DynamoDbService.get_product_id_for_l2", new_callable=AsyncMock) as mock_pid:
        
        mock_client = MagicMock()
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
