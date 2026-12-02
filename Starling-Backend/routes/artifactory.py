from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from typing import List, Dict
from utils.artifactory_utils import fetch_repo_files, download_repo_file
from utils.logger import logger
from utils.session import require_session

router = APIRouter()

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
