from asyncio import log
import traceback
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from fastapi.responses import JSONResponse
import json
from config.settings import settings
from routes.admin import (
    can_manage_group,
    can_view_group,
    get_admin_context,
    _scoped_rate_limit_identifier,
)
from services.dynamo_db_service import DynamoDbService
from services.http_client import HttpClient
from utils.fno_client import FNOError, get_fno_client
from utils.security import get_client_ip, rate_limit
from utils.token_verification import get_account_ids_from_groups
from utils.logger import logger
from utils.session import require_session

router = APIRouter()


class AssignArtifactoryPermissionToGroup(BaseModel):
    idToken: Optional[str] = None
    groupId: str


def _get_group_permission_name(group_name: str) -> str:
    return f"{group_name}-Access"


async def _get_product_table(account_id:str) -> List[Dict[str, Any]]:
    fno_client = get_fno_client()
    if not fno_client:
        raise HTTPException(status_code=500, detail="FNO client not configured")

    entitlement_order_data = await fno_client.fetch_entitlement_orders(account_id)
    activatable_item = entitlement_order_data.get("activatableItem") or []
    product_table: List[Dict[str, Any]] = []

    for item in activatable_item:
        part_id = (
            item.get("activatableItemData", {})
            .get("partNumber", {})
            .get("primaryKeys", {})
            .get("partId")
        )
        name = (
            item.get("activatableItemData", {})
            .get("product", {})
            .get("primaryKeys", {})
            .get("name")
        )
        product_table.append({"partId": part_id, "name": name})


    unique_data = list({item["partId"]: item for item in product_table}.values())

    return unique_data

async def _assign_artifactory_permission_to_part_id(part_ids:list, group_id:str, group_name:str, user_email:str, error_message:str = None) -> Dict[str, Any] :
    permission_name = _get_group_permission_name(group_name)
    permission_payload = None
    prev_includes_pattern = None
    dynamo_db_service = DynamoDbService()
    try:
        if not settings.JFROG_BASE_URL:
            error_message = "Artifactory base URL is not configured"
            raise HTTPException(status_code=400, detail="Artifactory base URL is not configured")

        if not settings.JFROG_TOKEN:
            error_message = "Artifactory token is not configured"
            raise HTTPException(status_code=400, detail="Artifactory token is not configured")
    
    
        prev_includes_pattern = None
        client = HttpClient(
            base_url=settings.JFROG_BASE_URL,
            token=settings.JFROG_TOKEN,
        )

        try:
            existing_permission = await client.get(f"/api/security/permissions/{permission_name}")
            existing_permission_data = (
                existing_permission.get("data") if isinstance(existing_permission, dict) else None
            )
            if existing_permission_data:
                    prev_includes_pattern = existing_permission_data.get("includesPattern")
        except Exception:
            logger.info(f"Failed to fetch existing permission data from Artifactory")

       
        permission_name = _get_group_permission_name(group_name)
        artifactory_static_include_path_name = f"{group_name}/**"
        unique_paths: set[str] = set()
        static_unique_paths: set[str] = set()
        artifactory_static_include_path_name = f"{group_name}/**"

        for part_id in part_ids:
            component_response = await dynamo_db_service.get_component_files(part_id) or []
            for component in component_response:
                folders = component.get("file_metadata", {}).get("folders", {}) or {}
                for files in folders.values():
                    for file in files:
                        path = file.get("path")

                        if not path:
                            continue

                        parts = path.strip("/").split("/")

                        if len(parts) < 3:
                            logger.warning("Unexpected file path format: %s", path)
                            continue

                        if parts[0] == "ARC":
                            folder_path = "/".join(parts[:-1])
                        else:
                            folder_path = "/".join(parts[:-2])
                        
                        if folder_path:
                            unique_paths.add(f"{folder_path}/**")

        static_unique_paths.add(settings.ARTIFACTORY_STATIC_INCLUDE_PATH)
        static_unique_paths.add(artifactory_static_include_path_name)

        unique_set = set(unique_paths)
        includes_pattern = ",".join(
            sorted(unique_set)
            + [path for path in static_unique_paths if path and path not in unique_set]
        )

        artifactory_repo_name = settings.ARTIFACTORY_PERMISSION_REPO_NAME
        artifactory_repo_name_list = (
            artifactory_repo_name.split(",") if artifactory_repo_name else []
        )

        permission_payload = {
            "name": permission_name,
            "includesPattern": includes_pattern,
            "excludesPattern": None,
            "repositories": artifactory_repo_name_list,
            "principals": {
                "groups": {
                    group_name: ["r", "w", "n"]
                }
            },
        }

        apply_permission_response = await client.put(
            f"/api/security/permissions/{permission_name}",
            json=permission_payload,
        )

        # Check if the permission application was successful
        # If the response is not a dict or the status code is not 200 or 201, log an error and return a failure response
        # 
        error_detail = apply_permission_response
        status_code = None
        error_detail = None
        if (
            not isinstance(apply_permission_response, dict)
            or apply_permission_response.get("status_code") not in (200, 201, 204)
        ):
            logger.error(f"Failed to apply permission: {apply_permission_response}")
            error_message = "Failed to apply permission"
            error_detail = apply_permission_response
            status_code = None

            if isinstance(apply_permission_response, dict):
                status_code = apply_permission_response.get("status_code")
                data = apply_permission_response.get("data")

                if isinstance(data, dict):
                    errors = data.get("errors")
                    if isinstance(errors, list) and errors and isinstance(errors[0], dict):
                        message = errors[0].get("message")
                        if isinstance(message, str) and message:
                            error_detail = message

            detail_text = (
                json.dumps(error_detail)
                if isinstance(error_detail, dict)
                else str(error_detail)
            )

            log_item = {
                "permission_name": permission_name,
                "includesPattern": permission_payload.get("includesPattern") if permission_payload else None,
                "excludesPattern": permission_payload.get("excludesPattern") if permission_payload else None,
                "repositories": permission_payload.get("repositories") if permission_payload else None,
                "principals": permission_payload.get("principals") if permission_payload else None,
                "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                "id": str(uuid.uuid4()),
                "action": "CREATED",
                "createdBy": user_email,
                "previous_permission_data": prev_includes_pattern,
                "success": False,
                "error_details": {f"{error_message}: {detail_text} Status code: {status_code}"}
            }

            await dynamo_db_service.log_permission_history_admin_activity_async(log_item, group_id=group_id, group_name=group_name)

            return {
                "payload": None,
                "response": apply_permission_response,
                 "message": error_detail if isinstance(error_detail, str) and error_detail else "Failed to apply permission",
            }
        
        gettting_existing_permission = await client.get(f"/api/security/permissions/{permission_name}")
        gettting_existing_permission = (
            gettting_existing_permission.get("data") if isinstance(gettting_existing_permission, dict) else None
        )

        logger.info(f"artifactory get existing permission response gettting_existing_permission: {gettting_existing_permission}")

        if (isinstance(gettting_existing_permission, dict) and gettting_existing_permission.get("name")):
            log_item = {
                "permission_name": permission_name,
                "includesPattern": permission_payload.get("includesPattern"),
                "excludesPattern": permission_payload.get("excludesPattern"),
                "repositories": permission_payload.get("repositories"),
                "principals": permission_payload.get("principals"),
                "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                "id": str(uuid.uuid4()),
                "action": "CREATED",
                "createdBy": user_email,
                "previous_permission_data": prev_includes_pattern,
                "success": True
            }

            await dynamo_db_service.log_permission_history_async(log_item)

            await dynamo_db_service.log_permission_history_admin_activity_async(log_item, group_id=group_id, group_name=group_name)

            logger.info(f"artifactory permission log item: {log_item}")
            
        return {
            "payload": permission_payload,
            "response": apply_permission_response,
            "message": "Assignment completed",
        }
    except Exception as e:
        #logs error when assigning artifactory permission fails and logs the permission history with error details

        log_item = {
                    "permission_name": permission_name,
                    "includesPattern": permission_payload.get("includesPattern") if permission_payload else None,
                    "excludesPattern": permission_payload.get("excludesPattern") if permission_payload else None,
                    "repositories": permission_payload.get("repositories") if permission_payload else None,
                    "principals": permission_payload.get("principals") if permission_payload else None,
                    "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                    "id": str(uuid.uuid4()),
                    "action": "CREATED",
                    "createdBy": user_email,
                    "previous_permission_data": prev_includes_pattern,
                    "success": False,
                    "error_details": {f"{error_message}"},
                }
        await dynamo_db_service.log_permission_history_admin_activity_async(log_item, group_id=group_id, group_name=group_name)
        logger.info(f"artifactory permission log item: {log_item} when error occurs")
        logger.error(f"Error assigning artifactory permission: {str(e)}")

        return {
            "payload": None,
            "response": None,
            "message": f"Assignment Failed: {str(e)}",
            "error_details": traceback.format_exc(),
        }
    


def extract_account_id_from_group_name(group_name: str) -> str:
    parts = (group_name or "").strip().split("-", 3)

    if (
        len(parts) != 4
        or not parts[1]
        or not parts[2]
        or not parts[3].strip()
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid group name format"
        )

    return parts[3].strip()


@router.post("/assign-artifactory-permission-to-group")
async def assign_artifactory_permission_to_group(
    request: Request,
    body: AssignArtifactoryPermissionToGroup,
    session_data: dict = Depends(require_session),
):
    """
    Assign an Artifactory permission to a group based on its entitlement items.
    """
    error_message = None
    permission_name = None

    try:
        client_ip = get_client_ip(request)
        

        if body is None:
            raise HTTPException(status_code=400, detail="Request body is required")

        if not rate_limit(_scoped_rate_limit_identifier(client_ip, "admin:assign-artifactory-permission")):
            error_message = "Too many requests"
            raise HTTPException(status_code=429, detail="Too many requests")

        admin_ctx = await get_admin_context(request, body.idToken)
        role = admin_ctx.get("role")

        if admin_ctx.get("role") not in  ("super_admin", "read_only_admin"):
            error_message = "Only super admins and read-only admins can assign artifactory permissions"
            raise HTTPException(
                status_code=403,
                detail="Only super admins and read-only admins can assign artifactory permissions",
            )

        group_id = (body.groupId or "").strip()
        if not group_id:
            error_message = "groupId is required"
            raise HTTPException(status_code=400, detail="groupId is required")

        if not can_view_group(admin_ctx, group_id):
            error_message = "Access denied for this group"
            raise HTTPException(status_code=403, detail="Access denied for this group")

        user_email = session_data.get("email","")
        if not user_email:
            error_message = "User session is missing email"
            raise HTTPException(status_code=401, detail="User session is missing email")
            
        dynamo_db_service = DynamoDbService()
        group_detail = await dynamo_db_service.get_group_by_id_async(group_id)
        if not group_detail:
            error_message = "Group not found"
            raise HTTPException(status_code=404, detail="Group not found")

        group_name = (group_detail.get("groupName") or "").strip()
        account_id = extract_account_id_from_group_name(group_name)

        account_id = group_name.split("pyrenees-", 1)[1]
        permission_name = _get_group_permission_name(group_name)

        if role == "read_only_admin":
            if not settings.JFROG_BASE_URL or not settings.JFROG_TOKEN:
                error_message = "Artifactory configuration is missing"
                raise HTTPException(status_code=400, detail="Artifactory configuration is missing")

            client = HttpClient(
                base_url=settings.JFROG_BASE_URL,
                token=settings.JFROG_TOKEN,
            )
            existing_permission = await client.get(f"/api/security/permissions/{permission_name}")

            if not isinstance(existing_permission, dict):
                error_message = "Unable to verify existing Artifactory permission"
                raise HTTPException(status_code=500, detail="unable to verify existing Artifactory permission")

            status_code = existing_permission.get("status_code")
            existing_permission_data = existing_permission.get("data")

            if status_code == 404:
                error_message = "Read-only admins can only update existing permissions."
                raise HTTPException(
                    status_code=403,
                    detail="Read-only admins can only update existing permissions.",
                )

            if not existing_permission.get("success"):
                error_message = "Unable to verify existing Artifactory permission"
                raise HTTPException(
                    status_code=502,
                    detail="Unable to vefify existing Artifactory permission",
                )

            if not existing_permission_data:
                error_message = "Read-only admins can only update existing permissions."
                raise HTTPException(
                    status_code=403,
                    detail="Read-only admins can only update existing permissions.",
                )
        
        fno_client = get_fno_client()
        if not fno_client:
            error_message = "FNO client not configured"
            raise HTTPException(status_code=500, detail="FNO client not configured")

        entitlement_order_data = await fno_client.fetch_entitlement_orders(account_id)

        status = entitlement_order_data.get("statusInfo", {}).get("status")

        if status != "SUCCESS":
            error_message = f"Entitlement order status is not SUCCESS: {status}"
            raise HTTPException(
                status_code=400,
                detail=f"Entitlement order status is not SUCCESS: {status}",
            )

        part_ids = set()
        activatable_item = entitlement_order_data.get("activatableItem") or []
        for item in activatable_item:
            part_id = (
                item.get("activatableItemData", {})
                .get("partNumber", {})
                .get("primaryKeys", {})
                .get("partId")
            )
            
            version = (
                item.get("activatableItemData", {})
                .get("product", {})
                .get("primaryKeys", {})
                .get("version", {})
            )

            if not part_id:
                continue

            
            if version == "Standard" and part_id.endswith("-0"):
                new_part_id = part_id[:-2] + "-1"
                part_ids.add(new_part_id)
            else:
                part_ids.add(part_id)



        part_ids_list = list(part_ids)

        
        #Assigning Artifactory permission for group 'partner-logoA-pyrenees-T-JKL' with part IDs: ['A434-0', 'Test-J193-1', '8110-1', 'Test-A434-1', 'Test-H274-1', 'Test-B754-1']

        response = await _assign_artifactory_permission_to_part_id(part_ids_list, group_id, group_name, user_email, error_message=error_message)
        logger.info(f"Artifactory permission assignment response: {response}")

        if response['payload'] == None:
            raise HTTPException(status_code=500, detail="Failed to assign artifactory permission")
        else:
            product_table = await _get_product_table(account_id)
            response = {
                "groupId": group_id,
                "product_table": product_table,
                "existingPermission": response['payload'],
                "message": "Permission assigned successfully",
            } 
            return response
    except FNOError  as e:
        log_item = {
            "permission_name": permission_name,
            "includesPattern": None,
            "excludesPattern":  None,
            "repositories":  None,
            "principals":  None,
            "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "id": str(uuid.uuid4()),
            "action": "CREATED",
            "createdBy": user_email,
            "previous_permission_data": None,
            "success": False,
            "error_details": {f"{error_message}: {str(e)}"},
        }
        await dynamo_db_service.log_permission_history_admin_activity_async(log_item, group_id=group_id, group_name=group_name)
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Error assigining artifactory permission: {str(exc)}")
        raise HTTPException(status_code=500, detail="Failed to check artifactory permission")
    

@router.post("/get-artifactory-permission-of-group")
async def get_artifactory_permission_of_group(
    request: Request,
    body: AssignArtifactoryPermissionToGroup
):
    """
    Fetch an Artifactory permission for the given group.
    """
    client_ip = get_client_ip(request)

    if not rate_limit(_scoped_rate_limit_identifier(client_ip, "admin:get-artifactory-permission")):
        raise HTTPException(status_code=429, detail="Too many requests")
    
    try:
        if body is None:
            raise HTTPException(status_code=400, detail="Request body is required")

        if not settings.JFROG_BASE_URL:
            raise HTTPException(status_code=400, detail="Artifactory base URL is not configured")

        if not settings.JFROG_TOKEN:
            raise HTTPException(status_code=400, detail="Artifactory token is not configured")
        
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") != "super_admin" and admin_ctx.get("role") != "read_only_admin":
            raise HTTPException(status_code=403, detail="Only super admins can view artifactory permissions")

        group_id = (body.groupId or "").strip()
        if not group_id:
            raise HTTPException(status_code=400, detail="groupId is required")

        if not can_view_group(admin_ctx, group_id):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        dynamo_db_service = DynamoDbService()
        group_detail = await dynamo_db_service.get_group_by_id_async(group_id)
        if not group_detail:
            raise HTTPException(status_code=404, detail="Group not found")

        group_name = (group_detail.get("groupName") or "").strip()
        account_id = extract_account_id_from_group_name(group_name)
        permission_name = _get_group_permission_name(group_name)

        fno_client = get_fno_client()
        if not fno_client:
            raise HTTPException(status_code=500, detail="FNO client not configured")

        product_table: List[Dict[str, Any]] = []
        product_table = await _get_product_table(account_id)

        client = HttpClient(
            base_url=settings.JFROG_BASE_URL,
            token=settings.JFROG_TOKEN,
        )

        existing_permission = await client.get(f"/api/security/permissions/{permission_name}")
        existing_permission_data = (
            existing_permission.get("data") if isinstance(existing_permission, dict) else None
        )

        return {
            "groupId": group_id,
            "product_table": product_table,
            "existingPermission": existing_permission_data,
            "message": "Existing permission" if existing_permission_data else "No permission granted for this group",
        }

    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Error fetching artifactory permission: {str(exc)}")
        raise HTTPException(status_code=500, detail="Failed to check artifactory permission")


@router.post("/remove-artifactory-permission-to-group")
async def remove_artifactory_permission_of_group(
    request: Request,
    body: AssignArtifactoryPermissionToGroup,
    session_data: dict = Depends(require_session),
):
    """
    Remove an Artifactory permission for the given group.
    """
    client_ip = get_client_ip(request)

    if not rate_limit(_scoped_rate_limit_identifier(client_ip, "admin:remove-artifactory-permission")):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        if body is None:
            raise HTTPException(status_code=400, detail="Request body is required")

        if not settings.JFROG_BASE_URL:
            raise HTTPException(status_code=400, detail="Artifactory base URL is not configured")
        
        if not settings.JFROG_TOKEN:
            raise HTTPException(status_code=400, detail="Artifactory token is not configured")

        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") != "super_admin":
            raise HTTPException(
                status_code=403,
                detail="Only super admins can remove artifactory permissions",
            )

        group_id = (body.groupId or "").strip()
        if not group_id:
            raise HTTPException(status_code=400, detail="groupId is required")

        if not can_manage_group(admin_ctx, group_id):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        dynamo_db_service = DynamoDbService()
        group_detail = await dynamo_db_service.get_group_by_id_async(group_id)
        if not group_detail:
            raise HTTPException(status_code=404, detail="Group not found")

        group_name = (group_detail.get("groupName") or "").strip()
        extract_account_id_from_group_name(group_name)

        permission_name = _get_group_permission_name(group_name)

        client = HttpClient(
            base_url=settings.JFROG_BASE_URL,
            token=settings.JFROG_TOKEN,
        )

        existing_permission = await client.get(f"/api/security/permissions/{permission_name}")
        existing_permission_data = (
            existing_permission.get("data") if isinstance(existing_permission, dict) else None
        )

        if not existing_permission_data:
            return {
                "success": False,
                "groupId": group_id,
                "message": "No permission granted for this group",
            }

        prev_permission_name = existing_permission_data.get("name")
        prev_includes_pattern = existing_permission_data.get("includesPattern")
        excludes_pattern = existing_permission_data.get("excludesPattern")
        repositories = existing_permission_data.get("repositories")
        principals = existing_permission_data.get("principals")

        user_email = session_data.get("email","")

        remove_permission = await client.delete(f"/api/security/permissions/{permission_name}")
        status_code = remove_permission.get("status_code")

        if status_code not in (200, 202, 204):
            logger.info(f"Permission remove failed {remove_permission}")
            return {
                "success": False,
                "groupId": group_id,
                "message": "Can't remove permission, no permission granted for this group",
            }

        log_item = {
            "permission_name": prev_permission_name or permission_name,
            "includesPattern": None,
            "excludesPattern": excludes_pattern,
            "repositories": repositories,
            "principals": principals,
            "createdAt": datetime.now(timezone.utc).isoformat(),
            "id": str(uuid.uuid4()),
            "action": "DELETE",
            "createdBy": user_email,
            "previous_permission_data": prev_includes_pattern,
        }

        await dynamo_db_service.log_permission_history_async(log_item)

        return {
            "success": True,
            "groupId": group_id,
            "message": "Permission deleted",
        }

    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Error removing artifactory permission: {str(exc)}")
        raise HTTPException(
            status_code=500,
            detail="Failed to remove group artifactory permissions",
        )
