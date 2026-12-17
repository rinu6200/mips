import json
import logging
from typing import Optional
from fastapi import APIRouter, Cookie, Query , HTTPException
from routes.feature_flags import validate_session
from services.product_service import ProductSearchService

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(name)s - %(message)s"
)
logger = logging.getLogger(__name__)

router = APIRouter()
service = ProductSearchService()


@router.get("/products/master")
def search_master(
    query: str | None = None,
    limit: int = Query(default=None, ge=1),
    last_key: str | None = None,
    user_session: Optional[str] = Cookie(None)
):

    validate_session(user_session)

    parsed_last_key = json.loads(last_key) if last_key else None

    return service.search_master(
        query=query,
        limit=limit,
        last_evaluated_key=parsed_last_key
    )


@router.get("/products/bom")
def search_bom(
    query: str | None = None,
    limit: int = Query(default=None, ge=1),
    last_key: str | None = None,
    user_session: Optional[str] = Cookie(None)
):

    validate_session(user_session)

    parsed_last_key = json.loads(last_key) if last_key else None

    return service.search_bom(
        query=query,
        limit=limit,
        last_evaluated_key=parsed_last_key
    )


@router.get("/products/bof")
def search_bof(
    query: str | None = None,
    limit: int = Query(default=None, ge=1),
    last_key: str | None = None,
    user_session: Optional[str] = Cookie(None)
):
    validate_session(user_session)
    
    parsed_last_key = json.loads(last_key) if last_key else None

    return service.search_paginated_v1_new(
        query=query,
        limit=limit,
        last_evaluated_key=parsed_last_key
    )
    
    
@router.get("/products/bof_all")
def search_bof_all(
    query: str | None = None,
    limit: int = Query(default=None, ge=1),
    last_key: str | None = None,
    user_session: Optional[str] = Cookie(None)
):
    validate_session(user_session)
    
    parsed_last_key = json.loads(last_key) if last_key else None

    return service.search_bof_all(
        query=query,
        limit=limit,
        last_evaluated_key=parsed_last_key
    )


@router.get("/products/bof/by-material/{material}")
def get_bof_by_material(
    material: str,
    user_session: Optional[str] = Cookie(None),
):
    validate_session(user_session)

    clean_material = material.strip()
    if not clean_material:
        raise HTTPException(status_code=400, detail="Material ID is required")

    try:
        return service.get_bof_features_by_material(clean_material)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to fetch BOF features for material=%s", clean_material)
        raise HTTPException(
            status_code=500,
            detail="Failed to fetch BOF features",
        )

