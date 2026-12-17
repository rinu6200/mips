import httpx
import os
import re
from datetime import datetime
from typing import List, Dict, Any, Optional, Tuple
from config.settings import settings
from utils.logger import logger


def _normalize_artifactory_base(url: str) -> str:
    u = url.rstrip("/")
    return u if u.endswith("artifactory") else f"{u}/artifactory"


# Fetch credentials directly from the environment variables (fail-fast if missing)
username = os.environ["ARTIFACTORY_USERNAME"]
token = os.environ["ARTIFACTORY_PASSWORD"]
repo_name = os.environ["ARTIFACTORY_REPO"]
base_url = _normalize_artifactory_base(os.environ["ARTIFACTORY_URL"])

LOCAL_REPO_NAME = "pr-partner-generic-prod-local"
REMOTE_REPO_NAME = "pr-partner-generic-prod-remote"
CLOUD_ARTIFACTORY_BASE = os.environ.get("JFROG_BASE_URL", "https://atlasportal.jfrog.io/artifactory").rstrip("/")


async def get_artifactory_data(repo_name: str, path: str = "") -> Optional[Dict[str, Any]]:
    """
    Fetches file/folder metadata from Artifactory for a given repository and path.
    Returns JSON data if found, None if path does not exist.
    """
    if repo_name == LOCAL_REPO_NAME:
        partner_host = getattr(settings, "PARTNER_ARTIFACTORY_URL", None) or base_url
        effective_base = _normalize_artifactory_base(partner_host)
    else:
        effective_base = base_url
    api_url = f"{effective_base}/api/storage/{repo_name}/{path}".rstrip("/")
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


def _format_date(date_str: Optional[str]) -> str:
    if not date_str:
        return ""
    try:
        clean = date_str.replace("Z", "+00:00")
        dt = datetime.fromisoformat(clean)
        return dt.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return date_str


def construct_partner_download_url(group_folder: str, rel_path: str) -> str:
    """
    Constructs the remote Artifactory download link:
    Internal URL pattern: https://artifactory.mips.com/artifactory/pr-partner-generic-prod-local/{group_folder}/{rel_path}
    Final URL pattern:    https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/{group_folder}/{rel_path}
    """
    clean_rel = rel_path.strip("/")
    return f"{CLOUD_ARTIFACTORY_BASE}/{REMOTE_REPO_NAME}/{group_folder}/{clean_rel}"


async def find_partner_folder_for_site(site_id: str, repo_name: str = LOCAL_REPO_NAME) -> Optional[str]:
    """
    Checks if a folder for the given siteId exists directly in Artifactory under `repo_name` (pr-partner-generic-prod-local).
    Folder pattern: partner-<partnerId>-pyrenees-<siteId> (e.g. partner-11000126-pyrenees-100000001 or partner-1234-pyrenees-9876).
    """
    clean_site = str(site_id or "").strip()
    if not clean_site:
        return None

    # Query Artifactory repo root directly to inspect all children folders
    repo_data = await get_artifactory_data(repo_name, "")
    if repo_data and "children" in repo_data:
        pattern = re.compile(rf"^partner[-_].*[-_]pyrenees[-_]{re.escape(clean_site)}$", re.IGNORECASE)
        for item in repo_data.get("children", []):
            uri_name = item.get("uri", "").lstrip("/")
            if item.get("folder", True) and pattern.match(uri_name):
                return uri_name

        # Fallback: check if any folder ends with -{site_id} and contains pyrenees
        for item in repo_data.get("children", []):
            uri_name = item.get("uri", "").lstrip("/")
            if item.get("folder", True) and "pyrenees" in uri_name.lower() and uri_name.lower().endswith(f"-{clean_site.lower()}"):
                return uri_name

    return None


async def fetch_partner_folder_contents(
    repo_name: str,
    group_folder: str,
    sub_path: str = ""
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """
    Recursively traverses `repo_name/{group_folder}/{sub_path}`.
    Returns:
      (flat_files_list, folder_tree_node)
    """
    current_path = f"{group_folder}/{sub_path}".strip("/")
    data = await get_artifactory_data(repo_name, current_path)
    if not data:
        return [], {
            "name": sub_path.split("/")[-1] if sub_path else group_folder,
            "path": sub_path,
            "type": "folder",
            "files": [],
            "subfolders": []
        }

    files: List[Dict[str, Any]] = []
    subfolders: List[Dict[str, Any]] = []
    folder_files: List[Dict[str, Any]] = []

    for item in data.get("children", []):
        is_folder = item.get("folder", False)
        item_name = item.get("uri", "").lstrip("/")

        # Ignore placeholder files like .keep or hidden files
        if item_name in {".keep", ".gitkeep"} or item_name.startswith("."):
            continue

        item_sub_path = f"{sub_path}/{item_name}".strip("/")

        if is_folder:
            child_files, child_tree = await fetch_partner_folder_contents(repo_name, group_folder, item_sub_path)
            files.extend(child_files)
            subfolders.append(child_tree)
        else:
            rel_file_path = item_sub_path
            download_url = construct_partner_download_url(group_folder, rel_file_path)

            file_obj = {
                "name": item_name,
                "path": f"{group_folder}/{rel_file_path}",
                "relativePath": rel_file_path,
                "folder": sub_path or "General",
                "url": download_url,
                "size": "—",
                "date": "",
            }
            files.append(file_obj)
            folder_files.append(file_obj)

    node = {
        "name": sub_path.split("/")[-1] if sub_path else group_folder,
        "path": sub_path,
        "type": "folder",
        "files": folder_files,
        "subfolders": subfolders,
    }

    return files, node


async def get_partner_share_data(
    site_id: str,
    group_name: Optional[str] = None,
    repo_name: str = LOCAL_REPO_NAME,
) -> Dict[str, Any]:
    """
    Main function to check if a partner share folder exists for a siteId and return
    its hierarchical files and folders with final download URLs.
    """
    folder_name = group_name
    if folder_name:
        if await get_artifactory_data(repo_name, folder_name) is None:
            folder_name = None
    else:
        folder_name = await find_partner_folder_for_site(site_id, repo_name)

    if not folder_name:
        return {
            "exists": False,
            "siteId": site_id,
            "groupName": None,
            "totalCount": 0,
            "folders": [],
            "tree": None,
        }

    all_files, tree_node = await fetch_partner_folder_contents(repo_name, folder_name)

    # Group files into ComponentFolder structure by version/folder name
    folders_map: Dict[str, List[Dict[str, Any]]] = {}
    for f in all_files:
        f_version = f.get("folder") or "General"
        if f_version not in folders_map:
            folders_map[f_version] = []
        folders_map[f_version].append({
            "name": f["name"],
            "url": f["url"],
            "size": f.get("size"),
            "date": f.get("date"),
        })

    component_folders = []
    if "General" in folders_map:
        component_folders.append({
            "version": "General",
            "files": folders_map.pop("General"),
        })
    for v in sorted(folders_map.keys()):
        component_folders.append({
            "version": v,
            "files": folders_map[v],
        })

    # Count top-level items (immediate files + subfolders) to match sidebar count badge
    top_level_count = len(tree_node.get("files", [])) + len(tree_node.get("subfolders", []))
    total_count = top_level_count if top_level_count > 0 else len(all_files)

    return {
        "exists": True,
        "siteId": site_id,
        "groupName": folder_name,
        "totalCount": total_count,
        "folders": component_folders,
        "tree": tree_node,
    }
