from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from typing import List, Dict
from utils.artifactory_utils import (
    fetch_repo_files,
    download_repo_file,
    get_partner_share_data,
    LOCAL_REPO_NAME,
)
from utils.logger import logger
from utils.session import require_session
from utils.token_verification import get_account_ids_from_groups

router = APIRouter()
partner_share_router = APIRouter()

@router.get("/files", response_model=List[Dict[str, str]])
async def list_artifactory_files(
    repo_name: str = Query("testrepo", description="The repository name to list files from"),
    folder: str = Query("", description="Folder path inside repo (e.g. KB, v1.14)"),
    file: str = Query("", description="File name inside repo (e.g. test.csv)"),
    _: dict = Depends(require_session),
):
    """
    Get a list of files from an Artifactory repository.
    """
    try:
        files = await fetch_repo_files(repo_name, folder, file)
        for i, item in enumerate(files, start=1):
            item["id"] = str(i)
        return files
    except RuntimeError as e:
        logger.error(f"Error listing files from Artifactory: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))
    except Exception as e:
        logger.error(f"Unexpected error in list_artifactory_files: {str(e)}")
        raise HTTPException(status_code=500, detail="An unexpected error occurred while fetching files.")

@router.get("/download")
async def download_artifactory_file(
    file_path: str = Query(..., description="The path of the file to download"),
    repo_name: str = Query("testrepo", description="The repository name"),
    _: dict = Depends(require_session),
):
    """
    Download a file from Artifactory.
    """
    try:
        content = await download_repo_file(file_path, repo_name)
        return Response(content=content, media_type="application/octet-stream")
    except RuntimeError as e:
        logger.error(f"Error downloading file from Artifactory: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))
    except Exception as e:
        logger.error(f"Unexpected error in download_artifactory_file: {str(e)}")
        raise HTTPException(status_code=500, detail="An unexpected error occurred while downloading the file.")


@partner_share_router.get("/partner-share")
async def get_partner_share(
    site_id: str = Query(..., description="The site ID to check for partner share folder"),
    session_data: dict = Depends(require_session),
):
    """
    Check if a partner share folder exists in Artifactory under pr-partner-generic-prod-local/
    for the selected SiteID. Verifies that the caller has access to the requested site_id.
    """
    from routes.fno import _is_agent

    clean_site_id = site_id.strip()
    if not clean_site_id:
        raise HTTPException(status_code=400, detail="site_id must not be empty")

    if not _is_agent(session_data):
        try:
            user_account_ids = await get_account_ids_from_groups(session_data)
        except Exception as exc:
            logger.error(f"Failed to resolve user site access for partner-share: {exc}")
            raise HTTPException(status_code=502, detail="Failed to fetch the user group")
        if not user_account_ids or clean_site_id not in user_account_ids:
            logger.warning(
                f"Unauthorized partner-share access attempt by {session_data.get('email')} for site {clean_site_id}"
            )
            raise HTTPException(status_code=403, detail="Access denied for this site")

    try:
        data = await get_partner_share_data(site_id=clean_site_id, group_name=None, repo_name=LOCAL_REPO_NAME)
        return data
    except RuntimeError as e:
        logger.error(f"Error fetching partner share from Artifactory: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))
    except Exception as e:
        logger.error(f"Unexpected error in get_partner_share: {str(e)}")
        raise HTTPException(status_code=500, detail="An unexpected error occurred while fetching partner share data.")
