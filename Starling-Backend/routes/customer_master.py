from fastapi import APIRouter, HTTPException, Request
from routes.admin import get_admin_context
from services.customer_master_service import CustomerMasterService
from utils.logger import logger

router = APIRouter()
service = CustomerMasterService()


@router.get('/admin/customer-master')
async def get_customer_master(request: Request):
    """
    Return all records from the Customer Master DynamoDB table.
    Requires a valid admin session (same guard as all other /api/admin/* routes).
    """
    await get_admin_context(request)

    try:
        return service.get_all_records()
    except Exception as e:
        logger.error(f'[customer-master] Error fetching records: {e}')
        raise HTTPException(
            status_code=500,
            detail=f'Failed to scan DynamoDB table: {str(e)}'
        )