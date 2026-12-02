import httpx
import os
from dotenv import load_dotenv
from typing import List, Dict, Any
from utils.logger import logger

# Fetch credentials directly from the environment variables
username = os.environ['ARTIFACTORY_USERNAME']
token = os.environ['ARTIFACTORY_PASSWORD']
repo_name = os.environ['ARTIFACTORY_REPO']
base_url = os.environ['ARTIFACTORY_URL']

if not base_url.endswith("artifactory"):
    base_url = f"{base_url.rstrip('/')}/artifactory"


async def get_artifactory_data(repo_name: str, path: str = "") ->  Dict[str, Any]:
    """
    Fetches file/folder metadata from Artifactory for a given repository and path.
    Returns JSON data if found, None if path does not exist.
    """
    api_url = f"{base_url}/api/storage/{repo_name}/{path}".rstrip("/")
    auth = (username, token)

    async with httpx.AsyncClient() as client:
        response = await client.get(api_url, auth=auth)
        if response.status_code == 200:
            return response.json()
        elif response.status_code == 404:
            return None
        else:
            logger.error(f"Error {response.status_code}: {response.text}")
            raise RuntimeError("Artifactory request failed")


async def find_file_in_repo(repo_name: str, file_name: str, path: str = "",  index: int = 0) -> List[Dict[str, str]]:
    """
    Recursively searches for a file in the given Artifactory repository.
    Returns file details (name, slug) and its full path if found, otherwise returns empty result
    """

    target_parts = file_name.strip("/").split("/")
    data = await get_artifactory_data(repo_name, path)

    if not data:
        return []

    children = data.get("children", [])

    for item in children:
        if not item.get("folder"):
            name = item.get("uri", "").lstrip("/")

            if index == len(target_parts) - 1 and name.lower() == target_parts[index].lower():
                file_path = f"{path}/{name}".strip("/")
                full_url = f"{base_url}/{repo_name}/{file_path}"
                _,ext = os.path.splitext(name)

                return [{
                    "name": name,
                    "path": full_url,
                    "type": ext.lstrip("."),
                    "product": "Artifactory"
                    }]

    for item in children:
        if item.get("folder"):
            name = item.get("uri", "").lstrip("/")
            full_path = f"{path}/{name}" if path else name

            if name == target_parts[index]:
                result = await find_file_in_repo(repo_name, file_name, full_path, index + 1)
                if result:
                    return result
            else:
                result = await find_file_in_repo(repo_name, file_name, full_path, index)
                if result:
                    return result

    return []


async def find_folder_path(repo_name: str, target: str, path: str = "", index: int = 0) -> str:
    """
    Recursively searches for a folder using nested path.
    Supports:
    - css
    - ARC_Fixed_Point_User_Guide/css
    """
    target_parts = target.strip("/").split("/")

    data = await get_artifactory_data(repo_name, path)
    if not data:
        return None

    for item in data.get("children", []):
        if item.get("folder"):
            name = item.get("uri", "").lstrip("/")
            full_path = f"{path}/{name}" if path else name

            if name == target_parts[index]:
                
                if index == len(target_parts) - 1:
                    return full_path

                result = await find_folder_path(repo_name, target, full_path, index + 1)
                if result:
                    return result

    if index == 0:
        for item in data.get("children", []):
            if item.get("folder"):
                name = item.get("uri", "").lstrip("/")
                full_path = f"{path}/{name}" if path else name
                result = await find_folder_path(repo_name, target, full_path, index)
                if result:
                    return result

    return None

async def fetch_repo_files(repo_name: str = repo_name, folder_path: str = "", file: str = "") -> List[Dict[str, str]]:
    """
    Fetches files from Artifactory.
    Returns a specific file if 'file' is given, or all files in a folder if 'folder_path' is provided.
    Returns an empty list if nothing is found.
    """
    target_path = ""
    path = folder_path

    if not file and not folder_path:
        return []

    if file:
        data = await find_file_in_repo(repo_name, file)
        return data if data else []

    elif path:
        matched_path = await find_folder_path(repo_name, path)
        if matched_path:
            target_path = matched_path
        else:
            return []
    else:
        target_path = path
        
    data = await get_artifactory_data(repo_name, target_path)

    if not data:
        return []

    files = []

    for item in data.get("children", []):
        if not item.get("folder"):
            file_name = item.get("uri", "").lstrip("/")
            file_path = f"{target_path}/{file_name}".strip("/")
            full_url = f"{base_url}/{repo_name}/{file_path}"
            _,ext = os.path.splitext(file_name)
            files.append({
                "name": file_name,
                "path": full_url,
                "type": ext.lstrip("."),
                "product": "Artifactory"
            })

    return files

async def download_repo_file(
    file_path: str,
    repo_name: str = repo_name 
) -> bytes:

    """
    Downloads a file from Artifactory.
    - Works with file name or full path
    - Returns file content as bytes
    """
   
    auth = (username, token)

    async with httpx.AsyncClient() as client:

        data = await find_file_in_repo(repo_name, file_path)
        resolved_path= data[0]["path"]
        
        if not resolved_path:
            raise RuntimeError(f"File not found in Artifactory: {file_path}")
            
        download_url = resolved_path
        response = await client.get(download_url, auth=auth)

        if response.status_code != 200:
            logger.error(f"Failed to download file {file_path}. Status: {response.status_code}")
            raise RuntimeError(f"Failed to download file from Artifactory")

        logger.info(f"File downloaded successfully")
        return  response.content
