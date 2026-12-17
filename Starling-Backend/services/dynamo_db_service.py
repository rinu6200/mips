import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set
import aioboto3
from config.settings import settings
from boto3.dynamodb.conditions import Key, Attr
import asyncio
from typing import Any, Dict, List



class DynamoDbService:
    def __init__(self):
        self.session = aioboto3.Session()
        
        
    async def get_component_files(self, product_id: str) -> List[Dict[str, Any]]:
        
        async with self.session.resource(
            "dynamodb",
            region_name=settings.AWS_REGION,
        ) as dynamodb:

            table = await dynamodb.Table(settings.DYNAMODB_PRODUCT_DOWNLOADS_TABLE)
            table_component_files = await dynamodb.Table(settings.DYNAMODB_COMPONENT_FILES_TABLE)

            # Get product record
            response = await table.get_item(
                Key={"product_id": product_id}
            )

            item = response.get("Item")
            if not item:
                alt_id = None
                if product_id.endswith("-1"):
                    alt_id = product_id[:-2] + "-0"
                elif product_id.endswith("-0"):
                    alt_id = product_id[:-2] + "-1"
                if alt_id:
                    alt_resp = await table.get_item(Key={"product_id": alt_id})
                    item = alt_resp.get("Item")

            if not item:
                return []

            component_ids = item.get("components", [])
            if not component_ids:
                return []

            async def fetch_component(component_id: str):
                response = await table_component_files.query(
                    KeyConditionExpression=Key("componentId").eq(component_id)
                )
                return response.get("Items", [])

            # Run all queries concurrently
            results = await asyncio.gather(
                *(fetch_component(component_id) for component_id in component_ids)
            )

            component_files = []
            for items in results:
                component_files.extend(items)

            return component_files

    async def get_group_by_id_async(self, group_id: str):
        
        try:
            async with self.session.resource("dynamodb", region_name=settings.AWS_REGION) as dynamodb:
                table = await dynamodb.Table(settings.DYNAMODB_STARLING_PARTNER_GROUPS)

                response = await table.get_item(
                    Key={
                        "groupId": group_id
                    }
                )

                return response.get("Item")
        except Exception as e:
            print(f"Error fetching group '{group_id}': {str(e)}")
            return None
        
    async def get_all_agents(self) -> List[Dict[str, Any]]:
        """
        Fetch all agents from the DynamoDB table.

        Returns:
            List[Dict[str, Any]]: List of agent records.
        """
        try:
            async with self.session.resource(
                "dynamodb",
                region_name=settings.AWS_REGION,
            ) as dynamodb:

                table = await dynamodb.Table(settings.DYNAMODB_STARLING_JSM_AGENTS_TABLE)

                response = await table.scan()
                items = response.get("Items", [])

                # Handle pagination
                while "LastEvaluatedKey" in response:
                    response = await table.scan(
                        ExclusiveStartKey=response["LastEvaluatedKey"]
                    )
                    items.extend(response.get("Items", []))

                return items

        except Exception as e:
            print(f"Error fetching agents: {e}")
            return []

    async def log_permission_history_async(self, item: Dict[str, Any]) -> Dict[str, Any]:
        """
        Insert a permission history record into DynamoDB.

        Required:
            - permission_name (Partition Key)

        Optional:
            - id
            - createdAt
            - action
            - createdBy
            - previous_permission_data
            - includesPattern
            - excludesPattern
            - repositories
            - principals
            - ...
        """

        if "permission_name" not in item:
            raise ValueError("permission_name is required.")

        item.setdefault("id", str(uuid.uuid4()))
        item.setdefault(
            "createdAt",
            datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        )

        async with self.session.resource("dynamodb", region_name=settings.AWS_REGION) as dynamodb:
            table = await dynamodb.Table(settings.DYNAMODB_STARLING_ARTIFACTORY_PERMISSION_HISTORY)
            await table.put_item(Item=item)
            return item
    
    async def get_agent_by_account_id(
        self, account_id: str
    ) -> Optional[Dict[str, Any]]:
        """
        Fetch a single agent by accountId.

        Args:
            account_id (str): The account ID of the agent.

        Returns:
            Optional[Dict[str, Any]]: Agent record if found, otherwise None.
        """
        try:
            async with self.session.resource(
                "dynamodb",
                region_name=settings.AWS_REGION,
            ) as dynamodb:
                table = await dynamodb.Table(settings.DYNAMODB_STARLING_JSM_AGENTS_TABLE)

                response = await table.get_item(
                    Key={"accountId": account_id}
                )

                return response.get("Item")

        except Exception as e:
            print(f"Error fetching agent with accountId '{account_id}': {e}")
            return None

    async def log_permission_history_admin_activity_async(
        self,
        log_item: Dict[str, Any],
        group_id: Optional[str] = None,
        group_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Insert a permission history event into the ADMIN_ACTIVITY DynamoDB table.

        The provided log_item is the permission history record and is transformed
        into the standard admin activity audit-log structure.
        """

        if not log_item:
            raise ValueError("log_item is required.")

        permission_id = log_item.get("id") or str(uuid.uuid4())

        principals = log_item.get("principals") or {}

        
        admin_activity_log = {
            "pk": "ADMIN_ACTIVITY",

            "sk": str(uuid.uuid4()),

            "action": "create_permission",

            "actorEmail": log_item.get("createdBy", ""),

            "actorName": log_item.get("actorName", ""),

            "entityType": "permission",

            "groupId": group_id or "",

            "groupName": group_name or "",

            "ipAddress": log_item.get("ipAddress", ""),

            "logId": str(uuid.uuid4()),

            "metadata": {
                "permissionId": permission_id,

                "permissionName": log_item.get("permission_name"),

                "includesPattern": log_item.get("includesPattern"),

                "excludesPattern": log_item.get("excludesPattern"),

                "repositories": log_item.get("repositories") or [],

                "principals": principals,

                "previousPermissionData": log_item.get(
                    "previous_permission_data"
                ),

                "source": "permission_action",
            },

            "outcome": "success",

            "targetEmail": log_item.get("targetEmail", ""),

            "targetName": log_item.get("targetName", ""),

            "timestamp": log_item.get(
                "createdAt",
                datetime.now(timezone.utc)
                .isoformat()
                .replace("+00:00", "Z"),
            ),
        }

        if "error_details" in log_item:
            admin_activity_log["metadata"]["error_details"] =  log_item.get("error_details")
            admin_activity_log["outcome"] = "failure"

        
        async with self.session.resource(
            "dynamodb",
            region_name=settings.AWS_REGION,
        ) as dynamodb:

            table = await dynamodb.Table(
                settings.DYNAMODB_ADMIN_ACTIVITY_LOGS_TABLE
            )

            response = await table.put_item(Item=admin_activity_log)
            
            return admin_activity_log

    
    async def store_artifactory_token_async(
    self,
    token_response: Dict[str, Any],
    ) -> Dict[str, Any]:

        if not token_response:
            raise ValueError("token_response is required.")

        item = {
            **token_response,
            "id": token_response.get("token_id", str(uuid.uuid4())),
            "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        }

        async with self.session.resource(
            "dynamodb",
            region_name=settings.AWS_REGION,
        ) as dynamodb:

            table = await dynamodb.Table(
                settings.STARLING_ARTIFACTORY_TOKENS_TABLE
            )

            await table.put_item(Item=item)

        return item


    async def get_artifactory_tokens(
        self,
        created_by: str,
    ) -> Dict[str, Any]:

        async with self.session.resource(
            "dynamodb",
            region_name=settings.AWS_REGION,
        ) as dynamodb:

            table = await dynamodb.Table(
                settings.STARLING_ARTIFACTORY_TOKENS_TABLE
            )

            items: List[Dict[str, Any]] = []

            scan_kwargs = {
                "FilterExpression": Attr("created_by").eq(created_by)
            }

            while True:
                response = await table.scan(**scan_kwargs)

                items.extend(response.get("Items", []))

                last_evaluated_key = response.get("LastEvaluatedKey")
                if not last_evaluated_key:
                    break

                scan_kwargs["ExclusiveStartKey"] = last_evaluated_key

            return {
                "tokens": items,
                "total": len(items),
            }
        

    
    async def get_artifactory_token_by_token_id(
        self,
        token_id: str,
        created_by: str,
    ) -> Dict[str, Any]:

        try:
            async with self.session.resource(
                "dynamodb",
                region_name=settings.AWS_REGION,
            ) as dynamodb:

                table = await dynamodb.Table(
                    settings.STARLING_ARTIFACTORY_TOKENS_TABLE
                )

                response = await table.query(
                    IndexName="created_by-token_id-index",
                    KeyConditionExpression=(
                        Key("created_by").eq(created_by)
                        & Key("token_id").eq(token_id)
                    ),
                    Limit=1,
                )

                items = response.get("Items", [])

                if not items:
                    return {
                        "token": None,
                        "message": "Token not found",
                    }

                return {
                    "token": items[0],
                }

        except Exception as exc:
           raise RuntimeError(f"Error fetching token by token_id: {exc}") from exc

    async def get_linked_product_hierarchy_project_keys(self) -> Set[str]:
        """
        Scan DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE and return all distinct
        non-empty projectKey values configured in the table.
        """
        table_name = getattr(settings, "DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE", None)
        if not table_name:
            from utils.logger import logger
            logger.warning("DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE is not configured")
            raise RuntimeError("DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE is not configured")
        try:
            project_keys: Set[str] = set()
            async with self.session.resource("dynamodb", region_name=settings.AWS_REGION) as dynamodb:
                table = await dynamodb.Table(table_name)
                response = await table.scan(ProjectionExpression="projectKey")
                for item in response.get("Items", []):
                    pk = item.get("projectKey")
                    if isinstance(pk, str) and pk.strip():
                        project_keys.add(pk.strip())
                while "LastEvaluatedKey" in response:
                    response = await table.scan(
                        ProjectionExpression="projectKey",
                        ExclusiveStartKey=response["LastEvaluatedKey"],
                    )
                    for item in response.get("Items", []):
                        pk = item.get("projectKey")
                        if isinstance(pk, str) and pk.strip():
                            project_keys.add(pk.strip())
                return project_keys
        except Exception as e:
            from utils.logger import logger
            logger.error(f"Error scanning linked product hierarchy project keys: {e}")
            raise RuntimeError(f"Error scanning linked product hierarchy project keys: {e}") from e

    async def get_product_hierarchy_for_project(self, project_key: str) -> List[Dict[str, Any]]:
        """
        Query all Product Hierarchy items for a given Jira project key from DynamoDB.
        Partition key is 'projectKey'.
        """
        table_name = getattr(settings, "DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE", None)
        if not table_name:
            from utils.logger import logger
            logger.warning("DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE is not configured")
            return []
        try:
            async with self.session.resource("dynamodb", region_name=settings.AWS_REGION) as dynamodb:
                table = await dynamodb.Table(table_name)
                response = await table.query(
                    KeyConditionExpression=Key("projectKey").eq(project_key)
                )
                items = response.get("Items", [])
                while "LastEvaluatedKey" in response:
                    response = await table.query(
                        KeyConditionExpression=Key("projectKey").eq(project_key),
                        ExclusiveStartKey=response["LastEvaluatedKey"]
                    )
                    items.extend(response.get("Items", []))
                return items
        except Exception as e:
            from utils.logger import logger
            logger.error(f"Error querying product hierarchy for project {project_key}: {e}")
            return []

    async def get_product_id_for_l2(self, project_key: str, l1: str, l2: str) -> Optional[str]:
        """
        Get the productId for a given projectKey, L1, and L2.
        Partition Key: projectKey
        Sort Key: hierarchyKey = f"{l1}#{l2}"
        """
        table_name = getattr(settings, "DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE", None)
        if not table_name:
            from utils.logger import logger
            logger.warning("DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE is not configured")
            return None
        hierarchy_key = f"{l1}#{l2}"
        try:
            async with self.session.resource("dynamodb", region_name=settings.AWS_REGION) as dynamodb:
                table = await dynamodb.Table(table_name)
                response = await table.get_item(
                    Key={
                        "projectKey": project_key,
                        "hierarchyKey": hierarchy_key
                    }
                )
                item = response.get("Item")
                if item and item.get("productId"):
                    return str(item["productId"])

                # Fallback: query by projectKey and search if casing or whitespace differs
                items = await self.get_product_hierarchy_for_project(project_key)
                for it in items:
                    if it.get("l2", "").strip().lower() == l2.strip().lower():
                        return str(it.get("productId"))
                return None
        except Exception as e:
            from utils.logger import logger
            logger.error(f"Error getting productId for {project_key} / {hierarchy_key}: {e}")
            return None