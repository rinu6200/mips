"""
JIRA API Client

Handles authentication and API calls to JIRA.
Uses Basic Auth with API token and JQL queries (like jira_reader.py).
"""

from config.constants import (
    EMAIL_LIST_CUSTOM_FIELD,
    INTERNAL_PRIORITY_CUSTOM_FIELD,
    PRODUCT_L1_CUSTOM_FIELD,
    ORGANIZATIONS_CUSTOM_FIELD,
    SUPPORT_REQUEST_TYPE_CUSTOM_FIELD,
    EVAL_PRODUCT_CUSTOM_FIELD,
    TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD,
    EVAL_DURATION_CUSTOM_FIELD,
    REQUEST_PARTICIPANTS_CUSTOM_FIELD,
    REQUEST_TYPE_CUSTOM_FIELD,
    INTERNAL_CC_CUSTOM_FIELD,
    RESTRICTED_LABEL,
    CASE_NUMBER_CUSTOM_FIELD,
    CASE_CLOSED_DATE_CUSTOM_FIELD,
    SITEID_CUSTOM_FIELD,
    TRACKING_NUMBER_CUSTOM_FIELD,
    CUSTOM_LABELS_CUSTOM_FIELD,
    GF_EVAL_PRODUCT_CUSTOM_FIELD,
    HOST_ID_CUSTOM_FIELD,
    LICENSE_TYPE_CUSTOM_FIELD,
    DURATION_CUSTOM_FIELD,
    OCCURRED_AT_CUSTOM_FIELD,
)

import httpx
from fastapi import HTTPException
from pydantic import BaseModel
import base64
import json
import traceback
import asyncio
import re
from datetime import datetime
from typing import Dict, Any, List, Optional, Union
from urllib.parse import quote as url_quote
from config.settings import settings

from utils.logger import logger
from html.parser import HTMLParser
from utils.comment_author_matching import is_email_shaped


def _extract_option_value(val: Any) -> str:
    if not val:
        return ""
    if isinstance(val, str):
        return val
    if isinstance(val, dict):
        return str(val.get("value") or val.get("name") or val.get("label") or "")
    if isinstance(val, list):
        parts = []
        for item in val:
            if isinstance(item, dict):
                v = item.get("value") or item.get("name") or item.get("label")
                if v:
                    parts.append(str(v))
            elif isinstance(item, str) and item:
                parts.append(item)
        return ", ".join(parts)
    return str(val)


class ParticipantManagement(BaseModel):
    add: Optional[List[str]] = None
    remove: Optional[List[str]] = None

class UpdateTicketRequest(BaseModel):
    fields: Optional[Dict[str, Any]] = None
    participants: Optional[ParticipantManagement] = None
    watchers: Optional[ParticipantManagement] = None # Legacy alias for backward compatibility


_STARLING_AUTHOR_EMAIL_RE = re.compile(r"^(?P<name>.+?)\s*\((?P<email>[^()]*@[^()]*)\)$")

# Historical comments imported into Jira carry their original author and time as a
# first paragraph of the form '#Author Name (email);9/16/2026, 3:12:57 AM#'.
_IMPORTED_COMMENT_RE = re.compile(r"^#(?P<author>[^;#]+?)\s*;\s*(?P<timestamp>[^#]+?)\s*#$")
# 12-hour forms first so AM/PM is honoured; the 24-hour forms catch '20:01:01 PM',
# which the import tool also emits (with %H, strptime accepts and ignores the suffix).
_IMPORTED_TIMESTAMP_FORMATS = (
    "%m/%d/%Y, %I:%M:%S %p",   # 9/16/2026, 3:12:57 AM  (JS toLocaleString en-US)
    "%m/%d/%Y, %I:%M %p",
    "%m/%d/%Y %I:%M:%S %p",
    "%m/%d/%Y, %H:%M:%S %p",   # 9/17/2026, 20:01:01 PM
    "%m/%d/%Y, %H:%M:%S",
    "%m/%d/%Y %H:%M:%S %p",
    "%Y-%m-%dT%H:%M:%S",
)


def _first_paragraph_text(comment_data: dict) -> Optional[str]:
    """
    Plain text of the comment body's first paragraph, or None if it isn't a paragraph
    of text nodes. Text nodes are concatenated (marks ignored) because Jira splits a
    paragraph into several nodes when it auto-links an email address on save.
    """
    body = comment_data.get("body") or {}
    if not isinstance(body, dict):
        return None
    content = body.get("content") or []
    if not content:
        return None

    first_block = content[0]
    if not isinstance(first_block, dict) or first_block.get("type") != "paragraph":
        return None

    para_content = first_block.get("content") or []
    if not para_content:
        return None

    parts = []
    for node in para_content:
        if not isinstance(node, dict) or node.get("type") != "text":
            return None
        parts.append(node.get("text") or "")

    return "".join(parts).strip()


def parse_imported_comment_timestamp(raw: Optional[str]) -> Optional[str]:
    """
    Parse the timestamp written by the import tool into a naive ISO string
    (no offset). The source carries no timezone, so none is invented: browsers
    render an offset-less ISO value as local time, i.e. exactly as written.
    """
    if not isinstance(raw, str) or not raw.strip():
        return None
    value = raw.strip()
    for fmt in _IMPORTED_TIMESTAMP_FORMATS:
        try:
            return datetime.strptime(value, fmt).strftime("%Y-%m-%dT%H:%M:%S")
        except ValueError:
            continue
    return None


def extract_imported_comment_metadata(comment_data: dict) -> Optional[dict]:
    """
    Recognise an imported historical comment by its '#Author (email);timestamp#'
    first paragraph. Returns {"author", "authorEmail", "created", "createdRaw"}
    or None when the comment is not in that format. `created` is None when the
    timestamp could not be parsed; `authorEmail` is None when the marker has no email.
    """
    text = _first_paragraph_text(comment_data)
    if not text:
        return None
    match = _IMPORTED_COMMENT_RE.match(text)
    if not match:
        return None

    author_part = match.group("author").strip()
    raw_timestamp = match.group("timestamp").strip()
    if not author_part or not raw_timestamp:
        return None

    email_match = _STARLING_AUTHOR_EMAIL_RE.match(author_part)
    if email_match:
        author = email_match.group("name").strip()
        email = email_match.group("email").strip()
    else:
        author, email = author_part, None

    return {
        "author": author,
        "authorEmail": email or None,
        "created": parse_imported_comment_timestamp(raw_timestamp),
        "createdRaw": raw_timestamp,
    }


def extract_starling_comment_author(comment_data: dict) -> "tuple[Optional[str], Optional[str]]":
    """
    Starling posts comments via the Jira service account and prefixes the body with
    '{displayName} commented:' or '{displayName} ({email}) commented:'. Imported
    historical comments instead carry '#{displayName} ({email});{timestamp}#'.
    Return (display_name, email) when present; either element may be None.
    """
    imported = extract_imported_comment_metadata(comment_data)
    if imported:
        return imported["author"], imported["authorEmail"]

    text = _first_paragraph_text(comment_data)
    if not text:
        return None, None

    suffix = " commented:"
    if not text.endswith(suffix):
        return None, None

    header = text[: -len(suffix)].strip()
    match = _STARLING_AUTHOR_EMAIL_RE.match(header)
    if match:
        return match.group("name").strip(), match.group("email").strip()
    return header, None


def extract_starling_comment_author_name(comment_data: dict) -> Optional[str]:
    """
    Starling posts comments via the Jira service account and prefixes the body with
    '{displayName} commented:'. Return that display name when present.
    """
    return extract_starling_comment_author(comment_data)[0]


def build_starling_comment_author_paragraph(display_name: str, email: Optional[str] = None) -> dict:
    text = f"{display_name} ({email}) commented:" if email else f"{display_name} commented:"
    return {
        "type": "paragraph",
        "content": [{"type": "text", "text": text}],
    }


def ensure_starling_comment_author_header(adf_body: dict, author_name: str, author_email: Optional[str] = None) -> dict:
    """Ensure ADF body starts with '{author_name} commented:' (Starling attribution)."""
    if not isinstance(adf_body, dict):
        return adf_body

    content = adf_body.setdefault("content", [])
    author_para = build_starling_comment_author_paragraph(author_name, author_email)

    if content and isinstance(content[0], dict) and content[0].get("type") == "paragraph":
        if extract_starling_comment_author_name({"body": adf_body}) is not None:
            content[0] = author_para
            return adf_body

    content.insert(0, author_para)
    return adf_body


def resolve_starling_comment_author_display(comment_data: dict) -> str:
    """Prefer Starling body attribution over Jira service-account author."""
    starling_author = extract_starling_comment_author_name(comment_data)
    if starling_author:
        return starling_author
    return (comment_data.get("author") or {}).get("displayName", "Unknown")


def resolve_starling_comment_author_email(comment_data: dict) -> Optional[str]:
    """Prefer Starling body-embedded email over Jira's own author record."""
    _, starling_email = extract_starling_comment_author(comment_data)
    if starling_email:
        return starling_email
    if extract_starling_comment_author_name(comment_data) is not None:
        # Legacy Starling-attributed comment with no embedded email.
        return None
    raw_author = comment_data.get("author") or {}
    return raw_author.get("emailAddress")


def is_relates_link(link: Dict[str, Any]) -> bool:
    """
    Check if a Jira issue link is of type 'Relates'.
    Matches if the link type name or inward/outward descriptions indicate a relates link
    (e.g., 'Relates', 'relates to', 'is related to', 'Relate').
    Excludes non-relates link types like 'Cloners' ('clones', 'is cloned by'), 'Duplicate', 'Blocks', etc.
    """
    if not isinstance(link, dict):
        return False
    link_type = link.get("type") or {}
    if not isinstance(link_type, dict):
        return False
    name = (link_type.get("name") or "").strip().lower()
    inward = (link_type.get("inward") or "").strip().lower()
    outward = (link_type.get("outward") or "").strip().lower()
    return name == "relates" or "relat" in name or "relat" in inward or "relat" in outward


def is_portal_or_un_ticket(key: Optional[str]) -> bool:
    """
    Check if a ticket key belongs to the main service desk project (from env, UN, or ATLPORTAL).
    """
    if not key:
        return False
    clean = str(key).strip().upper()
    if clean.isdigit():
        return True
    prefix = clean.split("-")[0]
    primary_project = (settings.JIRA_PROJECT_KEY or "UN").upper()
    return prefix in (primary_project, "UN", "ATLPORTAL")


def _extract_training_product(fields: Optional[Dict[str, Any]]) -> str:
    """Extract Training Request Product from a Jira fields dict (handles dict or plain str)."""
    if not TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD or not isinstance(fields, dict):
        return ""
    raw = fields.get(TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD)
    if isinstance(raw, dict):
        return str(raw.get("value") or raw.get("name") or "")
    if isinstance(raw, str):
        return raw.strip()
    return ""


def is_portal_support_request(fields: Optional[Dict[str, Any]]) -> bool:
    """
    Check if a portal ticket's request type is a Support Request.
    Rejects Eval, Access, GF Eval, Training, License, and any other non-support request types.
    """
    if not isinstance(fields, dict) or not fields:
        return False

    # 1. Extract requestType object/name/id from fields
    rt_obj = None
    if REQUEST_TYPE_CUSTOM_FIELD and REQUEST_TYPE_CUSTOM_FIELD in fields:
        rt_obj = fields.get(REQUEST_TYPE_CUSTOM_FIELD)
    if not rt_obj:
        rt_obj = fields.get("Customer Request Type") or fields.get("Request Type") or fields.get("requestType")

    rt_name = ""
    rt_id = ""
    if isinstance(rt_obj, dict):
        rt_info = rt_obj.get("requestType", rt_obj)
        if isinstance(rt_info, dict):
            rt_name = str(rt_info.get("name") or "")
            rt_id = str(rt_info.get("id") or "")
        else:
            rt_name = str(rt_info)
    elif isinstance(rt_obj, str):
        rt_name = rt_obj

    if not rt_id and "requestTypeId" in fields:
        rt_id = str(fields.get("requestTypeId") or "")

    # 2. Extract issuetype name
    itype_obj = fields.get("issuetype")
    itype_name = ""
    if isinstance(itype_obj, dict):
        itype_name = str(itype_obj.get("name") or "")
    elif isinstance(itype_obj, str):
        itype_name = itype_obj

    # 3. Check configured Request Type IDs
    eval_id = str(getattr(settings, "JIRA_EVAL_REQUEST_TYPE_ID", None) or "")
    gf_eval_id = str(getattr(settings, "JIRA_GF_EVAL_REQUEST_TYPE_ID", None) or "")
    access_id = str(getattr(settings, "JIRA_ACCESS_REQUEST_TYPE_ID", None) or "")
    training_id = str(getattr(settings, "JIRA_TRAINING_REQUEST_TYPE_ID", None) or "")
    support_id = str(getattr(settings, "JIRA_SUPPORT_REQUEST_TYPE_ID", None) or "")

    if rt_id:
        if eval_id and rt_id == eval_id:
            return False
        if gf_eval_id and rt_id == gf_eval_id:
            return False
        if access_id and rt_id == access_id:
            return False
        if training_id and rt_id == training_id:
            return False
        if support_id and rt_id == support_id:
            return True

    # Check for presence of eval/gf-eval/training product fields if type name was ambiguous
    if EVAL_PRODUCT_CUSTOM_FIELD and fields.get(EVAL_PRODUCT_CUSTOM_FIELD):
        return False
    if GF_EVAL_PRODUCT_CUSTOM_FIELD and fields.get(GF_EVAL_PRODUCT_CUSTOM_FIELD):
        return False
    if TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD and fields.get(TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD):
        return False
    if fields.get("evalProduct") or fields.get("evalLicenseProduct") or fields.get("gfEvalProduct") or fields.get("trainingProduct"):
        return False

    # 4. Explicit Support Request recognition (never block authentic support requests)
    rt_lower = rt_name.strip().lower()
    itype_lower = itype_name.strip().lower()
    if rt_lower in ("support request", "submit a request or incident") or itype_lower in ("support request", "submit a request or incident"):
        return True

    # 5. Check names against forbidden types: Eval, Access, GF Eval, Training, License
    combined = f"{rt_name} {itype_name}".lower().strip()
    forbidden_keywords = ["eval", "access", "license", "training"]
    if any(kw in combined for kw in forbidden_keywords):
        return False

    return True


class JiraClient:
    """Client for JIRA API operations using REST API v3"""
    # Class-level cache for Media ID resolution (ID -> UUID)
    _media_id_cache = {}

    def __init__(self):
        """Initialize JIRA client with Bearer authentication only by default"""

        from services.activity_logger import ActivityLogger

        self.activity_logger = ActivityLogger()
        self.base_url = settings.JSM_BASE_URL or settings.JIRA_BASE_URL
        self.fallback_url = settings.JIRA_FALLBACK_URL
        self.api_token = settings.JSM_API_TOKEN or settings.JIRA_API_TOKEN
        self.api_email = settings.JSM_USER_EMAIL or settings.JIRA_EMAIL

        if not self.base_url or not self.api_token:
            raise ValueError("JIRA configuration incomplete. Check JIRA_BASE_URL and JIRA_API_TOKEN")

        # Check that all required custom fields are configured dynamically
        required_fields = {
            "JIRA_ORGANIZATIONS_CUSTOM_FIELD": settings.JIRA_ORGANIZATIONS_CUSTOM_FIELD,
            "JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD": settings.JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD,
            "JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD": settings.JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD,
            "JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD": settings.JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD,
            "JIRA_EVAL_PRODUCT_CUSTOM_FIELD": settings.JIRA_EVAL_PRODUCT_CUSTOM_FIELD,
            "JIRA_REQUEST_PARTICIPANTS_CUSTOM_FIELD": settings.JIRA_REQUEST_PARTICIPANTS_CUSTOM_FIELD,
            "JIRA_REQUEST_TYPE_CUSTOM_FIELD": settings.JIRA_REQUEST_TYPE_CUSTOM_FIELD,
            "JIRA_INTERNAL_CC_CUSTOM_FIELD": settings.JIRA_INTERNAL_CC_CUSTOM_FIELD,
        }
        missing_fields = [k for k, v in required_fields.items() if not v]
        if missing_fields:
            raise ValueError(f"Custom fields configuration incomplete. Missing fields: {', '.join(missing_fields)}")

        # Base headers
        self.headers = {
            "Authorization": f"Bearer {self.api_token}",
            "Accept": "application/json"
        }

        # Remove trailing slash from base URLs
        self.base_url = self.base_url.rstrip("/")
        if self.fallback_url:
            self.fallback_url = self.fallback_url.rstrip("/")
        raw_browse = getattr(settings, "JIRA_BROWSE_URL", None) or self.base_url
        clean_browse = (raw_browse or "").rstrip("/")
        self.browse_base_url = clean_browse if clean_browse.endswith("/browse") else f"{clean_browse}/browse"

    async def _execute_with_retry(
        self,
        client: httpx.AsyncClient,
        method: str,
        url: str,
        **kwargs
    ) -> httpx.Response:
        """
        Executes an HTTP request using the provided client and applies retry logic for HTTP 429.
        """
        delays = [0, 2, 4]
        for attempt in range(len(delays) + 1):
            if attempt > 0:
                delay = delays[attempt - 1]
                logger.warning(
                    f"Rate limit (429) encountered. Retrying request {method} {url} "
                    f"(attempt {attempt}/{len(delays)}) after {delay}s delay..."
                )
                await asyncio.sleep(delay)
            
            try:
                response = await client.request(method, url, **kwargs)
                if response.status_code == 429:
                    logger.warning(
                        f"Jira API returned HTTP 429 (Rate Limited) for {method} {url}. "
                        f"Attempt {attempt + 1} of {len(delays) + 1} failed."
                    )
                    if attempt < len(delays):
                        continue
                    else:
                        logger.error(
                            f"Atlassian rate limit (429) persisted after {len(delays)} retries. "
                            f"Request: {method} {url}."
                        )
                return response
            except (httpx.RequestError, asyncio.TimeoutError) as e:
                raise

    async def _make_request(
        self,
        method: str,
        endpoint: str,
        params: Optional[Dict] = None,
        json_data: Optional[Dict] = None,
        force_basic: bool = True
    ) -> Dict[str, Any]:
        """
        Make HTTP request to JIRA API with Hybrid auth (Bearer/Basic) support.
        """
        # Determine base URL (Fallback to standard domain if Basic Auth is forced)
        current_base = self.base_url
        if force_basic and self.fallback_url:
            current_base = self.fallback_url
            logger.info(f"FALLBACK_MODE: Using standard domain for Basic Auth: {current_base}")
        
        url = f"{current_base}{endpoint}"
        
        # Determine authentication header
        if force_basic:
            # Re-implement Basic Auth for scope-blocked fallback paths
            # logger.info("Using Authorization: Basic **** (Hybrid Fallback Mode)")
            credentials = base64.b64encode(f"{self.api_email}:{self.api_token}".encode('utf-8')).decode('utf-8')
            auth_header = f"Basic {credentials}"
        else:
            # logger.info("Using Authorization: Bearer ****")
            auth_header = f"Bearer {self.api_token}"
        
        # Base headers
        headers = {
            "Authorization": auth_header,
            "Accept": "application/json"
        }
        
        # Only add Content-Type for POST/PUT/PATCH
        if method.upper() != "GET" and json_data is not None:
            headers["Content-Type"] = "application/json"

        # Mask sensitive headers for logging
        masked_headers = {k: v for k, v in headers.items()}
        if "Authorization" in masked_headers:
            auth = masked_headers["Authorization"]
            if force_basic:
                masked_headers["Authorization"] = f"Basic {'*' * 8}"
            else:
                masked_headers["Authorization"] = f"Bearer {'*' * 8}...{auth[-4:]}"
        
        logger.debug(f"Request: {method} {url}")
        logger.debug(f"Params: {params}")
        logger.debug(f"Headers: {masked_headers}")

        async with httpx.AsyncClient(timeout=30.0) as client:
            try:
                response = await self._execute_with_retry(
                    client=client,
                    method=method,
                    url=url,
                    headers=headers,
                    params=params,
                    json=json_data
                )

                logger.debug(f"Response Status: {response.status_code}")

                if response.status_code >= 400:
                    error_text = response.text
                    is_expected_404 = (response.status_code == 404 and "/properties/" in url)
                    if not is_expected_404:
                        logger.error(f" API error: {response.status_code}")
                        if "/comment" not in endpoint:
                            logger.error(f"Raw response body: {error_text}")
                    
                    # Log authentication-related response headers
                    if "WWW-Authenticate" in response.headers:
                        logger.error(f"WWW-Authenticate header: {response.headers['WWW-Authenticate']}")
                    
                    # Distinguish error types
                    error_type = "API_ERROR"
                    if response.status_code == 401:
                        error_type = "AUTH"
                    elif response.status_code == 429:
                        error_type = "RATE_LIMITED"
                        # Raise HTTPException directly for 429 rate limit
                        logger.error("Jira API rate limit (429) exceeded. All retry attempts failed.")
                        raise HTTPException(
                            status_code=429,
                            detail="Service temporarily busy, please try again in a moment."
                        )
                    elif response.status_code == 403:
                        error_type = "PERMISSION"
                        
                    return {
                        "error": error_text,
                        "status_code": response.status_code,
                        "type": error_type
                    }

                if response.status_code == 204 or not response.content.strip():
                    return {}

                try:
                    return response.json()
                except ValueError:
                    return {"text_response": response.text}

            except HTTPException:
                raise
            except httpx.HTTPError as e:
                logger.error(f"HTTP error calling API: {str(e)}")
                return {
                    "error": str(e),
                    "status_code": 500,
                    "type": "CONNECTION_ERROR"
                }
            except Exception as e:
                logger.error(f"Unexpected error in request: {str(e)}")
                return {
                    "error": str(e),
                    "status_code": 500,
                    "type": "INTERNAL_ERROR"
                }

    async def get_all_projects(self) -> Dict[str, Any]:
        """
        Get all projects excluding those with projectTypeKey 'service_desk'
        """
        try:
            logger.info("Fetching all projects")
            response = await self._make_request(
                "GET",
                "/rest/api/3/project/search",
                params={"startAt": 0, "maxResults": 100}
            )

            if "error" in response:
                return {"success": False, "error": response["error"]}

            values = response.get("values", [])
            filtered_projects = [
                proj for proj in values
                if proj.get("projectTypeKey") != "service_desk"
            ]

            return {
                "success": True,
                "data": filtered_projects
            }
        except Exception as e:
            logger.error(f"Error fetching projects: {str(e)}")
            return {"success": False, "error": str(e)}

    async def get_project_issue_types(self, project_id: str) -> Dict[str, Any]:
        """
        Get all issue types for a specific project
        """
        try:
            logger.info(f"Fetching issue types for project: {project_id}")
            response = await self._make_request(
                "GET",
                "/rest/api/3/issuetype/project",
                params={"projectId": project_id}
            )

            if isinstance(response, dict) and "error" in response:
                return {"success": False, "error": response["error"]}

            # The API returns a list of issue types
            if isinstance(response, list):
                issue_types = response
            elif isinstance(response, dict):
                issue_types = response.get("values", [response]) # fallback
            else:
                issue_types = []

            # Filter out subtasks (handle various possible field names and case-insensitive name check)
            all_count = len(issue_types)
            issue_types = [
                it for it in issue_types 
                if not it.get("subtask", False) 
                and not it.get("subTask", False)
                and "subtask" not in (it.get("name") or "").lower()
                and "sub-task" not in (it.get("name") or "").lower()
            ]
            logger.info(f"Filtered issue types for project {project_id}: {len(issue_types)} remaining of {all_count}")

            return {
                "success": True,
                "data": issue_types
            }
        except Exception as e:
            logger.error(f"Error fetching issue types for project {project_id}: {str(e)}")
            return {"success": False, "error": str(e)}

    async def _fetch_issue_type_createmeta_fields(
        self,
        project_id: str,
        issue_type_id: str,
        max_results: int = 200,
    ) -> Optional[List[Dict[str, Any]]]:
        """
        Fetch all create-screen fields for a (project_id, issue_type_id) via Jira v3
        createmeta endpoint with URL-encoded path segments and full pagination.
        Returns None if the endpoint returns an error or non-dict response.
        """
        encoded_project = url_quote(str(project_id), safe="")
        encoded_issue_type = url_quote(str(issue_type_id), safe="")
        endpoint = f"/rest/api/3/issue/createmeta/{encoded_project}/issuetypes/{encoded_issue_type}"

        all_fields: List[Dict[str, Any]] = []
        start_at = 0

        while True:
            meta_resp = await self._make_request(
                "GET",
                endpoint,
                params={"startAt": start_at, "maxResults": max_results},
            )
            if not isinstance(meta_resp, dict) or "error" in meta_resp:
                return None

            page_fields = meta_resp.get("fields")
            if page_fields is None:
                page_fields = meta_resp.get("values", [])

            if not isinstance(page_fields, list):
                return None

            all_fields.extend(page_fields)

            if meta_resp.get("isLast") is True or not page_fields:
                break

            total = meta_resp.get("total")
            if isinstance(total, int):
                if start_at + len(page_fields) >= total:
                    break
                start_at += len(page_fields)
            else:
                break

        return all_fields

    async def get_priorities(self, project_id: str, issue_type_id: Optional[str] = None) -> Dict[str, Any]:
        """
        Get allowed priorities for a specific project (and optionally a specific issue type) based on createmeta.
        """
        try:
            if issue_type_id:
                logger.info(
                    f"Fetching priorities for project {project_id}, issue_type {issue_type_id} via issue-type createmeta"
                )
                fields = await self._fetch_issue_type_createmeta_fields(project_id, issue_type_id)
                if fields is not None:
                    unique_priorities = {}
                    for f in fields:
                        f_id = str(f.get("fieldId", "")).lower()
                        f_key = str(f.get("key", "")).lower()
                        if f_id == "priority" or f_key == "priority":
                            for p in f.get("allowedValues", []):
                                p_id = str(p.get("id"))
                                if p_id not in unique_priorities:
                                    unique_priorities[p_id] = p
                    return {
                        "success": True,
                        "data": list(unique_priorities.values())
                    }

            logger.info(f"Fetching priorities for project {project_id} (issue_type={issue_type_id}) via createmeta")
            params = {
                "projectIds": project_id,
                "expand": "projects.issuetypes.fields"
            }
            if issue_type_id:
                params["issuetypeIds"] = issue_type_id

            response = await self._make_request(
                "GET",
                "/rest/api/3/issue/createmeta",
                params=params
            )

            if isinstance(response, dict) and "error" in response:
                return {"success": False, "error": response["error"]}

            projects = response.get("projects", [])
            if not projects:
                return {"success": True, "data": []}

            project = projects[0]
            issue_types = project.get("issuetypes", [])

            # Use a dict to keep unique priorities by ID
            unique_priorities = {}

            for it in issue_types:
                if issue_type_id and str(it.get("id", "")) != str(issue_type_id):
                    continue
                fields = it.get("fields", {})
                priority_field = fields.get("priority", {})
                allowed_values = priority_field.get("allowedValues", [])

                for p in allowed_values:
                    p_id = str(p.get("id"))
                    if p_id not in unique_priorities:
                        unique_priorities[p_id] = p

            return {
                "success": True,
                "data": list(unique_priorities.values())
            }
        except Exception as e:
            logger.error(f"Error fetching priorities for project {project_id}: {str(e)}")
            return {"success": False, "error": str(e)}


    async def get_service_desk_request_types(self, service_desk_id: str) -> Dict[str, Any]:
        """
        Get request types for a Service Desk
        """
        try:
            logger.info(f"Fetching request types for Service Desk: {service_desk_id}")
            response = await self._make_request(
                "GET",
                f"/rest/servicedeskapi/servicedesk/{service_desk_id}/requesttype"
            )

            if "error" in response:
                return {"success": False, "error": response["error"]}

            return {
                "success": True,
                "data": response.get("values", [])
            }
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error fetching request types: {str(e)}")
            return {"success": False, "error": str(e)}

    async def get_custom_field_options(
        self,
        field_id: str,
        project_id: Optional[str] = None,
        issue_type_id: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Fetch allowed option values for a custom select field from Jira.

        Args:
            field_id: The custom field ID (e.g. 'customfield_10354')
            project_id: Optional Jira project ID or key
            issue_type_id: Optional Jira issue type ID

        Returns:
            Dictionary with success flag and list of options [{value, label}]
        """
        try:
            logger.info(f"Fetching options for custom field: {field_id} (project={project_id}, issue_type={issue_type_id})")

            # 1. When project_id is provided, issue-type createmeta is authoritative;
            # never fall back to unscoped global field/context endpoints.
            if project_id:
                try:
                    target_issue_type = issue_type_id
                    if not target_issue_type:
                        encoded_project = url_quote(str(project_id), safe="")
                        proj_info = await self._make_request("GET", f"/rest/api/3/project/{encoded_project}")
                        if isinstance(proj_info, dict) and proj_info.get("issueTypes"):
                            target_issue_type = proj_info["issueTypes"][0].get("id")

                    if not target_issue_type:
                        logger.warning(f"Could not resolve issue type for project={project_id}")
                        return {"success": False, "error": f"Could not resolve issue type for project {project_id}"}

                    fields = await self._fetch_issue_type_createmeta_fields(project_id, target_issue_type)
                    if fields is None:
                        logger.warning(
                            f"Failed to fetch createmeta for project={project_id}, issue_type={target_issue_type}"
                        )
                        return {"success": False, "error": "Failed to fetch createmeta for project and issue type"}

                    clean_target = field_id.lower().replace("customfield_", "")
                    for f in fields:
                        f_id = str(f.get("fieldId", "")).lower()
                        f_key = str(f.get("key", "")).lower()
                        if field_id.lower() in [f_id, f_key] or clean_target in f_id:
                            opts = [
                                {"value": opt.get("value"), "label": opt.get("value")}
                                for opt in f.get("allowedValues", [])
                                if opt.get("value")
                            ]
                            logger.info(f"Fetched {len(opts)} options for {field_id} via createmeta")
                            return {"success": True, "options": opts}

                    logger.info(
                        f"Field {field_id} not present in createmeta for project={project_id}, issue_type={target_issue_type}"
                    )
                    return {"success": True, "options": []}
                except Exception as meta_ex:
                    logger.warning(f"Failed to fetch createmeta for {project_id}: {meta_ex}")
                    return {"success": False, "error": str(meta_ex)}

            # 2. Try the field option endpoint (Jira REST API v3)
            response = await self._make_request(
                "GET",
                f"/rest/api/3/field/{field_id}/option",
                params={"maxResults": 100}
            )

            if "error" not in response:
                options = [
                    {"value": opt.get("value"), "label": opt.get("value")}
                    for opt in response.get("values", [])
                    if opt.get("value")
                ]
                if options:
                    logger.info(f"Fetched {len(options)} options for {field_id} via /field/{field_id}/option")
                    return {"success": True, "options": options}

            # 3. Fallback: use the context-based endpoint
            logger.info(f"Primary endpoint returned no options, trying context-based endpoint for {field_id}")
            context_response = await self._make_request(
                "GET",
                f"/rest/api/3/field/{field_id}/context",
                params={"maxResults": 10}
            )

            context_values = context_response.get("values", [])
            if context_values:
                context_id = context_values[0].get("id")
                if context_id:
                    opts_response = await self._make_request(
                        "GET",
                        f"/rest/api/3/field/{field_id}/context/{context_id}/option",
                        params={"maxResults": 100}
                    )
                    options = [
                        {"value": opt.get("value"), "label": opt.get("value")}
                        for opt in opts_response.get("values", [])
                        if opt.get("value")
                    ]
                    if options:
                        logger.info(f"Fetched {len(options)} options for {field_id} via context endpoint")
                        return {"success": True, "options": options}

            logger.warning(f"No options found for field {field_id}")
            return {"success": True, "options": []}

        except Exception as e:
            logger.error(f"Error fetching custom field options for {field_id}: {str(e)}")
            return {"success": False, "error": str(e)}

    async def get_requests(
        self,
        service_desk_id: str,
        start: int = 0,
        limit: int = 50
    ) -> Dict[str, Any]:
        """
        Get Service Desk customer requests

        Args:
            service_desk_id: ID of the service desk
            start: Pagination start index
            limit: Pagination limit

        Returns:
            Dictionary with tickets and pagination info
        """
        try:
            params = {
                "serviceDeskId": service_desk_id,
                "requestStatus": "ALL_REQUESTS",
                "start": start,
                "limit": limit
            }

            logger.info(f"Fetching Service Desk requests for desk: {service_desk_id}, start: {start}, limit: {limit}")

            response = await self._make_request(
                "GET",
                "/rest/servicedeskapi/request",
                params=params
            )

            if "error" in response:
                return {
                    "tickets": [], 
                    "isLastPage": True, 
                    "start": start, 
                    "limit": limit, 
                    "error": response["error"],
                    "status_code": response.get("status_code", 500)
                }

            # Debug log for raw response
            logger.debug(f"API Raw Response: {response}")

            values = response.get("values", [])
            is_last_page = response.get("isLastPage", True)

            tickets = []
            for item in values:
                # Extract summary from requestFieldValues
                summary = ""
                field_values = item.get("requestFieldValues", [])
                for field in field_values:
                    if field.get("fieldId") == "summary" or field.get("label") == "Summary":
                        summary = field.get("value", "")
                        break
                
                if not summary:
                    summary = item.get("summary", "")

                # Extract status and createdDate
                status_data = item.get("currentStatus", {})
                created_date_data = item.get("createdDate", {})
                
                # Extract priority if available in fields (Service Desk requests sometimes have them)
                priority_name = "Medium"
                # Check requestFieldValues for priority
                for f in field_values:
                    if f.get("fieldId") == "priority":
                        priority_name = f.get("label", "Medium")
                        break
                
                # Extract assignee
                assignee_data = item.get("assignee")
                assignee_name = "Unassigned"
                if assignee_data:
                    assignee_name = assignee_data.get("displayName", "Unassigned")

                tickets.append({
                    "issueId": item.get("issueId"),
                    "issueKey": item.get("issueKey"),
                    "summary": summary,
                    "status": status_data.get("status", "Unknown"),
                    "priority": priority_name,
                    "assignee": assignee_name,
                    "projectName": item.get("projectName", "Support"), # Standard for Service Desk
                    "createdDate": created_date_data.get("iso8601"),
                    "serviceDeskId": item.get("serviceDeskId")
                })

            return {
                "tickets": tickets,
                "isLastPage": is_last_page,
                "start": response.get("start", start),
                "limit": response.get("limit", limit),
                "total": response.get("size", len(tickets))
            }

        except Exception as e:
            logger.error(f"Error fetching requests: {str(e)}")
            return {
                "tickets": [], 
                "isLastPage": True, 
                "start": start, 
                "limit": limit, 
                "error": str(e)
            }

    async def _build_user_search_clauses(self, search_term: str) -> List[str]:
        """
        Resolve JQL clauses for matching reporter, assignee, or request participants
        by display name or email via Jira user search.
        """
        clauses: List[str] = []
        try:
            user_search_res = await self._make_request(
                "GET",
                "/rest/api/3/user/search",
                params={"query": search_term, "maxResults": 50},
            )
            if not isinstance(user_search_res, list) or not user_search_res:
                return clauses

            account_ids = [
                user.get("accountId")
                for user in user_search_res
                if user.get("accountId")
            ]
            if not account_ids:
                return clauses

            user_clauses = []
            for account_id in account_ids:
                safe_id = account_id.replace('"', '\\"')
                user_clauses.append(f'reporter = "{safe_id}"')
                user_clauses.append(f'assignee = "{safe_id}"')
                user_clauses.append(f'"Request participants" = "{safe_id}"')

            clauses.append("(" + " OR ".join(user_clauses) + ")")
        except Exception as e:
            logger.warning(f"User search failed during ticket search: {e}")
        return clauses

    async def search_tickets(
        self,
        projects: Union[str, List[str]],
        user_email: str,
        account_type: str = "customer",
        organizations: Optional[List[str]] = None,
        status: Optional[Union[str, List[str]]] = None,
        priority: Optional[Union[str, List[str]]] = None,
        filter: Optional[str] = None,
        search: Optional[str] = None,
        assignee: Optional[Union[str, List[str]]] = None,
        organization: Optional[Union[str, List[str]]] = None,
        request_type: Optional[Union[str, List[str]]] = None,
        product: Optional[Union[str, List[str]]] = None,
        product_l2: Optional[Union[str, List[str]]] = None,
        use_basic: bool = True,
        next_page_token: Optional[str] = None,
        max_results: int = 100,
        account_id: Optional[str] = None,
        count_only: bool = False,
        exclude_restricted: bool = False,
        order_by: Optional[str] = None,
        order_direction: Optional[str] = None,
        site_ids: Optional[List[str]] = None,
        custom_labels: Optional[Union[str, List[str]]] = None,
        extra_search_clauses: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """
        Search tickets using JQL query across multiple projects and organizations.
        Supports nextPageToken-based pagination for incremental loading.
        When next_page_token is supplied only the token + maxResults are sent to Jira;
        the JQL is embedded in the token itself.
        """
        try:
            FIELDS = [
                "project", "summary", "status", "priority", "issuetype",
                "assignee", "reporter", "created", "updated", "labels",
                ORGANIZATIONS_CUSTOM_FIELD,
                PRODUCT_L1_CUSTOM_FIELD,
                INTERNAL_PRIORITY_CUSTOM_FIELD,
                REQUEST_TYPE_CUSTOM_FIELD,
                SUPPORT_REQUEST_TYPE_CUSTOM_FIELD,
                EVAL_PRODUCT_CUSTOM_FIELD,
                CASE_NUMBER_CUSTOM_FIELD,
            ]
            if TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD:
                FIELDS.append(TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD)
            if SITEID_CUSTOM_FIELD:
                FIELDS.append(SITEID_CUSTOM_FIELD)
            if CUSTOM_LABELS_CUSTOM_FIELD:
                FIELDS.append(CUSTOM_LABELS_CUSTOM_FIELD)
            if CASE_CLOSED_DATE_CUSTOM_FIELD:
                FIELDS.append(CASE_CLOSED_DATE_CUSTOM_FIELD)
            if GF_EVAL_PRODUCT_CUSTOM_FIELD:
                FIELDS.append(GF_EVAL_PRODUCT_CUSTOM_FIELD)
            if HOST_ID_CUSTOM_FIELD:
                FIELDS.append(HOST_ID_CUSTOM_FIELD)
            if LICENSE_TYPE_CUSTOM_FIELD:
                FIELDS.append(LICENSE_TYPE_CUSTOM_FIELD)
            if DURATION_CUSTOM_FIELD:
                FIELDS.append(DURATION_CUSTOM_FIELD)
            if EVAL_DURATION_CUSTOM_FIELD:
                FIELDS.append(EVAL_DURATION_CUSTOM_FIELD)


            # ── Build JQL ────────────────────────────────────────────────────────────
            # Always build JQL — it is sent in the POST body on every call.
            # When nextPageToken is present Jira uses the token's embedded query,
            # but the spec still expects jql in the body (matches Postman example).
            if isinstance(projects, str):
                project_list = [projects]
            else:
                project_list = list(projects)

            projects_str = ", ".join(f'"{p}"' for p in project_list)
            project_clause = f'project IN ({projects_str})'

            # Use account_id for user fields if available (Jira Cloud privacy rules often hide emails)
            user_identifier = account_id if account_id else user_email

            user_filter = None
            
            # 1. Base User Filter (Who can see what)
            if account_type in ("atlassian", "readonlyagent"):
                # Agents see everything in their projects by default
                if filter == "My Requests":
                    user_filter = f'(reporter = "{user_identifier}" OR assignee = "{user_identifier}")'
                elif filter == "All Unassigned Requests":
                    user_filter = 'assignee is EMPTY'
            else:
                # Customers only see their own or participant tickets
                base_customer_clause = f'(reporter = "{user_identifier}" OR "Request participants" = "{user_identifier}")'
                
                if filter == "My Requests":
                    # strictly reporter for "My Requests" tab
                    user_filter = f'reporter = "{user_identifier}"'
                elif filter == "My Site Id Requests":
                    if SITEID_CUSTOM_FIELD and site_ids:
                        site_clauses = [f'{SITEID_CUSTOM_FIELD} ~ "{sid}"' for sid in site_ids]
                        user_filter = f'(' + " OR ".join(site_clauses) + ')'
                    else:
                        user_filter = "key is EMPTY"
                else:
                    if organizations:
                        org_list_str = ", ".join(f'"{org}"' for org in organizations)
                        user_filter = f'(Organizations IN ({org_list_str}) AND {base_customer_clause})'
                    else:
                        user_filter = base_customer_clause

            # 2. Status Overrides for Tabs
            status_clause = None
            if filter == "Open Requests":
                # Exclude terminal statuses
                status_clause = "statusCategory != Done"
            elif filter == "All Unassigned Requests":
                # Usually we want open unassigned tickets
                status_clause = "statusCategory != Done AND assignee is EMPTY"

            jql_parts = [project_clause]
            if user_filter:
                jql_parts.append(user_filter)
            if status_clause:
                jql_parts.append(status_clause)

            if search and search.strip() and search.lower() not in ["null", "undefined"]:
                # Normalize search query: strip leading '#' and leading/trailing '-'
                # (leading '-' triggers Lucene NOT negation; trailing '-' prevents matching token prefixes)
                clean_search = search.strip().lstrip("#").lstrip("-").rstrip("-")
                if not clean_search:
                    clean_search = search.strip()
                safe_search = clean_search.replace('\\', '\\\\').replace('"', '\\"')
                
                # Append wildcard '*' for letter-by-letter partial word matches
                summary_search = safe_search
                if not summary_search.endswith("*"):
                    summary_search = f"{summary_search}*"
                    
                clauses = [
                    f'summary ~ "{summary_search}"',
                    f'description ~ "{summary_search}"',
                    f'key = "{safe_search}"',
                ]
                if CASE_NUMBER_CUSTOM_FIELD:
                    case_search = safe_search if safe_search.endswith("*") else f"{safe_search}*"
                    clauses.append(f'{CASE_NUMBER_CUSTOM_FIELD} ~ "{case_search}"')

                    # If search is purely numeric (e.g. '12345'), also match case numbers prefixed with 'MIPS-'
                    # as client confirmed MIPS case numbers in production are formatted as 'MIPS-xxxxx'
                    if safe_search.isdigit():
                        clauses.append(f'{CASE_NUMBER_CUSTOM_FIELD} ~ "MIPS-{safe_search}*"')

                if CUSTOM_LABELS_CUSTOM_FIELD:
                    clauses.append(f'{CUSTOM_LABELS_CUSTOM_FIELD} ~ "{summary_search}"')

                # Match reporter/assignee/participants by display name or email
                clauses.extend(await self._build_user_search_clauses(clean_search))
                if safe_search.isdigit() and project_list:
                    for p in project_list:
                        clauses.append(f'key = "{p}-{safe_search}"')
                if extra_search_clauses:
                    clauses.extend(extra_search_clauses)
                jql_parts.append("(" + " OR ".join(clauses) + ")")

            def normalize_to_list(val: Optional[Union[str, List[str]]]) -> List[str]:
                if not val:
                    return []
                if isinstance(val, list):
                    return [v.strip() for v in val if v and v.strip()]
                if isinstance(val, str):
                    if "," in val:
                        return [v.strip() for v in val.split(",") if v and v.strip()]
                    return [val.strip()]
                return []

            if status:
                status_list = normalize_to_list(status)
                if status_list:
                    status_list_str = ", ".join(f'"{s}"' for s in status_list)
                    jql_parts.append(f'status IN ({status_list_str})')
            if priority:
                priority_list = normalize_to_list(priority)
                if priority_list:
                    candidates = set()
                    for p in priority_list:
                        clean_p = p.strip().title()
                        candidates.add(p)
                        candidates.add(clean_p)
                        for i in range(1, 10):
                            candidates.add(f"{i}-{p}")
                            candidates.add(f"{i}-{clean_p}")
                    candidates_list = sorted(list(candidates))
                    candidates_str = ", ".join(f'"{c}"' for c in candidates_list)
                    jql_parts.append(f'priority IN ({candidates_str})')
            if assignee:
                assignee_list = normalize_to_list(assignee)
                if assignee_list:
                    has_unassigned = any(a.lower() == "unassigned" for a in assignee_list)
                    other_assignees = [a for a in assignee_list if a.lower() != "unassigned"]
                    clauses = []
                    if has_unassigned:
                        clauses.append("assignee is EMPTY")
                    if other_assignees:
                        other_assignees_str = ", ".join(f'"{a}"' for a in other_assignees)
                        clauses.append(f"assignee IN ({other_assignees_str})")
                    if clauses:
                        jql_parts.append("(" + " OR ".join(clauses) + ")")
            if organization:
                org_list = normalize_to_list(organization)
                if org_list:
                    org_list_str = ", ".join(f'"{org}"' for org in org_list)
                    jql_parts.append(f'Organizations IN ({org_list_str})')
            if request_type:
                # Jira Service Management uses "Request Type" for request types JQL searches
                # Note: This matches by name/label.
                rt_list = normalize_to_list(request_type)
                if rt_list:
                    rt_list_str = ", ".join(f'"{rt}"' for rt in rt_list)
                    jql_parts.append(f'"Request Type" IN ({rt_list_str})')
            if product:
                # Use dynamic PRODUCT_L1_CUSTOM_FIELD (e.g. customfield_10288) for product L1 field
                prod_list = normalize_to_list(product)
                if prod_list:
                    prod_list_str = ", ".join(f'"{prod}"' for prod in prod_list)
                    jql_parts.append(f'{PRODUCT_L1_CUSTOM_FIELD} IN ({prod_list_str})')
            if product_l2:
                # Use dynamic PRODUCT_L1_CUSTOM_FIELD (e.g. customfield_10288) for product L2 child field
                prod_l2_list = normalize_to_list(product_l2)
                if prod_l2_list:
                    prod_l2_str = ", ".join(f'"{prod}"' for prod in prod_l2_list)
                    jql_parts.append(f'{PRODUCT_L1_CUSTOM_FIELD} IN ({prod_l2_str})')
            if custom_labels and CUSTOM_LABELS_CUSTOM_FIELD:
                lbl_list = normalize_to_list(custom_labels)
                if lbl_list:
                    lbl_clauses = []
                    for lbl in lbl_list:
                        safe_lbl = lbl.replace('\\', '\\\\').replace('"', '\\"')
                        lbl_clauses.append(f'{CUSTOM_LABELS_CUSTOM_FIELD} ~ "{safe_lbl}"')
                    jql_parts.append("(" + " OR ".join(lbl_clauses) + ")")
            if exclude_restricted:
                jql_parts.append(f'(labels IS EMPTY OR labels != "{RESTRICTED_LABEL}")')

            if count_only:
                jql = " AND ".join(jql_parts)
            else:
                # Whitelist of safe JQL sort fields to prevent injection
                SORTABLE_JQL_FIELDS = {
                    "key", "created", "updated", "priority", "status",
                    "assignee", "reporter", "summary", "issuetype", "casenumber",
                    "organization", "closeddate"
                }
                safe_order_by = "key"  # default
                if order_by and order_by.lower() in SORTABLE_JQL_FIELDS:
                    ob = order_by.lower()
                    if ob == "closeddate" and CASE_CLOSED_DATE_CUSTOM_FIELD:
                        safe_order_by = f'"{CASE_CLOSED_DATE_CUSTOM_FIELD}"'
                    elif ob == "casenumber" and CASE_NUMBER_CUSTOM_FIELD:
                        safe_order_by = f'"{CASE_NUMBER_CUSTOM_FIELD}"'
                    elif ob == "organization" and ORGANIZATIONS_CUSTOM_FIELD:
                        safe_order_by = f'"{ORGANIZATIONS_CUSTOM_FIELD}"'
                    else:
                        safe_order_by = ob
                safe_direction = "DESC"
                if order_direction and order_direction.upper() in ("ASC", "DESC"):
                    safe_direction = order_direction.upper()
                jql = " AND ".join(jql_parts) + f" ORDER BY {safe_order_by} {safe_direction}"
            logger.info(f"search_tickets JQL: {jql}")

            # ── POST /rest/api/3/search/jql (or approximate-count) ───────────────────
            endpoint = "/rest/api/3/search/approximate-count" if count_only else "/rest/api/3/search/jql"

            if count_only:
                body: Dict[str, Any] = {"jql": jql}
            else:
                body = {
                    "jql": jql,
                    "maxResults": max_results,
                    "fields": FIELDS,
                }
                if next_page_token:
                    body["nextPageToken"] = next_page_token

            logger.info(
                f"search_tickets POST {endpoint} "
                f"nextPageToken={'<token>' if next_page_token else None} maxResults={max_results}"
            )

            response = await self._make_request(
                method="POST",
                endpoint=endpoint,
                json_data=body,
                force_basic=use_basic
            )

            if isinstance(response, dict) and "error" in response:
                error_text = response["error"]
                status_code = response.get("status_code", 500)
                logger.error(f"Jira search error {status_code}: {error_text}")
                return {
                    "tickets": [],
                    "total": 0,
                    "isLast": True,
                    "nextPageToken": None,
                    "error": error_text,
                    "status_code": status_code,
                }

            if count_only:
                # approximate-count returns {"count": X}
                count = response.get("count", 0)
                return {"total": count}

            total = response.get("total", 0)
            issues = response.get("issues", [])
            new_token = response.get("nextPageToken")
            
            # Cursor-based pagination in Jira usually omits isLast. 
            # If there is a nextPageToken, it is NOT the last page.
            is_last = False if new_token else response.get("isLast", True)

            # Transform to our ticket format
            tickets = []
            for issue in issues:
                fields = issue.get("fields", {})
                assignee_data = fields.get("assignee")
                reporter_data = fields.get("reporter")
                status_data = fields.get("status", {})
                priority_data = fields.get("priority", {})
                issuetype_data = fields.get("issuetype", {})

                orgs_data = fields.get(ORGANIZATIONS_CUSTOM_FIELD) or fields.get("Organizations", [])
                orgs_list = []
                if isinstance(orgs_data, list):
                    for org in orgs_data:
                        if isinstance(org, dict):
                            orgs_list.append({"id": str(org.get("id", "")), "name": org.get("name", "Unknown")})
                        elif isinstance(org, str):
                            orgs_list.append({"id": "", "name": org})

                tickets.append({
                    "issueId": issue.get("id"),
                    "issueKey": issue.get("key"),
                    "projectName": fields.get("project", {}).get("name", "Unknown"),
                    "summary": fields.get("summary", ""),
                    "description": "",
                    "status": status_data.get("name", "Unknown"),
                    "priority": priority_data.get("name", "Medium"),
                    "issueType": issuetype_data.get("name", "Task"),
                    "organizations": orgs_list,
                    "createdDate": fields.get("created"),
                    "updatedDate": fields.get("updated"),
                    "closedDate": fields.get(CASE_CLOSED_DATE_CUSTOM_FIELD) if CASE_CLOSED_DATE_CUSTOM_FIELD else None,
                    "assignee": {
                        "displayName": assignee_data.get("displayName") if assignee_data else "Unassigned",
                        "emailAddress": assignee_data.get("emailAddress") if assignee_data else None,
                        "accountId": assignee_data.get("accountId") if assignee_data else None,
                    } if assignee_data else None,
                    "reporter": {
                        "displayName": reporter_data.get("displayName") if reporter_data else "Unknown",
                        "emailAddress": reporter_data.get("emailAddress") if reporter_data else None,
                        "accountId": reporter_data.get("accountId") if reporter_data else None,
                    } if reporter_data else None,
                    "productL1": (fields.get(PRODUCT_L1_CUSTOM_FIELD) or {}).get("value", "") if isinstance(fields.get(PRODUCT_L1_CUSTOM_FIELD), dict) else "",
                    "productL2": (fields.get(PRODUCT_L1_CUSTOM_FIELD) or {}).get("child", {}).get("value", "") if isinstance(fields.get(PRODUCT_L1_CUSTOM_FIELD), dict) else "",
                    "evalLicenseProduct": (fields.get(EVAL_PRODUCT_CUSTOM_FIELD) or {}).get("value", "") if isinstance(fields.get(EVAL_PRODUCT_CUSTOM_FIELD), dict) else "",
                    "trainingProduct": _extract_training_product(fields),
                    "internalPriority": (
                        fields.get(INTERNAL_PRIORITY_CUSTOM_FIELD, {}).get("value", "")
                        if isinstance(fields.get(INTERNAL_PRIORITY_CUSTOM_FIELD), dict)
                        else str(fields.get(INTERNAL_PRIORITY_CUSTOM_FIELD) or "")
                    ),
                    "requestType": (fields.get(REQUEST_TYPE_CUSTOM_FIELD) or {}).get("requestType", {}).get("name", "") if isinstance(fields.get(REQUEST_TYPE_CUSTOM_FIELD), dict) else "",
                    "requestTypeId": (fields.get(REQUEST_TYPE_CUSTOM_FIELD) or {}).get("requestType", {}).get("id", "") if isinstance(fields.get(REQUEST_TYPE_CUSTOM_FIELD), dict) else "",
                    "supportRequestType": (fields.get(SUPPORT_REQUEST_TYPE_CUSTOM_FIELD) or {}).get("value", "") if isinstance(fields.get(SUPPORT_REQUEST_TYPE_CUSTOM_FIELD), dict) else "",
                    "caseNumber": fields.get(CASE_NUMBER_CUSTOM_FIELD),
                    "labels": fields.get("labels", []),
                    "customLabels": [
                        lbl.strip()
                        for lbl in str(fields.get(CUSTOM_LABELS_CUSTOM_FIELD) or "").split(",")
                        if lbl and lbl.strip()
                    ] if CUSTOM_LABELS_CUSTOM_FIELD else [],
                    "siteId": fields.get(SITEID_CUSTOM_FIELD) if SITEID_CUSTOM_FIELD else None,
                })

            return {
                "tickets": tickets,
                "total": total,
                "isLast": is_last,
                "nextPageToken": new_token,
            }

        except Exception as e:
            logger.error(f"Error searching tickets: {str(e)}")
            return {"tickets": [], "total": 0, "isLast": True, "nextPageToken": None, "error": str(e)}

    async def get_ticket_counts(
        self,
        projects: Union[str, List[str]],
        user_email: str,
        account_type: str = "customer",
        organizations: Optional[List[str]] = None,
        account_id: Optional[str] = None,
        exclude_restricted: bool = False,
        use_basic: bool = True,
    ) -> Dict[str, int]:
        """
        Fetch approximate counts for Unassigned, Critical, and In Progress tickets.
        Applies role-based filtering for customers.
        """
        try:
            if isinstance(projects, str):
                project_list = [projects]
            else:
                project_list = list(projects)

            projects_str = ", ".join(f'"{p}"' for p in project_list)
            project_clause = f'project IN ({projects_str})'
            user_identifier = account_id if account_id else user_email

            # Base filter based on role
            base_filter = ""
            if account_type not in ("atlassian", "readonlyagent"):
                customer_clause = f'(reporter = "{user_identifier}" OR "Request participants" = "{user_identifier}")'
                if organizations:
                    org_list_str = ", ".join(f'"{org}"' for org in organizations)
                    base_filter = f'AND (Organizations IN ({org_list_str}) AND {customer_clause})'
                else:
                    base_filter = f'AND {customer_clause}'

            # Status filter to exclude closed/done tickets for all counts
            open_status_clause = 'status NOT IN ("Closed", "Done", "Resolved", "Canceled", "Cancelled", "Complete", "Completed")'

            # Only count Support Request tickets (exclude Eval and Access Request types)
            support_request_clause = '"Request Type" = "Submit a request or incident"'

            # Support standard priority candidate matching for 'Critical' (consistent with search_tickets)
            priority_val = "Critical"
            clean_priority = priority_val.strip().title()
            priority_candidates = {priority_val, clean_priority}
            for i in range(1, 10):
                priority_candidates.add(f"{i}-{priority_val}")
                priority_candidates.add(f"{i}-{clean_priority}")
            priority_candidates_list = sorted(list(priority_candidates))
            priority_candidates_str = ", ".join(f'"{c}"' for c in priority_candidates_list)
            priority_clause = f"priority IN ({priority_candidates_str})"

            categories = {
                "unassigned": f'{project_clause} AND assignee is EMPTY AND {open_status_clause} AND {support_request_clause} {base_filter}',
                "urgent": f'{project_clause} AND {priority_clause} AND {open_status_clause} AND {support_request_clause} {base_filter}',
                "in_progress": f'{project_clause} AND status = "In Progress" AND {open_status_clause} AND {support_request_clause} {base_filter}'
            }

            if exclude_restricted:
                for key in categories:
                    categories[key] += f' AND (labels IS EMPTY OR labels != "{RESTRICTED_LABEL}")'

            counts = {}
            for key, jql in categories.items():
                try:
                    endpoint = "/rest/api/3/search/approximate-count"
                    resp = await self._make_request("POST", endpoint, json_data={"jql": jql}, force_basic=use_basic)
                    counts[key] = resp.get("count", 0)
                except Exception as e:
                    logger.error(f"Error fetching count for {key}: {e}")
                    counts[key] = 0

            return counts
        except Exception as e:
            logger.error(f"Error in get_ticket_counts: {e}")
            return {"unassigned": 0, "urgent": 0, "in_progress": 0}


    async def get_ticket_by_key(self, issue_key: str) -> Optional[Dict[str, Any]]:
        """
        Get ticket by issue key

        Args:
            issue_key: Issue key (e.g., "UN-1")

        Returns:
            Ticket details or None
        """
        try:
            fields_list = [
                "summary", "status", "priority", "issuetype", "assignee", "reporter", "created", "updated", 
                "description", "comment", ORGANIZATIONS_CUSTOM_FIELD, PRODUCT_L1_CUSTOM_FIELD, 
                INTERNAL_PRIORITY_CUSTOM_FIELD, EVAL_PRODUCT_CUSTOM_FIELD, SUPPORT_REQUEST_TYPE_CUSTOM_FIELD, 
                REQUEST_TYPE_CUSTOM_FIELD, INTERNAL_CC_CUSTOM_FIELD, CASE_NUMBER_CUSTOM_FIELD
            ]
            if SITEID_CUSTOM_FIELD:
                fields_list.append(SITEID_CUSTOM_FIELD)
            if TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD:
                fields_list.append(TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD)

            response = await self._make_request(
                "GET",
                f"/rest/api/3/issue/{issue_key}",
                params={"fields": ",".join(f for f in fields_list if f)}
            )

            if "error" in response:
                logger.error(f"Error result for {issue_key}: {response['error']}")
                return None

            fields = response.get("fields", {})
            assignee_data = fields.get("assignee")
            reporter_data = fields.get("reporter")
            status_data = fields.get("status", {})
            priority_data = fields.get("priority", {})
            issuetype_data = fields.get("issuetype", {})

            # Internal CC
            raw_internal_cc = fields.get(INTERNAL_CC_CUSTOM_FIELD)
            internal_cc = []
            if isinstance(raw_internal_cc, list):
                for u in raw_internal_cc:
                    if isinstance(u, dict) and u.get("accountId"):
                        internal_cc.append({
                            "displayName": u.get("displayName"),
                            "emailAddress": u.get("emailAddress"),
                            "accountId": u.get("accountId")
                        })
            elif isinstance(raw_internal_cc, dict) and raw_internal_cc.get("accountId"):
                internal_cc.append({
                    "displayName": raw_internal_cc.get("displayName"),
                    "emailAddress": raw_internal_cc.get("emailAddress"),
                    "accountId": raw_internal_cc.get("accountId")
                })

            return {
                "issueId": response.get("id"),
                "issueKey": response.get("key"),
                "summary": fields.get("summary", ""),
                "description": fields.get("description", ""),
                "status": status_data.get("name", "Unknown"),
                "priority": priority_data.get("name", "Medium"),
                "issueType": issuetype_data.get("name", "Task"),
                "createdDate": fields.get("created"),
                "updatedDate": fields.get("updated"),
                "organizations": [
                    {"id": str(o.get("id", "")), "name": o.get("name", "Unknown")} if isinstance(o, dict) else {"id": "", "name": str(o)}
                    for o in (fields.get(ORGANIZATIONS_CUSTOM_FIELD) or fields.get("Organizations", []))
                ] if isinstance(fields.get(ORGANIZATIONS_CUSTOM_FIELD) or fields.get("Organizations"), list) else [],
                "assignee": {
                    "displayName": assignee_data.get("displayName") if assignee_data else "Unassigned",
                    "emailAddress": assignee_data.get("emailAddress") if assignee_data else None
                } if assignee_data else None,
                "reporter": {
                    "displayName": reporter_data.get("displayName") if reporter_data else "Unknown",
                    "emailAddress": reporter_data.get("emailAddress") if reporter_data else None,
                    "accountId": reporter_data.get("accountId") if reporter_data else None,
                } if reporter_data else None,
                "comments": fields.get("comment", {}).get("comments", []),
                "productL1": (fields.get(PRODUCT_L1_CUSTOM_FIELD) or {}).get("value", "") if isinstance(fields.get(PRODUCT_L1_CUSTOM_FIELD), dict) else "",
                "productL2": (fields.get(PRODUCT_L1_CUSTOM_FIELD) or {}).get("child", {}).get("value", "") if isinstance(fields.get(PRODUCT_L1_CUSTOM_FIELD), dict) else "",
                "internalPriority": (fields.get(INTERNAL_PRIORITY_CUSTOM_FIELD).get("value", "") if isinstance(fields.get(INTERNAL_PRIORITY_CUSTOM_FIELD), dict) else str(fields.get(INTERNAL_PRIORITY_CUSTOM_FIELD) or "")),
                "evalLicenseProduct": (fields.get(EVAL_PRODUCT_CUSTOM_FIELD) or {}).get("value", "") if isinstance(fields.get(EVAL_PRODUCT_CUSTOM_FIELD), dict) else "",
                "trainingProduct": _extract_training_product(fields),
                "supportRequestType": (fields.get(SUPPORT_REQUEST_TYPE_CUSTOM_FIELD) or {}).get("value", "") if isinstance(fields.get(SUPPORT_REQUEST_TYPE_CUSTOM_FIELD), dict) else "",
                "requestType": (fields.get(REQUEST_TYPE_CUSTOM_FIELD) or {}).get("requestType", {}).get("name", "") if isinstance(fields.get(REQUEST_TYPE_CUSTOM_FIELD), dict) else "",
                "requestTypeId": (fields.get(REQUEST_TYPE_CUSTOM_FIELD) or {}).get("requestType", {}).get("id", "") if isinstance(fields.get(REQUEST_TYPE_CUSTOM_FIELD), dict) else "",
                "internalCc": internal_cc,
                "caseNumber": fields.get(CASE_NUMBER_CUSTOM_FIELD),
                "siteId": fields.get(SITEID_CUSTOM_FIELD) if SITEID_CUSTOM_FIELD else None
            }

        except Exception as e:
            logger.error(f"Error fetching ticket {issue_key}: {str(e)}")
            return None

    @staticmethod
    def extract_status_transitions(changelog: Any) -> List[Dict[str, Any]]:
        """
        Extract only status transition records from a raw Jira changelog,
        omitting all internal IDs, sensitive fields, and unrelated edit events.
        Returned transitions are sorted in chronological order (oldest first).
        """
        if not changelog:
            return []
        histories = (
            changelog.get("histories", [])
            if isinstance(changelog, dict)
            else changelog
            if isinstance(changelog, list)
            else []
        )
        transitions: List[Dict[str, Any]] = []
        for entry in histories:
            if not isinstance(entry, dict):
                continue
            created = entry.get("created")
            items = entry.get("items", [])
            if not isinstance(items, list):
                continue
            for item in items:
                if isinstance(item, dict) and item.get("field") == "status":
                    from_status = item.get("fromString") or item.get("from") or ""
                    to_status = item.get("toString") or item.get("to") or ""
                    transitions.append({
                        "fromStatus": from_status,
                        "toStatus": to_status,
                        "timestamp": created,
                    })
        transitions.sort(key=lambda x: str(x.get("timestamp") or ""))
        return transitions

    async def get_issue_activities(self, issue_key: str) -> Dict[str, Any]:
        """
        Fetch the activities (changelog) for a specific JIRA issue with pagination support.
        """
        try:
            logger.info(f"Fetching activities for issue: {issue_key}")
            response = await self._make_request(
                "GET",
                f"/rest/api/3/issue/{issue_key}",
                params={"expand": "changelog", "fields": "summary"}
            )
            
            if "error" in response:
                return {"success": False, "error": response["error"], "status_code": response.get("status_code", 500)}
                
            changelog = response.get("changelog", {})
            histories = changelog.get("histories", []) if isinstance(changelog, dict) else []
            total = changelog.get("total", len(histories)) if isinstance(changelog, dict) else len(histories)

            # Paginate through /changelog if Jira returned partial histories
            start_at = len(histories)
            while start_at < total:
                page_resp = await self._make_request(
                    "GET",
                    f"/rest/api/3/issue/{issue_key}/changelog",
                    params={"startAt": start_at, "maxResults": 100}
                )
                if isinstance(page_resp, dict):
                    page_values = page_resp.get("values") or page_resp.get("histories") or []
                    if not page_values:
                        break
                    histories.extend(page_values)
                    start_at += len(page_values)
                else:
                    break

            if isinstance(changelog, dict):
                changelog["histories"] = histories

            return {
                "success": True,
                "data": changelog,
                "statusHistory": self.extract_status_transitions(changelog),
            }
        except Exception as e:
            logger.error(f"Error in get_issue_activities: {str(e)}")
            return {"success": False, "error": str(e), "status_code": 500}

    async def get_ticket_full_details(self, issue_key: str) -> Optional[Dict[str, Any]]:
        """
        Get comprehensive ticket details from Jira Core and Service Desk APIs
        """
        try:
            from config.settings import settings
            # 1. Core Fields via JQL Search (stable standard)
            fields_list = [
                "summary", "description", "status", "priority", "project", "reporter", "assignee", 
                "labels", "created", "updated", "resolutiondate", "attachment", "issuelinks", "comment",
                ORGANIZATIONS_CUSTOM_FIELD, PRODUCT_L1_CUSTOM_FIELD, INTERNAL_PRIORITY_CUSTOM_FIELD,
                REQUEST_TYPE_CUSTOM_FIELD, SUPPORT_REQUEST_TYPE_CUSTOM_FIELD, EVAL_PRODUCT_CUSTOM_FIELD,
                INTERNAL_CC_CUSTOM_FIELD, CASE_NUMBER_CUSTOM_FIELD, EMAIL_LIST_CUSTOM_FIELD
            ]
            if SITEID_CUSTOM_FIELD:
                fields_list.append(SITEID_CUSTOM_FIELD)
            if TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD:
                fields_list.append(TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD)
            if CUSTOM_LABELS_CUSTOM_FIELD:
                fields_list.append(CUSTOM_LABELS_CUSTOM_FIELD)
            if CASE_CLOSED_DATE_CUSTOM_FIELD:
                fields_list.append(CASE_CLOSED_DATE_CUSTOM_FIELD)
            if TRACKING_NUMBER_CUSTOM_FIELD:
                fields_list.append(TRACKING_NUMBER_CUSTOM_FIELD)
            if GF_EVAL_PRODUCT_CUSTOM_FIELD:
                fields_list.append(GF_EVAL_PRODUCT_CUSTOM_FIELD)
            if HOST_ID_CUSTOM_FIELD:
                fields_list.append(HOST_ID_CUSTOM_FIELD)
            if LICENSE_TYPE_CUSTOM_FIELD:
                fields_list.append(LICENSE_TYPE_CUSTOM_FIELD)
            if DURATION_CUSTOM_FIELD:
                fields_list.append(DURATION_CUSTOM_FIELD)
            if EVAL_DURATION_CUSTOM_FIELD:
                fields_list.append(EVAL_DURATION_CUSTOM_FIELD)
            if settings.JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD:
                fields_list.append(settings.JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD)
            

            core_params = {
                "jql": f'key = "{issue_key}"',
                "fields": ",".join(f for f in fields_list if f),
                "expand": "names,changelog"
            }
            
            # 2. Participants via Service Desk API
            # 3. Direct Property fetch for S3 attachments (bypass indexing delay)
            
            core_task = self._make_request("GET", "/rest/api/3/search/jql", params=core_params)
            participants_task = self._make_request("GET", f"/rest/servicedeskapi/request/{issue_key}/participant")
            s3_prop_task = self._make_request("GET", f"/rest/api/3/issue/{issue_key}/properties/s3_attachments")
            
            responses = await asyncio.gather(core_task, participants_task, s3_prop_task, return_exceptions=True)
            
            for i, r in enumerate(responses):
                if isinstance(r, HTTPException):
                    if i == 2 and r.status_code == 404:
                        # A 404 for the s3_attachments property just means no S3 attachments exist yet; ignore it.
                        continue
                    raise r
            
            core_resp = responses[0] if not isinstance(responses[0], Exception) else {"error": str(responses[0])}
            participants_resp = responses[1] if not isinstance(responses[1], Exception) else {"error": str(responses[1])}
            s3_prop_resp = responses[2] if not isinstance(responses[2], Exception) else {"error": str(responses[2])}
            
            if "error" in core_resp:
                logger.error(f"Search failed for {issue_key}: {core_resp['error']}")
                return None
            
            issues = core_resp.get("issues", [])
            if not issues:
                logger.warning(f"No ticket found for key: {issue_key}")
                return None
            
            issue = issues[0]
            fields = issue.get("fields", {})
            
            # 🔹 Store S3 properties in a dedicated field to avoid JQL indexing delay
            s3_metadata = []
            if isinstance(s3_prop_resp, dict) and "value" in s3_prop_resp:
                s3_metadata = s3_prop_resp["value"] if isinstance(s3_prop_resp["value"], list) else []

            # Check if this is an eval or GF eval request — both have ProForma forms
            request_type_id = str((fields.get(REQUEST_TYPE_CUSTOM_FIELD) or {}).get("requestType", {}).get("id", ""))
            is_eval = request_type_id == str(settings.JIRA_EVAL_REQUEST_TYPE_ID)
            is_gf_eval = request_type_id == str(settings.JIRA_GF_EVAL_REQUEST_TYPE_ID)
            training_req_id = getattr(settings, "JIRA_TRAINING_REQUEST_TYPE_ID", None)
            is_training = bool(training_req_id and request_type_id == str(training_req_id))

            forms_data = None
            if is_eval or is_gf_eval or is_training:
                forms_data = await self.get_jsm_forms_data(issue_key)

            # Log properties for debugging
            logger.info(f"DEBUG: Properties for {issue_key}: {issue.get('properties')}")

            logger.debug(f"Available fields for {issue_key}: {list(fields.keys())}")
            
            # Extract Core Fields
            summary = fields.get("summary", "")
            description = fields.get("description", "")
            status_obj = fields.get("status") or {}
            status = status_obj.get("name", "Unknown") if isinstance(status_obj, dict) else str(status_obj or "Unknown")
            status_category_obj = status_obj.get("statusCategory") or {} if isinstance(status_obj, dict) else {}
            status_category = status_category_obj.get("name") if isinstance(status_category_obj, dict) else None
            status_category_key = status_category_obj.get("key") if isinstance(status_category_obj, dict) else None
            priority = (fields.get("priority") or {}).get("name", "Medium")
            priority_id = (fields.get("priority") or {}).get("id")
            project = (fields.get("project") or {}).get("name", "Unknown")
            reporter_data = fields.get("reporter") or {}
            reporter_account_id = reporter_data.get("accountId") if isinstance(reporter_data, dict) else None
            reporter_email = await self.resolve_user_email(reporter_data)
            logger.info(
                f"[EMAIL_RESOLVE] Reporter accountId={reporter_account_id}, final email={reporter_email}"
            )
            # Prefer email for reporter display (fallback to displayName when email is hidden)
            reporter = reporter_email or (reporter_data.get("displayName") or "Unknown" if isinstance(reporter_data, dict) else str(reporter_data or "Unknown"))

            assignee_data = fields.get("assignee") or {}
            assignee = (assignee_data.get("displayName") or "Unassigned") if isinstance(assignee_data, dict) else str(assignee_data or "Unassigned")
            assignee_account_id = assignee_data.get("accountId") if isinstance(assignee_data, dict) else None
            assignee_email = await self.resolve_user_email(assignee_data) if assignee_account_id else None
            logger.info(
                f"[EMAIL_RESOLVE] Assignee accountId={assignee_account_id}, final email={assignee_email}"
            )
            labels = fields.get("labels", [])
            created = fields.get("created", "")
            
            # Product L1/L2
            product_data = fields.get(PRODUCT_L1_CUSTOM_FIELD) or {}
            product_l1 = product_data.get("value", "") if isinstance(product_data, dict) else ""
            product_l2 = product_data.get("child", {}).get("value", "") if isinstance(product_data, dict) else ""
            product_l1_id = product_data.get("id", "") if isinstance(product_data, dict) else ""
            product_l2_id = ( product_data.get("child", {}).get("id", "") if isinstance(product_data, dict)
            else ""
             )
            
            # Eval License Product
            eval_product_data = fields.get(EVAL_PRODUCT_CUSTOM_FIELD) or {}
            eval_license_product = eval_product_data.get("value", "") if isinstance(eval_product_data, dict) else ""
            
            # Internal Priority
            internal_priority_raw = fields.get(INTERNAL_PRIORITY_CUSTOM_FIELD)
            
            # Debug: Log all custom fields to find which one is 'Internal Priority'
            custom_fields_with_data = {k: v for k, v in fields.items() if k.startswith("customfield_") and v}
            logger.debug(f"Issue {issue_key} - Custom fields with data: {custom_fields_with_data}")
            logger.debug(f"Issue {issue_key} - Raw {INTERNAL_PRIORITY_CUSTOM_FIELD}: {internal_priority_raw}")

            if isinstance(internal_priority_raw, dict):
                internal_priority = internal_priority_raw.get("value") or internal_priority_raw.get("id") or ""
                internal_priority_id = internal_priority_raw.get("id")
            elif isinstance(internal_priority_raw, list) and len(internal_priority_raw) > 0:
                # Handle list/cascading if it's formatted as a list
                node = internal_priority_raw[0]
                internal_priority = node.get("value") or node.get("id") or str(node) if isinstance(node, dict) else str(node)
                internal_priority_id = node.get("id") if isinstance(node, dict) else None
            else:
                internal_priority = str(internal_priority_raw or "")
                internal_priority_id = None
            
            logger.debug(f"Extracted internalPriority for {issue_key}: {internal_priority}")
            updated = fields.get("updated", "")
            resolved = fields.get("resolutiondate", "")
            
            # Attachments with Media IDs (UUIDs) required for ADF resolution
            attachment_tasks = []
            for a in fields.get("attachment", []):
                attachment_tasks.append(self.get_media_id_from_attachment(a.get("id")))
            
            media_ids = await asyncio.gather(*attachment_tasks)
            
            attachments = []
            for i, a in enumerate(fields.get("attachment", [])):
                attachments.append({
                    "id": a.get("id"),
                    "mediaId": media_ids[i], # The hidden UUID
                    "filename": a.get("filename"),
                    "content": a.get("content"),
                    "size": a.get("size"),
                    "mimeType": a.get("mimeType"),
                    "created": a.get("created"),
                    "author": a.get("author")
                })
            
            # 2. Now fetch comments passing the already resolved attachments
            # This avoids an extra fetch and reuse resolved Media IDs from cache
            comments = await self.get_issue_comments(issue_key, attachments=attachments)
            
            # Linked Tickets
            linked_tickets = []
            for link in fields.get("issuelinks", []):
                if not is_relates_link(link):
                    continue
                if "outwardIssue" in link:
                    target_key = link["outwardIssue"].get("key")
                    linked_tickets.append({
                        "key": target_key,
                        "type": link["type"].get("outward"),
                        "status": link["outwardIssue"].get("fields", {}).get("status", {}).get("name")
                    })
                elif "inwardIssue" in link:
                    target_key = link["inwardIssue"].get("key")
                    linked_tickets.append({
                        "key": target_key,
                        "type": link["type"].get("inward"),
                        "status": link["inwardIssue"].get("fields", {}).get("status", {}).get("name")
                    })
            
            # Comments are already fetched from the dedicated endpoint above
            
            # Watchers (Participants)
            watchers = []
            if "values" in participants_resp:
                p_items = [p for p in participants_resp.get("values", []) if isinstance(p, dict)]
                watcher_coros = [self.resolve_user_email(p) for p in p_items]
                resolved_emails = await asyncio.gather(*watcher_coros)

                for p, email in zip(p_items, resolved_emails):
                    logger.info(
                        f"[EMAIL_RESOLVE] Watcher final: accountId={p.get('accountId')}, email={email}"
                    )
                    watchers.append({
                        "displayName": p.get("displayName"),
                        "emailAddress": email,
                        "accountId": p.get("accountId")
                    })
            
            # Internal CC
            raw_internal_cc = fields.get(INTERNAL_CC_CUSTOM_FIELD)
            internal_cc = []
            if isinstance(raw_internal_cc, list):
                cc_items = [u for u in raw_internal_cc if isinstance(u, dict)]
                cc_coros = [self.resolve_user_email(u) for u in cc_items]
                resolved_cc_emails = await asyncio.gather(*cc_coros)

                for u, email in zip(cc_items, resolved_cc_emails):
                    logger.info(
                        f"[EMAIL_RESOLVE] Internal CC final: accountId={u.get('accountId')}, email={email}"
                    )
                    internal_cc.append({
                        "displayName": u.get("displayName"),
                        "emailAddress": email,
                        "accountId": u.get("accountId")
                    })

            elif isinstance(raw_internal_cc, dict) and raw_internal_cc.get("accountId"):
                email = await self.resolve_user_email(raw_internal_cc)
                logger.info(
                    f"[EMAIL_RESOLVE] Internal CC final: accountId={raw_internal_cc.get('accountId')}, email={email}"
                )
                internal_cc.append({
                    "displayName": raw_internal_cc.get("displayName"),
                    "emailAddress": email,
                    "accountId": raw_internal_cc.get("accountId")
                })
            
            # Ensure complete changelog history for accurate lifecycle stage transitions
            changelog_obj = issue.get("changelog") or {}
            histories = changelog_obj.get("histories", []) if isinstance(changelog_obj, dict) else []
            total_changelogs = changelog_obj.get("total", len(histories)) if isinstance(changelog_obj, dict) else len(histories)
            start_at = len(histories)
            while start_at < total_changelogs:
                page_resp = await self._make_request(
                    "GET",
                    f"/rest/api/3/issue/{issue_key}/changelog",
                    params={"startAt": start_at, "maxResults": 100}
                )
                if isinstance(page_resp, dict):
                    page_values = page_resp.get("values") or page_resp.get("histories") or []
                    if not page_values:
                        break
                    histories.extend(page_values)
                    start_at += len(page_values)
                else:
                    break
            if isinstance(changelog_obj, dict):
                changelog_obj["histories"] = histories

            result = {
                "id": issue.get("id"),
                "key": issue_key,
                "summary": summary,
                "description": description,
                "status": status,
                "statusCategory": status_category,
                "statusCategoryKey": status_category_key,
                "priority": priority,
                "priorityId": priority_id,
                "project": project,
                "reporter": reporter,
                "reporterEmail": reporter_email,
                "reporterAccountId": reporter_account_id,
                "assignee": assignee,
                "assigneeAccountId": assignee_account_id,
                "assigneeEmail": assignee_email,
                "labels": labels,
                "created": created,
                "updatedDate": updated,
                "resolvedDate": resolved,
                "closedDate": fields.get(CASE_CLOSED_DATE_CUSTOM_FIELD) if CASE_CLOSED_DATE_CUSTOM_FIELD else None,
                "watchers": watchers,
                "attachments": attachments,
                "linkedTickets": linked_tickets,
                "comments": comments,
                "productL1": product_l1,
                "productL2": product_l2,
                "productL1Id": product_l1_id,
                "productL2Id": product_l2_id,
                "evalLicenseProduct": eval_license_product,
                "trainingProduct": _extract_training_product(fields),
                "internalPriority": internal_priority,
                "internalPriorityId": internal_priority_id,
                "timeToFirstResponse": (
                    fields.get(settings.JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD)
                    if settings.JIRA_TIME_TO_FIRST_RESPONSE_CUSTOM_FIELD
                    else None
                ),
                "internalCc": internal_cc,
                "caseNumber": fields.get(CASE_NUMBER_CUSTOM_FIELD),
                "siteId": fields.get(SITEID_CUSTOM_FIELD) if SITEID_CUSTOM_FIELD else None,
                "customLabels": [
                    lbl.strip()
                    for lbl in str(fields.get(CUSTOM_LABELS_CUSTOM_FIELD) or "").split(",")
                    if lbl and lbl.strip()
                ] if CUSTOM_LABELS_CUSTOM_FIELD else [],
                "trackingNumber": (
                    (str(fields.get(TRACKING_NUMBER_CUSTOM_FIELD) or "").strip() or None)
                    if TRACKING_NUMBER_CUSTOM_FIELD else None
                ),
                "hostId": fields.get(HOST_ID_CUSTOM_FIELD) if HOST_ID_CUSTOM_FIELD else None,
                "licenseType": (fields.get(LICENSE_TYPE_CUSTOM_FIELD) or {}).get("value", "") if isinstance(fields.get(LICENSE_TYPE_CUSTOM_FIELD), dict) else fields.get(LICENSE_TYPE_CUSTOM_FIELD),
                "duration": fields.get(EVAL_DURATION_CUSTOM_FIELD) or fields.get(DURATION_CUSTOM_FIELD),
                "gfEvalProduct": [p.get("value", p) if isinstance(p, dict) else p for p in (fields.get(GF_EVAL_PRODUCT_CUSTOM_FIELD) or [])] if isinstance(fields.get(GF_EVAL_PRODUCT_CUSTOM_FIELD), list) else fields.get(GF_EVAL_PRODUCT_CUSTOM_FIELD),

                "organizations": [
                    {"id": str(o.get("id", "")), "name": o.get("name", "Unknown")} if isinstance(o, dict) else {"id": "", "name": str(o)}
                    for o in (fields.get(ORGANIZATIONS_CUSTOM_FIELD) or fields.get("Organizations", []))
                ] if isinstance(fields.get(ORGANIZATIONS_CUSTOM_FIELD) or fields.get("Organizations"), list) else [],
                "requestType": (fields.get(REQUEST_TYPE_CUSTOM_FIELD) or {}).get("requestType", {}).get("name", "") if isinstance(fields.get(REQUEST_TYPE_CUSTOM_FIELD), dict) else "",
                "requestTypeId": (fields.get(REQUEST_TYPE_CUSTOM_FIELD) or {}).get("requestType", {}).get("id", "") if isinstance(fields.get(REQUEST_TYPE_CUSTOM_FIELD), dict) else "",
                "supportRequestType": (fields.get(SUPPORT_REQUEST_TYPE_CUSTOM_FIELD) or {}).get("value", "") if isinstance(fields.get(SUPPORT_REQUEST_TYPE_CUSTOM_FIELD), dict) else "",
                "properties": {
                    **(
                        issue.get("properties", {}) if isinstance(issue.get("properties"), dict)
                        else {p.get("key"): p.get("value") for p in (issue.get("properties") or []) if isinstance(p, dict) and p.get("key")}
                    ),
                    "s3_attachments": s3_metadata
                },
                "emailList": self._parse_email_list_field(fields.get(EMAIL_LIST_CUSTOM_FIELD)),
                "statusHistory": self.extract_status_transitions(changelog_obj)
            }
            
            if forms_data:
                result["formData"] = forms_data

            return result
            
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error fetching full details for ticket {issue_key}: {str(e)}")
            logger.error(traceback.format_exc())
            return None

    def _parse_email_list_field(self, email_list_value: Any) -> List[str]:
        """
        Parse email list field from Jira into a consistent array format.
        Handles both comma-separated strings and already-parsed arrays.
        """
        if not email_list_value:
            return []

        # If already an array, return as-is
        if isinstance(email_list_value, list):
            return email_list_value

        # If string, parse comma-separated values
        if isinstance(email_list_value, str):
            return [e.strip().lower() for e in email_list_value.split(",") if e and e.strip()]

        # Unexpected format, return empty array
        logger.warning(f"Unexpected email_list format: {type(email_list_value)}")
        return []

    async def get_assignable_users(self, project_key: str) -> List[Dict[str, Any]]:
        """
        Get users who can be assigned issues in a particular project.
        Useful for listing agents for a service desk.
        Paginates using startAt and maxResults to fetch all records beyond the default limit of 50.
        """
        try:
            endpoint = "/rest/api/3/user/assignable/search"
            all_users = []
            start_at = 0
            max_results = 50  # Page size for pagination
            
            while True:
                params = {
                    "project": project_key,
                    "startAt": start_at,
                    "maxResults": max_results
                }
                logger.info(f"Fetching assignable users for project: {project_key} (startAt={start_at}, maxResults={max_results})")
                
                response = await self._make_request("GET", endpoint, params=params)
                
                if "error" in response:
                    logger.error(f"Error fetching assignable users at startAt={start_at}: {response['error']}")
                    if all_users:
                        return all_users
                    return []
                
                if not isinstance(response, list):
                    logger.error(f"Unexpected response format for assignable users: {response}")
                    break
                
                all_users.extend(response)
                
                # If we received fewer records than requested, we have reached the last page
                if len(response) < max_results:
                    break
                    
                start_at += len(response)
                
            return all_users
            
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error in get_assignable_users: {str(e)}")
            return []

    async def get_ticket_resolution_context(self, issue_key: str) -> Dict[str, Any]:
        """
        Lightweight companion to get_ticket_full_details for the standalone comments
        endpoint: just the organization ids and the people on the ticket (reporter,
        assignee, participants, internal CC), in the record shape used to backfill
        legacy comment author emails. Never raises; on failure returns an empty context.
        """
        empty: Dict[str, Any] = {"organizationIds": [], "records": []}
        try:
            fields_list = ["reporter", "assignee", ORGANIZATIONS_CUSTOM_FIELD, INTERNAL_CC_CUSTOM_FIELD]
            issue_task = self._make_request(
                "GET",
                f"/rest/api/3/issue/{issue_key}",
                params={"fields": ",".join(f for f in fields_list if f)},
            )
            participants_task = self._make_request(
                "GET", f"/rest/servicedeskapi/request/{issue_key}/participant"
            )
            issue_resp, participants_resp = await asyncio.gather(
                issue_task, participants_task, return_exceptions=True
            )

            records: List[Dict[str, Any]] = []
            organization_ids: List[str] = []

            if isinstance(issue_resp, dict) and "error" not in issue_resp:
                fields = issue_resp.get("fields") or {}
                for person_field in ("reporter", "assignee"):
                    person = fields.get(person_field)
                    if isinstance(person, dict):
                        records.append(person)
                raw_internal_cc = fields.get(INTERNAL_CC_CUSTOM_FIELD) if INTERNAL_CC_CUSTOM_FIELD else None
                if isinstance(raw_internal_cc, dict):
                    raw_internal_cc = [raw_internal_cc]
                if isinstance(raw_internal_cc, list):
                    records.extend(u for u in raw_internal_cc if isinstance(u, dict))
                raw_orgs = (fields.get(ORGANIZATIONS_CUSTOM_FIELD) if ORGANIZATIONS_CUSTOM_FIELD else None) or fields.get("Organizations")
                if isinstance(raw_orgs, list):
                    organization_ids = [str(o.get("id")) for o in raw_orgs if isinstance(o, dict) and o.get("id")]
            else:
                logger.warning(f"Resolution context: issue fetch failed for {issue_key}: {issue_resp}")

            if isinstance(participants_resp, dict) and "error" not in participants_resp:
                records.extend(p for p in participants_resp.get("values", []) if isinstance(p, dict))
            else:
                logger.warning(f"Resolution context: participants fetch failed for {issue_key}: {participants_resp}")

            return {"organizationIds": organization_ids, "records": records}
        except Exception as e:
            logger.error(f"Error in get_ticket_resolution_context for {issue_key}: {str(e)}")
            return empty

    async def get_issue_comments(self, issue_key: str, attachments: Optional[List[Dict[str, Any]]] = None) -> List[Dict[str, Any]]:
        """
        Fetch all comments for a ticket using the dedicated endpoint and resolve Media IDs.
        """
        try:
            # 1. Fetch first page of comments with properties expansion for visibility detection
            start_at = 0
            max_results = 100
            
            first_comments_task = self._make_request(
                "GET",
                f"/rest/api/3/issue/{issue_key}/comment",
                params={
                    "expand": "properties",
                    "startAt": start_at,
                    "maxResults": max_results
                },
                force_basic=True
            )
            
            # 2. Handle attachments info to build the Map
            if attachments is None:
                # Fetch ONLY the attachment field to avoid recursion with get_ticket_full_details
                issue_info_task = self._make_request(
                    "GET",
                    f"/rest/api/3/issue/{issue_key}",
                    params={"fields": "attachment"}
                )
                
                comments_resp, issue_info = await asyncio.gather(first_comments_task, issue_info_task)
                
                if "fields" in issue_info:
                    attachments = issue_info.get("fields", {}).get("attachment", [])
                else:
                    attachments = issue_info.get("attachments", [])
            else:
                comments_resp = await first_comments_task
            
            if isinstance(comments_resp, dict) and "error" in comments_resp:
                logger.error(f"Failed to fetch comments for {issue_key}: {comments_resp.get('error')}")
                return []
            
            raw_comments = comments_resp.get("comments", [])
            total_comments = comments_resp.get("total", 0)
            
            # 3. Paginate to fetch remaining comments if total exceeds max_results
            start_at = len(raw_comments)
            while len(raw_comments) < total_comments:
                logger.info(f"Fetching paginated comments for {issue_key} at {start_at} out of {total_comments}")
                next_resp = await self._make_request(
                    "GET",
                    f"/rest/api/3/issue/{issue_key}/comment",
                    params={
                        "expand": "properties",
                        "startAt": start_at,
                        "maxResults": max_results
                    },
                    force_basic=True
                )
                if isinstance(next_resp, dict) and "error" in next_resp:
                    logger.error(f"Failed to fetch paginated comments for {issue_key} at {start_at}: {next_resp.get('error')}")
                    break
                comments_list = next_resp.get("comments", [])
                if not comments_list:
                    break
                raw_comments.extend(comments_list)
                start_at += len(comments_list)
            
            # Build resolution map: UUID -> Numeric ID
            uuid_map = {}
            
            if attachments:
                # Resolve UUIDs for each attachment concurrently
                # Note: Using get_media_id_from_attachment which exists in this class
                res_tasks = []
                for att in attachments:
                    att_id = str(att.get("id"))
                    # If the attachment dict already has mediaId, we can use it or cache it
                    if att.get("mediaId"):
                        JiraClient._media_id_cache[att_id] = att.get("mediaId")
                        res_tasks.append(asyncio.sleep(0, result=att.get("mediaId"))) # Dummy task
                    else:
                        res_tasks.append(self.get_media_id_from_attachment(att_id))
                
                uuids = await asyncio.gather(*res_tasks)
                
                for att, uuid in zip(attachments, uuids):
                    if uuid:
                        uuid_map[uuid] = str(att.get("id"))
            
            def resolve_adf_ids(node):
                """Recursively resolve UUIDs in ADF structure"""
                if not isinstance(node, dict):
                    return
                
                # If this is a media node, check the ID
                if node.get("type") == "media" and "attrs" in node:
                    curr_id = node["attrs"].get("id")
                    if curr_id in uuid_map:
                        # Replace UUID with Numeric ID so frontend can find it
                        node["attrs"]["id"] = uuid_map[curr_id]
                
                # Recurse into content
                if "content" in node and isinstance(node["content"], list):
                    for child in node["content"]:
                        resolve_adf_ids(child)

            # Build a set of media IDs referenced in this comment's ADF
            referenced_ids = set()
            def extract_media_ids(node):
                if isinstance(node, dict):
                    if node.get("type") == "media" and "attrs" in node:
                        m_id = node["attrs"].get("id")
                        if m_id:
                            referenced_ids.add(str(m_id).lower())
                    for key, val in node.items():
                        extract_media_ids(val)
                elif isinstance(node, list):
                    for item in node:
                        extract_media_ids(item)

            # Process all comments
            processed_comments = []
            for c in raw_comments:
                body = c.get("body", {})
                comment_attachments = []
                if body:
                    resolve_adf_ids(body)
                    referenced_ids.clear()
                    extract_media_ids(body)
                    # Find attachments matching these IDs
                    if attachments:
                        for att in attachments:
                            att_id = str(att.get("id")).lower()
                            att_media_id = str(att.get("mediaId") or '').lower()
                            if att_id in referenced_ids or att_media_id in referenced_ids:
                                comment_attachments.append(att)
                    
                # Detect if internal: Check jsmPublic field OR sd.public.comment property
                is_internal = not c.get("jsmPublic", True)
                
                # Fallback to properties if jsmPublic is missing
                if "properties" in c:
                    for p in c["properties"]:
                        if p.get("key") == "sd.public.comment":
                            val = p.get("value", {})
                            if isinstance(val, dict) and "internal" in val:
                                is_internal = val["internal"]
                                break

                created = c.get("created")
                updated = c.get("updated")
                # Jira bumps `updated` on edit; treat any difference from `created` as edited.
                edited = bool(created and updated and created != updated)

                # Imported historical comments: surface the original time as `created` and
                # drop the '#Author;timestamp#' marker paragraph so it isn't rendered.
                imported = extract_imported_comment_metadata(c)
                if imported:
                    if imported["created"]:
                        created = imported["created"]
                    if isinstance(body, dict) and isinstance(body.get("content"), list) and body["content"]:
                        body = {**body, "content": body["content"][1:]}

                processed = {
                    "id": c.get("id"),
                    "author": resolve_starling_comment_author_display(c),
                    "authorEmail": resolve_starling_comment_author_email(c),
                    "body": body,
                    "created": created,
                    "updated": updated,
                    "edited": edited,
                    "isInternal": is_internal,
                    "attachments": comment_attachments
                }
                if imported:
                    processed["importedCreated"] = imported["createdRaw"]
                processed_comments.append(processed)
            
            return processed_comments

        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Exception fetching comments for {issue_key}: {str(e)}")
            logger.error(traceback.format_exc())
            return []

    async def get_service_desk_organizations(self, service_desk_id: str) -> Dict[str, Any]:
        """
        Get organizations associated with a Service Desk
        
        Args:
            service_desk_id: ID of the service desk
            
        Returns:
            Dictionary containing organizations list
        """
        try:
            endpoint = f"/rest/servicedeskapi/servicedesk/{service_desk_id}/organization"
            logger.info(f"Fetching organizations for service desk: {service_desk_id}")
            
            all_values = []
            start = 0
            limit = 50
            
            while True:
                params = {"start": start, "limit": limit}
                response = await self._make_request("GET", endpoint, params=params)
                
                if "error" in response:
                    logger.error(f"Error fetching organizations at start={start}: {response['error']}")
                    if all_values:
                        return {"values": all_values, "error": response["error"]}
                    return {"values": [], "error": response["error"]}
                
                values = response.get("values", [])
                all_values.extend(values)
                
                is_last_page = response.get("isLastPage", True)
                if is_last_page or not values:
                    break
                
                start += len(values)
            
            return {"values": all_values}
            
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error in get_service_desk_organizations: {str(e)}")
            return {"values": [], "error": str(e)}

    async def get_all_organizations(self, start: int = 0, limit: int = 50) -> Dict[str, Any]:
        """
        Get all organizations globally for the JIRA site.
        
        Args:
            start: Pagination start index
            limit: Pagination limit
            
        Returns:
            Dictionary containing organizations list
        """
        try:
            endpoint = "/rest/servicedeskapi/organization"
            params = {"start": start, "limit": limit}
            logger.info(f"Fetching all organizations (start={start}, limit={limit})")
            
            response = await self._make_request("GET", endpoint, params=params)
            
            if "error" in response:
                logger.error(f"Error fetching all organizations: {response['error']}")
                return {"values": [], "error": response["error"]}
                
            return response
            
        except Exception as e:
            logger.error(f"Error in get_all_organizations: {str(e)}")
            return {"values": [], "error": str(e)}

    async def get_organization_users(self, organization_id: str) -> Dict[str, Any]:
        """
        Get users associated with an organization.
        
        Args:
            organization_id: ID of the organization
            
        Returns:
            Dictionary containing users list
        """
        try:
            endpoint = f"/rest/servicedeskapi/organization/{organization_id}/user"
            logger.info(f"Fetching users for organization: {organization_id}")
            
            all_values = []
            start = 0
            limit = 50
            
            while True:
                params = {"start": start, "limit": limit}
                response = await self._make_request("GET", endpoint, params=params)
                
                if "error" in response:
                    logger.error(f"Error fetching organization users at start={start}: {response['error']}")
                    if all_values:
                        return {"values": all_values, "error": response["error"]}
                    return {"values": [], "error": response["error"]}
                
                values = response.get("values", [])
                all_values.extend(values)
                
                is_last_page = response.get("isLastPage", True)
                if is_last_page or not values:
                    break
                
                start += len(values)
            
            return {"values": all_values}
            
        except Exception as e:
            logger.error(f"Error in get_organization_users: {str(e)}")
            return {"values": [], "error": str(e)}

    async def get_user_organizations(self, account_id: str) -> Dict[str, Any]:
        """
        Get organizations for a specific accountId.
        
        Args:
            account_id: The user's Jira accountId
            
        Returns:
            Dictionary containing organizations list
        """
        try:
            endpoint = "/rest/servicedeskapi/organization"
            params = {"accountId": account_id}
            logger.info(f"Fetching organizations for accountId: {account_id}")
            
            response = await self._make_request("GET", endpoint, params=params)
            
            if "error" in response:
                logger.error(f"Error fetching user organizations: {response['error']}")
                return {"values": [], "error": response["error"]}
                
            return response
            
        except Exception as e:
            logger.error(f"Error in get_user_organizations: {str(e)}")
            return {"values": [], "error": str(e)}

    async def get_service_desk_request_type_fields(self, service_desk_id: str, request_type_id: str) -> Dict[str, Any]:
        """
        Get field metadata for a specific Service Desk request type
        
        Args:
            service_desk_id: ID of the service desk
            request_type_id: ID of the request type
            
        Returns:
            Dictionary containing fields list
        """
        try:
            endpoint = f"/rest/servicedeskapi/servicedesk/{service_desk_id}/requesttype/{request_type_id}/field"
            logger.info(f"Fetching fields : {service_desk_id}, request type: {request_type_id}")
            
            all_fields = []
            start = 0
            limit = 50
            first_response = None
            
            while True:
                params = {"start": start, "limit": limit}
                response = await self._make_request("GET", endpoint, params=params)
                
                if "error" in response:
                    logger.error(f"Error fetching fields at start={start}: {response['error']}")
                    if all_fields and first_response:
                        first_response["requestTypeFields"] = all_fields
                        first_response["values"] = all_fields
                        return first_response
                    return {"requestTypeFields": [], "values": [], "error": response["error"]}
                
                if first_response is None:
                    first_response = response.copy() if isinstance(response, dict) else {}
                
                fields = response.get("requestTypeFields") or response.get("values") or (response if isinstance(response, list) else [])
                if isinstance(fields, list):
                    all_fields.extend(fields)
                
                is_last_page = response.get("isLastPage", True) if isinstance(response, dict) else True
                if is_last_page or not fields or not isinstance(fields, list):
                    break
                
                start += len(fields)
            
            if first_response is not None:
                first_response["requestTypeFields"] = all_fields
                first_response["values"] = all_fields
                return first_response
            return {"requestTypeFields": all_fields, "values": all_fields}
            
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error in get_request_type_fields: {str(e)}")
            return {"values": [], "error": str(e)}

    async def create_service_desk_customer(self, email: str, full_name: Optional[str] = None) -> Dict[str, Any]:
        """
        Create a Jira Service Management customer.

        Uses a direct httpx call so we can include the X-ExperimentalApi: opt-in header
        required by Atlassian Cloud for this endpoint.  Basic Auth is used because Bearer
        tokens are not accepted for admin-level JSM customer management.

        Args:
            email: Customer email
            full_name: JSM display name. For Access Request users pass email so
                displayName matches email (helps reporter column / lookups).

        Returns:
            Dict with success status and payload/error details.
        """
        try:
            # Prefer email-as-displayName when full_name omitted (Access Request pattern).
            display = (full_name or email or "").strip()
            payload: Dict[str, Any] = {"email": email}
            if display:
                payload["fullName"] = display

            current_base = self.fallback_url if self.fallback_url else self.base_url
            url = f"{current_base}/rest/servicedeskapi/customer"

            credentials = base64.b64encode(
                f"{self.api_email}:{self.api_token}".encode("utf-8")
            ).decode("utf-8")

            headers = {
                "Authorization": f"Basic {credentials}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "X-ExperimentalApi": "opt-in",
            }

            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await self._execute_with_retry(
                    client=client,
                    method="POST",
                    url=url,
                    headers=headers,
                    json=payload,
                )

            if response.status_code in (200, 201):
                try:
                    return {"success": True, "customer": response.json()}
                except ValueError:
                    return {"success": True, "customer": {}}

            # 400 with "Customer already exists" is also a success for our purposes
            if response.status_code == 400:
                try:
                    body = response.json()
                    err_msg = str(body.get("errorMessage") or body.get("message") or "")
                    if "already" in err_msg.lower() or "exist" in err_msg.lower():
                        logger.info(f"JSM customer {email} already exists (400 response treated as success)")
                        return {"success": True, "customer": {"email": email, "alreadyExists": True}}
                except Exception:
                    pass

            logger.error(f"JSM create customer {email} returned {response.status_code}: {response.text}")
            return {
                "success": False,
                "error": response.text,
                "status_code": response.status_code,
                "type": "PERMISSION" if response.status_code == 403 else "API_ERROR",
            }

        except Exception as e:
            logger.error(f"Error creating JSM customer {email}: {str(e)}")
            return {"success": False, "error": str(e), "status_code": 500, "type": "INTERNAL_ERROR"}

    async def add_customers_to_service_desk(
        self,
        service_desk_id: str,
        account_ids: List[str],
    ) -> Dict[str, Any]:
        """
        Add JSM customers to a service desk portal (e.g. UN/ATLPORTAL) without organization membership.
        """
        try:
            sid = (service_desk_id or "").strip()
            cleaned_ids = [str(account_id).strip() for account_id in account_ids if str(account_id).strip()]
            if not sid or not cleaned_ids:
                return {
                    "success": False,
                    "error": "service_desk_id and account_ids are required",
                    "status_code": 400,
                    "type": "VALIDATION",
                }

            response = await self._make_request(
                "POST",
                f"/rest/servicedeskapi/servicedesk/{sid}/customer",
                json_data={"accountIds": cleaned_ids},
                force_basic=True,
            )

            if "error" in response:
                status_code = int(response.get("status_code", 500) or 500)
                raw_error = str(response.get("error", ""))
                if status_code == 400 and ("already" in raw_error.lower() or "exists" in raw_error.lower()):
                    return {"success": True, "alreadyAdded": True}

                return {
                    "success": False,
                    "error": raw_error or "Failed to add customers to service desk",
                    "status_code": status_code,
                    "type": response.get("type", "API_ERROR"),
                }

            return {"success": True}
        except Exception as e:
            logger.error(f"Error adding customers to service desk {service_desk_id}: {e}")
            return {"success": False, "error": str(e), "status_code": 500, "type": "INTERNAL_ERROR"}

    async def add_users_to_organization(self, organization_id: str, account_ids: List[str]) -> Dict[str, Any]:
        """
        Add one or more Jira users (accountIds) to a JSM organization.
        """
        try:
            cleaned_ids = [str(account_id).strip() for account_id in account_ids if str(account_id).strip()]
            if not cleaned_ids:
                return {"success": False, "error": "No accountIds provided", "status_code": 400, "type": "VALIDATION"}

            response = await self._make_request(
                "POST",
                f"/rest/servicedeskapi/organization/{organization_id}/user",
                json_data={"accountIds": cleaned_ids},
                force_basic=True,
            )

            if "error" in response:
                return {
                    "success": False,
                    "error": response.get("error", "Failed to add users to organization"),
                    "status_code": response.get("status_code", 500),
                    "type": response.get("type", "API_ERROR"),
                }

            return {"success": True}
        except Exception as e:
            logger.error(f"Error adding users to organization {organization_id}: {str(e)}")
            return {"success": False, "error": str(e), "status_code": 500, "type": "INTERNAL_ERROR"}

    async def remove_users_from_organization(self, organization_id: str, account_ids: List[str]) -> Dict[str, Any]:
        """
        Remove one or more Jira users (accountIds) from a JSM organization.
        """
        try:
            cleaned_ids = [str(account_id).strip() for account_id in account_ids if str(account_id).strip()]
            if not cleaned_ids:
                return {"success": False, "error": "No accountIds provided", "status_code": 400, "type": "VALIDATION"}

            response = await self._make_request(
                "DELETE",
                f"/rest/servicedeskapi/organization/{organization_id}/user",
                json_data={"accountIds": cleaned_ids},
                force_basic=True,
            )

            if "error" in response:
                return {
                    "success": False,
                    "error": response.get("error", "Failed to remove users from organization"),
                    "status_code": response.get("status_code", 500),
                    "type": response.get("type", "API_ERROR"),
                }

            return {"success": True}
        except Exception as e:
            logger.error(f"Error removing users from organization {organization_id}: {str(e)}")
            return {"success": False, "error": str(e), "status_code": 500, "type": "INTERNAL_ERROR"}

    async def create_organization(self, name: str) -> Dict[str, Any]:
        """
        Create a JSM organization.
        """
        try:
            org_name = (name or "").strip()
            if not org_name:
                return {"success": False, "error": "Organization name is required", "status_code": 400, "type": "VALIDATION"}

            response = await self._make_request(
                "POST",
                "/rest/servicedeskapi/organization",
                json_data={"name": org_name},
                force_basic=True,
            )

            if "error" in response:
                return {
                    "success": False,
                    "error": response.get("error", "Failed to create organization"),
                    "status_code": response.get("status_code", 500),
                    "type": response.get("type", "API_ERROR"),
                }

            return {"success": True, "organization": response}
        except Exception as e:
            logger.error(f"Error creating organization {name}: {str(e)}")
            return {"success": False, "error": str(e), "status_code": 500, "type": "INTERNAL_ERROR"}

    async def add_organization_to_service_desk(self, service_desk_id: str, organization_id: str) -> Dict[str, Any]:
        """
        Link an organization to a Service Desk.
        """
        try:
            sid = (service_desk_id or "").strip()
            oid = (organization_id or "").strip()
            if not sid or not oid:
                return {
                    "success": False,
                    "error": "service_desk_id and organization_id are required",
                    "status_code": 400,
                    "type": "VALIDATION",
                }

            response = await self._make_request(
                "POST",
                f"/rest/servicedeskapi/servicedesk/{sid}/organization",
                json_data={"organizationId": int(oid)},
                force_basic=True,
            )

            if "error" in response:
                status_code = int(response.get("status_code", 500) or 500)
                raw_error = str(response.get("error", ""))
                # Treat "already linked" variants as success.
                if status_code == 400 and ("already" in raw_error.lower() or "exists" in raw_error.lower()):
                    return {"success": True, "alreadyLinked": True}

                return {
                    "success": False,
                    "error": raw_error or "Failed to add organization to service desk",
                    "status_code": status_code,
                    "type": response.get("type", "API_ERROR"),
                }

            return {"success": True}
        except Exception as e:
            logger.error(
                f"Error adding organization {organization_id} to service desk {service_desk_id}: {str(e)}"
            )
            return {"success": False, "error": str(e), "status_code": 500, "type": "INTERNAL_ERROR"}


    async def create_ticket(
        self,
        project_key: str,
        summary: str,
        description: str,
        issue_type: str = "Task",
        priority: Optional[str] = None,
        assignee: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        """
        Create a new ticket in JIRA

        Args:
            project_key: Project key (e.g., "UniTeamJSM")
            summary: Ticket summary
            description: Ticket description
            issue_type: Issue type (default: Task)
            priority: Optional priority
            assignee: Optional assignee username/email

        Returns:
            Created ticket or None
        """
        try:
            fields = {
                "project": {"key": project_key},
                "summary": summary,
                "description": description,
                "issuetype": {"name": issue_type}
            }

            if priority:
                fields["priority"] = {"name": priority}
            if assignee:
                fields["assignee"] = {"name": assignee}

            response = await self._make_request(
                "POST",
                "/rest/api/3/issue",
                json_data={"fields": fields}
            )

            if "error" in response:
                logger.error(f"Error creating ticket: {response['error']}")
                return None

            # Fetch full ticket details
            if response.get("key"):
                return await self.get_ticket_by_key(response["key"])

            return response

        except Exception as e:
            logger.error(f"Error creating ticket: {str(e)}")
            return None

    async def get_issue_created(self, issue_key: str) -> Optional[str]:
        """
        Fetch just the 'created' timestamp for an issue (single-field request,
        used to align audit records / comments with Jira's own creation time).
        """
        try:
            response = await self._make_request(
                "GET",
                f"/rest/api/3/issue/{issue_key}",
                params={"fields": "created"},
                force_basic=False
            )
            if not response or "error" in response:
                logger.error(f"Error fetching created date for {issue_key}: {response.get('error') if response else 'no response'}")
                return None
            return response.get("fields", {}).get("created")
        except Exception as e:
            logger.error(f"Error fetching created date for {issue_key}: {str(e)}")
            return None

    async def create_service_desk_ticket(
        self,
        payload: Dict[str, Any]
    ) -> Optional[Dict[str, Any]]:
        """
        Create a new ticket in JIRA Service Management using dynamic values.
        """
        try:
            response = await self._make_request(
                "POST",
                "/rest/servicedeskapi/request",
                json_data=payload
            )
            return response
        except Exception as e:
            logger.error(f"Error creating ticket: {str(e)}")
            return {"error": str(e)}

    async def create_gf_eval_ticket(
        self,
        payload: Dict[str, Any],
        update_fields: Optional[Dict[str, Any]] = None
    ) -> Optional[Dict[str, Any]]:
        """
        Create a new GF Evaluation ticket in JIRA Service Management.
        Uses _make_request to post the payload and perform secondary field updates if needed.
        """
        try:
            response = await self._make_request(
                "POST",
                "/rest/servicedeskapi/request",
                json_data=payload
            )

            if response and "error" in response:
                logger.warning(f"Portal creation rejected fields ({response.get('error')}). Retrying with summary and updating fields via issue API...")
                req_vals = payload.get("requestFieldValues", {})
                essential_vals = {
                    "summary": req_vals.get("summary", "")
                }
                merged_updates = update_fields.copy() if update_fields else {}
                for k, v in req_vals.items():
                    if k != "summary":
                        merged_updates[k] = v

                fallback_payload = payload.copy()
                fallback_payload["requestFieldValues"] = essential_vals

                fallback_resp = await self._make_request(
                    "POST",
                    "/rest/servicedeskapi/request",
                    json_data=fallback_payload
                )

                if fallback_resp and not "error" in fallback_resp:
                    issue_key = fallback_resp.get("issueKey")
                    if issue_key and merged_updates:
                        logger.info(f"Performing secondary field update for GF Eval ticket {issue_key}: {merged_updates}")
                        await self._make_request(
                            "PUT",
                            f"/rest/api/3/issue/{issue_key}",
                            json_data={"fields": merged_updates},
                            force_basic=False
                        )
                    return fallback_resp


            if response and not "error" in response:
                issue_key = response.get("issueKey")
                if issue_key and update_fields:
                    logger.info(f"Performing secondary field update for GF Eval ticket {issue_key}: {update_fields}")
                    await self._make_request(
                        "PUT",
                        f"/rest/api/3/issue/{issue_key}",
                        json_data={"fields": update_fields},
                        force_basic=False
                    )

            return response

        except Exception as e:
            logger.error(f"Error creating GF Eval ticket in jira_client: {str(e)}")
            return {"error": str(e)}


    async def add_issue_property(
        self,
        issue_key: str,
        property_key: str,
        value: Any
    ) -> Dict[str, Any]:
        """
        Add or update a property on a Jira issue.
        """
        try:
            endpoint = f"/rest/api/3/issue/{issue_key}/properties/{property_key}"
            logger.info(f"Setting property {property_key} on {issue_key}")
            response = await self._make_request(
                "PUT",
                endpoint,
                json_data=value
            )
            logger.info(f"Property {property_key} set result: {response}")
            return {"success": True, "data": response}
        except Exception as e:
            logger.error(f"Error setting issue property {property_key} on {issue_key}: {e}")
            return {"success": False, "error": str(e)}

    async def get_issue_property(self, issue_key: str, property_key: str) -> Dict[str, Any]:
        """
        Fetch a single issue property by key.
        """
        try:
            endpoint = f"/rest/api/3/issue/{issue_key}/properties/{property_key}"
            response = await self._make_request("GET", endpoint)
            if isinstance(response, dict) and response.get("error"):
                return {"success": False, "error": response["error"], "status_code": response.get("status_code")}
            return {"success": True, "value": response.get("value") if isinstance(response, dict) else None}
        except Exception as e:
            logger.error(f"Error fetching issue property {property_key} on {issue_key}: {e}")
            return {"success": False, "error": str(e)}

    async def upload_attachments(
        self,
        issue_key: str,
        files: List[tuple],
        force_basic: bool = True
    ) -> Dict[str, Any]:
        """
        Legacy helper – kept for internal callers that still pass raw bytes.
        Prefer upload_attachments_streamed for any new large-file work.
        """
        if not files:
            return {"success": True}

        current_base = self.fallback_url if (force_basic and self.fallback_url) else self.base_url
        url = f"{current_base}/rest/api/3/issue/{issue_key}/attachments"

        if force_basic:
            credentials = base64.b64encode(
                f"{self.api_email}:{self.api_token}".encode("utf-8")
            ).decode("utf-8")
            auth_header = f"Basic {credentials}"
        else:
            auth_header = f"Bearer {self.api_token}"

        headers = {
            "Authorization": auth_header,
            "X-Atlassian-Token": "no-check",
        }

        httpx_files = [("file", f) for f in files]

        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(connect=30.0, read=300.0, write=300.0, pool=30.0)
            ) as client:
                response = await client.post(url=url, headers=headers, files=httpx_files)

                if response.status_code >= 400:
                    logger.error(f"Failed to upload attachment {response.status_code}: {response.text}")
                    return {"success": False, "error": response.text, "status_code": response.status_code}

                return {"success": True, "data": response.json()}
        except httpx.TimeoutException as e:
            logger.error(f"Timeout uploading attachments to {issue_key}: {e}")
            return {"success": False, "error": "Upload timed out. The file may be too large or the connection is slow."}
        except Exception as e:
            logger.error(f"Error uploading attachments: {str(e)}")
            return {"success": False, "error": str(e)}


    async def upload_attachments_streamed(
        self,
        issue_key: str,
        files: List[Dict[str, Any]],
        force_basic: bool = True,
        retry_transient: bool = True,
        log_prefix: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Stream one or more files to Jira without loading them into memory.

        Each entry in `files` is a dict produced by the route layer:
            {
                "filename":     str   – the name Jira will see,
                "tmp_path":     str   – absolute path to the spooled temp file,
                "content_type": str   – MIME type,
                "size_bytes":   int   – total bytes written to the temp file,
            }

        Files are uploaded one at a time to avoid multipart buffering issues.
        If Jira Cloud rejects a file (e.g. 403 HTML page from the CDN/WAF due
        to exceeding the site-configured attachment size limit), the response is
        detected and a clear human-readable error is returned instead of raw HTML.
        """
        if not files:
            return {"success": True}

        # Choose the base URL (Basic Auth requires the standard domain)
        current_base = self.fallback_url if (force_basic and self.fallback_url) else self.base_url
        url = f"{current_base}/rest/api/3/issue/{issue_key}/attachments"

        if force_basic:
            credentials = base64.b64encode(
                f"{self.api_email}:{self.api_token}".encode("utf-8")
            ).decode("utf-8")
            auth_header = f"Basic {credentials}"
        else:
            auth_header = f"Bearer {self.api_token}"

        # X-Atlassian-Token: no-check is required for attachment uploads
        headers = {
            "Authorization": auth_header,
            "Accept": "application/json",
            "X-Atlassian-Token": "no-check",
            "X-Experimental-Api": "opt-in"
        }

        # Upload files one-at-a-time using a single client session for efficiency
        all_data: list = []
        timeout = httpx.Timeout(connect=30.0, read=600.0, write=600.0, pool=30.0)

        async with httpx.AsyncClient(timeout=timeout) as client:
            for meta in files:
                fh = None
                try:
                    fh = open(meta["tmp_path"], "rb")
                    logger.info(f"Streaming '{meta['filename']}' ({meta['size_bytes']:,} bytes) to {issue_key}")
                    
                    response = None
                    delays = [0, 2, 4] if retry_transient else []
                    for attempt in range(len(delays) + 1):
                        if attempt > 0:
                            delay = delays[attempt - 1]
                            logger.warning(
                                f"Rate limit (429) encountered. Retrying file upload {meta['filename']} "
                                f"(attempt {attempt}/{len(delays)}) after {delay}s delay..."
                            )
                            await asyncio.sleep(delay)
                        
                        try:
                            fh.seek(0)
                            response = await client.post(
                                url,
                                headers=headers,
                                files=[("file", (meta["filename"], fh, meta["content_type"]))],
                            )
                            if response.status_code == 429:
                                logger.warning(
                                    f"Jira API returned HTTP 429 (Rate Limited) for upload. "
                                    f"Attempt {attempt + 1} of {len(delays) + 1} failed."
                                )
                                continue
                            
                            if retry_transient and response.status_code >= 500 and attempt < len(delays):
                                logger.warning(f"Attempt {attempt + 1} failed with status {response.status_code}. Retrying...")
                                await asyncio.sleep(1)
                                continue
                            
                            break
                        except (httpx.RequestError, asyncio.TimeoutError) as e:
                            if not retry_transient:
                                raise
                            if attempt >= len(delays):
                                raise
                            logger.warning(f"Attempt {attempt + 1} failed with exception {str(e)}. Retrying...")
                            await asyncio.sleep(1)

                    if not response: raise Exception(f"No response for {meta['filename']}")

                    if response.status_code == 429:
                        logger.error(f"Rate limit (429) persisted for upload of {meta['filename']}. Returning user friendly error.")
                        return {
                            "success": False,
                            "error": "Service temporarily busy, please try again in a moment.",
                            "status_code": 429
                        }

                    if response.status_code >= 400:
                        resp_text = response.text
                        if log_prefix:
                            logger.error(
                                "%s Jira upload failed. ticket=%s filename=%s status=%s",
                                log_prefix,
                                issue_key,
                                meta["filename"],
                                response.status_code,
                            )
                        else:
                            logger.error(f"Upload fail for {issue_key}: {resp_text}")
                        
                        # Fallback to API v2 if v3 returns 403
                        if retry_transient and response.status_code == 403 and "/rest/api/3/" in url:
                            v2_url = url.replace("/rest/api/3/", "/rest/api/2/")
                            logger.info(f"Retrying via API v2: {v2_url}")
                            fh.seek(0)
                            async with httpx.AsyncClient(timeout=timeout) as client_v2:
                                response = await client_v2.post(
                                    v2_url, headers=headers,
                                    files=[("file", (meta["filename"], fh, meta["content_type"]))],
                                )
                            if response.status_code < 400:
                                resp_json = response.json()
                                if isinstance(resp_json, list): all_data.extend(resp_json)
                                else: all_data.append(resp_json)
                                continue

                        if "<html" in resp_text.lower():
                            err_msg = f"Upload failed for file '{meta['filename']}'. The file size must be 100 MB or less. Please try again."
                        else:
                            err_msg = resp_text

                        return {"success": False, "error": err_msg, "status_code": response.status_code}

                    resp_json = response.json()
                    if isinstance(resp_json, list): all_data.extend(resp_json)
                    else: all_data.append(resp_json)

                except Exception as e:
                    if log_prefix:
                        logger.error(
                            "%s Jira upload exception. ticket=%s filename=%s content_type=%s size=%s error_type=%s",
                            log_prefix,
                            issue_key,
                            meta.get("filename"),
                            meta.get("content_type"),
                            meta.get("size_bytes"),
                            type(e).__name__,
                        )
                    else:
                        logger.error(f"Error uploading '{meta['filename']}': {e}")
                    return {"success": False, "error": str(e)}
                finally:
                    if fh: fh.close()

        return {"success": True, "data": all_data}

    async def delete_comment(self, issue_key: str, comment_id: str) -> Dict[str, Any]:
        """
        Delete a comment from a JIRA issue.
        A 404 is treated as an already-deleted comment (graceful success).
        """
        try:
            endpoint = f"/rest/api/3/issue/{issue_key}/comment/{comment_id}"
            res = await self._make_request("DELETE", endpoint, force_basic=True)
            if isinstance(res, dict) and res.get("error"):
                status_code = res.get("status_code")
                if status_code == 404:
                    return {"success": True, "already_deleted": True}
                return {"success": False, "error": res["error"], "status_code": status_code}
            return {"success": True, "data": res}
        except Exception as e:
            logger.error(f"Error deleting JIRA comment {comment_id} on {issue_key}: {str(e)}")
            return {"success": False, "error": str(e)}

    async def attach_jsm_temporary_file(
        self,
        project_key: str,
        files: List[tuple]
    ) -> Dict[str, Any]:
        """
        Legacy helper – kept for internal callers that still pass raw bytes.
        Prefer attach_jsm_temporary_file_streamed for any new large-file work.
        """
        try:
            # Use project key as serviceDeskId (supported)
            url = f"{self.base_url}/rest/servicedeskapi/servicedesk/{project_key}/attachTemporaryFile"
            
            credentials = base64.b64encode(f"{self.api_email}:{self.api_token}".encode('utf-8')).decode('utf-8')
            headers = {
                "Authorization": f"Basic {credentials}",
                "X-Atlassian-Token": "no-check"
            }
            
            httpx_files = [("file", f) for f in files]
            
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await client.post(url, headers=headers, files=httpx_files)
                
                if response.status_code >= 400:
                    logger.error(f"JSM Temp Upload Failed: {response.text}")
                    return {"success": False, "error": response.text}
                    
                # Response example: {"temporaryAttachments": [{"temporaryAttachmentId": "temp-123"}]}
                return {"success": True, "data": response.json()}
        except Exception as e:
            logger.error(f"Error in attach_temporary_file: {str(e)}")
            return {"success": False, "error": str(e)}

    async def attach_jsm_temporary_file_streamed(
        self,
        project_key: str,
        files: List[Dict[str, Any]],
        force_basic: bool = True
    ) -> Dict[str, Any]:
        """
        Stream one or more files to JSM temporary attachment storage,
        uploading each file individually to avoid multipart buffering issues
        with large files. Returns merged temporaryAttachmentIds.
        """
        if not files:
            return {"success": True, "data": {"temporaryAttachments": []}}

        # Use project key as serviceDeskId (supported by Jira)
        url = f"{self.base_url}/rest/servicedeskapi/servicedesk/{project_key}/attachTemporaryFile"

        if force_basic:
            credentials = base64.b64encode(
                f"{self.api_email}:{self.api_token}".encode("utf-8")
            ).decode("utf-8")
            auth_header = f"Basic {credentials}"
        else:
            auth_header = f"Bearer {self.api_token}"

        headers = {
            "Authorization": auth_header,
            "Accept": "application/json",
            "X-Atlassian-Token": "no-check",
        }

        # 10-minute timeout – enough headroom for ~1 GB over a slow link
        timeout = httpx.Timeout(connect=30.0, read=600.0, write=600.0, pool=30.0)

        all_temp_attachments: list = []
        timeout = httpx.Timeout(connect=30.0, read=600.0, write=600.0, pool=30.0)

        # Streaming JSM uploads with session reuse and retry
        async with httpx.AsyncClient(timeout=timeout) as client:
            for meta in files:
                fh = None
                try:
                    fh = open(meta["tmp_path"], "rb")
                    logger.info(f"Streaming JSM temp upload: '{meta['filename']}' ({meta['size_bytes']:,} bytes)")
                    
                    response = None
                    delays = [0, 2, 4]
                    for attempt in range(len(delays) + 1):
                        if attempt > 0:
                            delay = delays[attempt - 1]
                            logger.warning(
                                f"Rate limit (429) encountered. Retrying JSM temp upload {meta['filename']} "
                                f"(attempt {attempt}/{len(delays)}) after {delay}s delay..."
                            )
                            await asyncio.sleep(delay)
                        
                        try:
                            fh.seek(0)
                            response = await client.post(
                                url, headers=headers,
                                files=[("file", (meta["filename"], fh, meta["content_type"]))],
                            )
                            if response.status_code == 429:
                                logger.warning(
                                    f"JSM API returned HTTP 429 (Rate Limited) for upload. "
                                    f"Attempt {attempt + 1} of {len(delays) + 1} failed."
                                )
                                continue
                            
                            if response.status_code >= 500 and attempt < len(delays):
                                logger.warning(f"JSM Attempt {attempt + 1} failed with status {response.status_code}. Retrying...")
                                await asyncio.sleep(1)
                                continue
                            
                            break
                        except (httpx.RequestError, asyncio.TimeoutError) as e:
                            if attempt >= len(delays):
                                raise
                            logger.warning(f"JSM Attempt {attempt + 1} failed with exception {str(e)}. Retrying...")
                            await asyncio.sleep(1)

                    if not response: raise Exception(f"No response for {meta['filename']}")

                    if response.status_code == 429:
                        logger.error(f"Rate limit (429) persisted for JSM temp upload of {meta['filename']}. Returning user friendly error.")
                        return {
                            "success": False,
                            "error": "Service temporarily busy, please try again in a moment.",
                            "status_code": 429
                        }

                    if response.status_code >= 400:
                        resp_text = response.text
                        if "<html" in resp_text.lower():
                            size_mb = meta["size_bytes"] / (1024 * 1024)
                            err_msg = f"Upload failed for file '{meta['filename']}'. The file size must be 100 MB or less. Please try again."
                        else:
                            err_msg = resp_text

                        logger.error(f"JSM Temp Upload Failed for '{meta['filename']}' ({response.status_code}): {err_msg}")
                        return {"success": False, "error": err_msg, "status_code": response.status_code}

                    resp_json = response.json()
                    temp_atts = resp_json.get("temporaryAttachments", [])
                    all_temp_attachments.extend(temp_atts)

                except Exception as e:
                    logger.error(f"Error uploading '{meta['filename']}': {e}")
                    return {"success": False, "error": str(e)}
                finally:
                    if fh: fh.close()

        return {"success": True, "data": {"temporaryAttachments": all_temp_attachments}}


    async def add_jsm_comment(
        self,
        issue_key: str,
        comment_text: str,
        temporary_attachment_ids: Optional[List[str]] = None,
        public: bool = True
    ) -> Dict[str, Any]:
        """
        Add a comment to a JSM request using the specialized JSM API.
        If attachments are present, we must use the /attachment endpoint.
        """
        try:
            if temporary_attachment_ids:
                # Flow for attachments (with optional comment)
                endpoint = f"/rest/servicedeskapi/request/{issue_key}/attachment"
                payload = {
                    "temporaryAttachmentIds": temporary_attachment_ids,
                    "public": public
                }
                if comment_text:
                    payload["additionalComment"] = {"body": comment_text}
            else:
                # Flow for simple text-only comment
                endpoint = f"/rest/servicedeskapi/request/{issue_key}/comment"
                payload = {
                    "body": comment_text,
                    "public": public
                }
                
            response = await self._make_request(
                "POST",
                endpoint,
                json_data=payload
            )
            
            if "error" in response:
                return {"success": False, "error": response["error"]}
                
            return {"success": True, "data": response}
        except Exception as e:
            logger.error(f"Error in add_comment: {str(e)}")
            return {"success": False, "error": str(e)}

    async def add_platform_comment(
        self,
        issue_key: str,
        body_adf: Dict[str, Any],
        public: bool = True
    ) -> Dict[str, Any]:
        """
        Add a comment to an issue using standard Jira Platform REST API v3.
        Supports ADF and visibility setting via properties.
        """
        try:
            endpoint = f"/rest/api/3/issue/{issue_key}/comment"
            payload = {
                "body": body_adf,
                "properties": [
                    {
                        "key": "sd.public.comment",
                        "value": {
                            "internal": not public
                        }
                    }
                ]
            }
            response = await self._make_request(
                "POST",
                endpoint,
                json_data=payload,
                force_basic=True
            )
            if "error" in response:
                return {"success": False, "error": response["error"], "status_code": response.get("status_code", 500)}
            return {"success": True, "data": response}
        except HTTPException as e:
            return {"success": False, "error": str(e.detail), "status_code": e.status_code}
        except Exception as e:
            logger.error(f"Error in add_platform_comment: {str(e)}")
            return {"success": False, "error": str(e), "status_code": 500}

    async def get_issue_comment(self, issue_key: str, comment_id: str) -> Dict[str, Any]:
        """Fetch a single issue comment (with properties) by ID."""
        try:
            endpoint = f"/rest/api/3/issue/{issue_key}/comment/{comment_id}"
            response = await self._make_request(
                "GET",
                endpoint,
                params={"expand": "properties"},
                force_basic=True,
            )
            if isinstance(response, dict) and response.get("error"):
                return {"success": False, "error": response["error"], "status_code": response.get("status_code")}
            return {"success": True, "data": response}
        except Exception as e:
            logger.error(f"Error in get_issue_comment: {str(e)}")
            return {"success": False, "error": str(e)}

    async def update_platform_comment(
        self,
        issue_key: str,
        comment_id: str,
        body_adf: Dict[str, Any],
        *,
        public: bool = True,
    ) -> Dict[str, Any]:
        """Update an existing issue comment (ADF body). Preserves JSM internal/public visibility."""
        try:
            endpoint = f"/rest/api/3/issue/{issue_key}/comment/{comment_id}"
            payload = {
                "body": body_adf,
                "properties": [
                    {
                        "key": "sd.public.comment",
                        "value": {
                            "internal": not public,
                        },
                    }
                ],
            }
            response = await self._make_request(
                "PUT",
                endpoint,
                json_data=payload,
                force_basic=True,
            )
            if isinstance(response, dict) and response.get("error"):
                return {"success": False, "error": response["error"], "status_code": response.get("status_code", 500)}
            return {"success": True, "data": response}
        except Exception as e:
            logger.error(f"Error in update_platform_comment: {str(e)}")
            return {"success": False, "error": str(e), "status_code": 500}

    async def update_issue(self, issue_key: str, update_data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Update standard Jira issue fields.
        Uses PUT /rest/api/3/issue/{issue_key}
        """
        try:
            endpoint = f"/rest/api/3/issue/{issue_key}"
            logger.info(f"Updating issue {issue_key} with data: {update_data}")
            
            # Formatting update structure for Jira API
            payload = {"fields": update_data}
            
            # Use Basic Auth as requested for this workflow
            response = await self._make_request("PUT", endpoint, json_data=payload, force_basic=True)
            
            if "error" in response:
                logger.error(f"Error updating issue {issue_key}: {response['error']}")
                return {"success": False, "error": response["error"], "status_code": response.get("status_code", 500)}
            
            return {"success": True, "data": response}
        except Exception as e:
            logger.error(f"Error in update_issue: {str(e)}")
            return {"success": False, "error": str(e), "status_code": 500}

    async def add_labels(self, issue_key: str, labels: List[str]) -> Dict[str, Any]:
        """
        Add labels to an issue without overwriting existing ones.
        Uses PUT /rest/api/3/issue/{issue_key} with the 'update' operation.
        """
        try:
            endpoint = f"/rest/api/3/issue/{issue_key}"
            payload = {
                "update": {
                    "labels": [{"add": label} for label in labels]
                }
            }
            logger.info(f"Adding labels {labels} to issue {issue_key}")
            response = await self._make_request("PUT", endpoint, json_data=payload, force_basic=True)
            
            if "error" in response:
                logger.error(f"Error adding labels to {issue_key}: {response['error']}")
                return {"success": False, "error": response["error"]}
            
            return {"success": True, "data": response}
        except Exception as e:
            logger.error(f"Error in add_labels: {str(e)}")
            return {"success": False, "error": str(e)}

    async def add_participants(self, issue_key: str, account_ids: List[str]) -> Dict[str, Any]:
        """
        Add participants to a Service Desk request.
        Uses POST /rest/servicedeskapi/request/{issue_key}/participant
        Sends each accountId in a separate call for reliability.
        """
        try:
            endpoint = f"/rest/servicedeskapi/request/{issue_key}/participant"
            all_errors = []
            
            for account_id in account_ids:
                payload = {"accountIds": [account_id]}
                logger.info(f"Adding participant {account_id} to {issue_key}")
                
                response = await self._make_request("POST", endpoint, json_data=payload, force_basic=True)
                logger.info(f"Add Participant Response for {account_id}: {response}")
                
                if "error" in response:
                    logger.error(f"Error adding participant {account_id} to {issue_key}: {response['error']}")
                    all_errors.append(f"{account_id}: {response['error']}")
            
            if all_errors:
                return {"success": False, "error": "; ".join(all_errors)}
            
            return {"success": True}
        except Exception as e:
            logger.error(f"Error in add_participants: {str(e)}")
            return {"success": False, "error": str(e)}

    async def remove_participants(self, issue_key: str, account_ids: List[str]) -> Dict[str, Any]:
        """
        Remove participants from a Service Desk request.
        Uses DELETE /rest/servicedeskapi/request/{issue_key}/participant
        Sends each accountId in a separate call for reliability.
        """
        try:
            endpoint = f"/rest/servicedeskapi/request/{issue_key}/participant"
            all_errors = []

            for account_id in account_ids:
                payload = {"accountIds": [account_id]}
                logger.info(f"Removing participant {account_id} from {issue_key}")

                # The JSM API expects the body in a DELETE request for participants
                response = await self._make_request("DELETE", endpoint, json_data=payload, force_basic=True)

                logger.info(f"Remove Participant Response for {account_id}: {response}")

                if "error" in response:
                    logger.error(f"Error removing participant {account_id} from {issue_key}: {response['error']}")
                    all_errors.append(f"{account_id}: {response['error']}")

            if all_errors:
                return {"success": False, "error": "; ".join(all_errors)}

            return {"success": True}
        except Exception as e:
            logger.error(f"Error in remove_participants: {str(e)}")
            return {"success": False, "error": str(e)}

    async def get_user_account_type(self, identifier: str) -> Dict[str, Any]:
        """
        Get Jira user account type by email or accountId and return details.
        """
        try:
            if "@" in identifier:
                search_res = await self._make_request(
                    "GET",
                    "/rest/api/3/user/search",
                    params={"query": identifier}
                )

                if "error" in search_res:
                    return search_res

                if not isinstance(search_res, list) or len(search_res) == 0:
                    return {"error": f"User {identifier} not found", "status_code": 404, "type": "NOT_FOUND"}

                # Prefer active customer accounts for JSM portal users, then atlassian agents.
                user_data = search_res[0]
                for user in search_res:
                    if user.get("accountType") == "customer" and user.get("active", True):
                        user_data = user
                        break
                else:
                    for user in search_res:
                        if user.get("accountType") == "atlassian":
                            user_data = user
                            break
                        elif user.get("active") and not user_data.get("active"):
                            user_data = user
            else:
                user_data = await self._make_request(
                    "GET", 
                    "/rest/api/3/user", 
                    params={"accountId": identifier}
                )
                
                if "error" in user_data:
                    return user_data

            account_id = user_data.get("accountId")
            
            if not account_id:
                return {"error": f"User {identifier} has no accountId", "status_code": 404, "type": "NOT_FOUND"}

            email = user_data.get("emailAddress") or user_data.get("email")
            if not email and account_id:
                try:
                    email_info = await self.get_user_account_info(account_id)
                    if isinstance(email_info, dict) and (email_info.get("emailAddress") or email_info.get("email")):
                        email = email_info.get("emailAddress") or email_info.get("email")
                except Exception:
                    pass

            return {
                "accountId": account_id,
                "accountType": user_data.get("accountType", "customer"),
                "displayName": user_data.get("displayName"),
                "emailAddress": email,
                "email": email,
                "status_code": 200
            }
        except Exception as e:
            logger.error(f"Error fetching user account type: {str(e)}")
            return {"error": str(e), "status_code": 500, "type": "INTERNAL_ERROR"}

    async def get_media_id_from_attachment(self, attachment_id: str) -> Optional[str]:
        """
        Extract the Media Services UUID from the redirect of the attachment content URL.
        Includes class-level caching to minimize redundant HTTP requests.
        """
        # Check cache first
        if attachment_id in JiraClient._media_id_cache:
            return JiraClient._media_id_cache[attachment_id]

        current_base = self.fallback_url if self.fallback_url else self.base_url
        url = f"{current_base}/rest/api/3/attachment/content/{attachment_id}"
        
        credentials = base64.b64encode(f"{self.api_email}:{self.api_token}".encode('utf-8')).decode('utf-8')
        headers = {
            "Authorization": f"Basic {credentials}",
            "X-Atlassian-Token": "no-check"
        }
        
        try:
            logger.info(f"Resolving Media ID for attachment {attachment_id} (Cache Miss)")
            # We use follow_redirects=False because we want to parse the Location header ourselves
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
                response = await self._execute_with_retry(
                    client=client,
                    method="GET",
                    url=url,
                    headers=headers
                )
                
                # Check for 429
                if response.status_code == 429:
                    raise HTTPException(
                        status_code=429,
                        detail="Service temporarily busy, please try again in a moment."
                    )
                
                # Check for Redirect
                if response.status_code in (301, 302, 303, 307, 308):
                    location = response.headers.get("Location", "")
                    # Location looks like: https://api.media.atlassian.com/file/[UUID]/binary?token=...
                    match = re.search(r'([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})', location)
                    if match:
                        uuid = match.group(1).lower()
                        # Store in cache
                        JiraClient._media_id_cache[attachment_id] = uuid
                        return uuid
                
                # If no redirect or no match, it might be a direct API response (less common)
                return None
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error resolving media ID for attachment {attachment_id}: {str(e)}")
            return None

    async def delete_attachment(self, attachment_id: str) -> Dict[str, Any]:
        """
        Delete a Jira attachment by its numeric ID.
        A 404 is treated as an already-deleted attachment (graceful success).
        """
        try:
            response = await self._make_request(
                "DELETE",
                f"/rest/api/3/attachment/{attachment_id}",
                force_basic=True,
            )
            if isinstance(response, dict) and response.get("error"):
                status_code = response.get("status_code")
                if status_code == 404:
                    return {"success": True, "already_deleted": True}
                return {"success": False, "error": response["error"], "status_code": status_code}
            return {"success": True}
        except Exception as e:
            logger.error(f"Error deleting attachment {attachment_id}: {str(e)}")
            return {"success": False, "error": str(e)}

    async def get_attachment_content(
        self,
        attachment_id: str,
        force_basic: bool = True
    ) -> tuple[Optional[bytes], Optional[str]]:
        """
        Fetch raw attachment content and its MIME type using Hybrid Auth.
        """
        current_base = self.base_url
        if force_basic and self.fallback_url:
            current_base = self.fallback_url
            logger.info(f"FALLBACK_MODE (Attachment): Using standard domain: {current_base}")
        
        url = f"{current_base}/rest/api/3/attachment/content/{attachment_id}"
        
        if force_basic:
            credentials = base64.b64encode(f"{self.api_email}:{self.api_token}".encode('utf-8')).decode('utf-8')
            auth_header = f"Basic {credentials}"
        else:
            auth_header = f"Bearer {self.api_token}"
            
        headers = {
            "Authorization": auth_header,
            "Accept": "*/*"
        }
        
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await self._execute_with_retry(
                    client=client,
                    method="GET",
                    url=url,
                    headers=headers,
                    follow_redirects=True
                )
                
                if response.status_code == 429:
                    raise HTTPException(
                        status_code=429,
                        detail="Service temporarily busy, please try again in a moment."
                    )
                
                if response.status_code >= 400:
                    logger.error(f"Failed to fetch Jira attachment {attachment_id} (Status {response.status_code})")
                    return None, None
                    
                content_type = response.headers.get("Content-Type", "application/octet-stream")
                return response.content, content_type
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error in get_attachment_content: {str(e)}")
            return None, None

    async def transition_issue(self, issue_key: str, transition_id: str) -> Dict[str, Any]:
        """
        Transition an issue to a new status
        """
        try:
            logger.info(f"Transitioning issue {issue_key} to status {transition_id}")
            data = {
                "transition": {
                    "id": transition_id
                }
            }
            
            response = await self._make_request(
                "POST",
                f"/rest/api/3/issue/{issue_key}/transitions",
                json_data=data
            )
            
            if "error" in response:
                return {"success": False, "error": response["error"]}
                
            return {"success": True}
        except Exception as e:
            logger.error(f"Error transitioning issue {issue_key}: {str(e)}")
            return {"success": False, "error": str(e)}

    async def get_jira_metadata(self, project_key: Optional[str] = None) -> Dict[str, Any]:
        """
        Fetches metadata like statuses, priorities, assignees, organizations, request types, and products from JIRA.
        If project_key is provided, fetches only statuses relevant to that project.
        """
        try:
            import asyncio
            pk = project_key or settings.JIRA_PROJECT_KEY
            sd_id = settings.JIRA_SERVICE_DESK_ID
            prod_field = settings.JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD or "customfield_10288"

            # Fetch Statuses & Priorities along with assignees, organizations, request types, and JSM request type fields concurrently
            status_task = self._make_request("GET", f"/rest/api/3/project/{pk}/statuses") if pk else self._make_request("GET", "/rest/api/3/status")
            assignees_task = self.get_assignable_users(pk)
            orgs_task = self.get_service_desk_organizations(sd_id)
            req_types_task = self.get_service_desk_request_types(sd_id)
            fields_task = self.get_service_desk_request_type_fields(sd_id, settings.JIRA_SUPPORT_REQUEST_TYPE_ID or "104")

            status_resp, assignees_resp, orgs_resp, req_types_resp, fields_resp = await asyncio.gather(
                status_task, assignees_task, orgs_task, req_types_task, fields_task,
                return_exceptions=True
            )

            for r in [status_resp, assignees_resp, orgs_resp, req_types_resp, fields_resp]:
                if isinstance(r, HTTPException):
                    raise r

            # Handle Statuses
            statuses = set()
            if isinstance(status_resp, list):
                if pk:
                    # Project endpoint returns: [{"statuses": [{"name": "..."}]}]
                    for issue_type in status_resp:
                        for s in issue_type.get("statuses", []):
                            if s.get("name"): statuses.add(s.get("name"))
                else:
                    # Global endpoint returns: [{"name": "..."}]
                    for s in status_resp:
                        if s.get("name"): statuses.add(s.get("name"))
            
            # Handle Priorities via JSM request type fields
            priorities = set()
            if isinstance(fields_resp, dict) and "requestTypeFields" in fields_resp:
                priority_field = next((f for f in fields_resp.get("requestTypeFields", []) if f.get("fieldId") == "priority"), None)
                if priority_field:
                    valid_values = priority_field.get("validValues", [])
                    for i, val in enumerate(valid_values):
                        label_name = val.get("label") or val.get("name")
                        if label_name:
                            priorities.add(f"{i+1}-{label_name}")

            # Handle Assignees
            assignees = set()
            if isinstance(assignees_resp, list):
                for u in assignees_resp:
                    if u.get("displayName") and u.get("accountId"):
                        assignees.add(f"{u.get('displayName')}:{u.get('accountId')}")

            # Handle Organizations
            organizations = set()
            if isinstance(orgs_resp, dict) and "values" in orgs_resp:
                for org in orgs_resp.get("values", []):
                    if org.get("name"): organizations.add(org.get("name"))

            # Handle Request Types
            request_types = set()
            if isinstance(req_types_resp, dict) and req_types_resp.get("success"):
                for rt in req_types_resp.get("data", []):
                    if rt.get("name"): request_types.add(rt.get("name"))

            # Handle Products via JSM validValues
            products = set()
            product_l2s = set()
            if isinstance(fields_resp, dict) and "requestTypeFields" in fields_resp:
                hierarchy_field = next((f for f in fields_resp.get("requestTypeFields", []) if f.get("fieldId") == prod_field), None)
                if hierarchy_field:
                    valid_values = hierarchy_field.get("validValues", [])
                    for val in valid_values:
                        p_name = val.get("label") or val.get("value")
                        if p_name: products.add(p_name)
                        for child in val.get("children", []):
                            c_name = child.get("label") or child.get("value") or child.get("name")
                            if c_name: product_l2s.add(c_name)

            return {
                "success": True,
                "statuses": sorted(list(statuses)),
                "priorities": sorted(list(priorities)),
                "assignees": sorted(list(assignees)),
                "organizations": sorted(list(organizations)),
                "requestTypes": sorted(list(request_types)),
                "products": sorted(list(products)),
                "productL2s": sorted(list(product_l2s)),
            }
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error fetching JIRA metadata: {str(e)}")
            return {"success": False, "error": str(e)}

    async def get_ticket_transitions(self, issue_key: str) -> List[Dict[str, Any]]:
        """
        Get available transitions for an issue
        """
        try:
            logger.info(f"Fetching transitions for issue {issue_key}")
            response = await self._make_request(
                "GET",
                f"/rest/api/3/issue/{issue_key}/transitions"
            )
            
            if "error" in response:
                return {"success": False, "error": response["error"]}
                
            return {
                "success": True,
                "transitions": response.get("transitions", [])
            }
        except Exception as e:
            logger.error(f"Error fetching transitions for issue {issue_key}: {str(e)}")
            return {"success": False, "error": str(e)}
    

    def get_cloud_id(self) -> Optional[str]:
        """Extract cloudId from base_url."""
        match = re.search(r'/ex/jira/([a-f0-9-]+)', self.base_url)
        if match:
            return match.group(1)
        return None

    def _select_fallback_project_forms(
        self,
        all_project_forms: List[Dict[str, Any]],
        request_type_id: str,
    ) -> List[Dict[str, Any]]:
        """Select candidate project forms by request type or configured form ID."""
        if not all_project_forms:
            return []

        req_id = str(request_type_id or "")
        gf_req_id = getattr(settings, "JIRA_GF_EVAL_REQUEST_TYPE_ID", None)
        training_req_id = getattr(settings, "JIRA_TRAINING_REQUEST_TYPE_ID", None)

        if gf_req_id and req_id == str(gf_req_id):
            gf_form_id = getattr(settings, "JIRA_GF_EVAL_FORM_ID", None)
            forms = [
                f for f in all_project_forms
                if "gf" in f.get("name", "").lower()
                or (gf_form_id and str(f.get("id") or f.get("formId") or "") == str(gf_form_id))
            ]
        elif training_req_id and req_id == str(training_req_id):
            training_form_id = getattr(settings, "JIRA_TRAINING_FORM_ID", None)
            forms = [
                f for f in all_project_forms
                if "training" in f.get("name", "").lower()
                or (training_form_id and str(f.get("id") or f.get("formId") or "") == str(training_form_id))
            ]
            if not forms:
                logger.warning(
                    f"No matching training form found in project forms for request type {request_type_id}; "
                    "skipping unrelated fallback form."
                )
            return forms
        else:
            forms = [f for f in all_project_forms if "eval" in f.get("name", "").lower()]

        return forms if forms else [all_project_forms[0]]

    async def get_jsm_request_type_form_design(self, request_type_id: str, form_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        """
        Fetch the design of the form associated with a request type or specific form ID.
        Falls back to project-based discovery if request-type mapping is unavailable.
        """
        try:
            cloud_id = self.get_cloud_id()
            if not cloud_id:
                return None

            forms_api_url = settings.JIRA_FORMS_API_URL.format(cloud_id=cloud_id)
            credentials = base64.b64encode(f"{self.api_email}:{self.api_token}".encode('utf-8')).decode('utf-8')
            headers = {
                "Authorization": f"Basic {credentials}",
                "Accept": "application/json"
            }

            # Check if explicit form_id is provided or configured for GF Eval Request
            target_form_id = form_id
            if not target_form_id:
                gf_req_id = settings.JIRA_GF_EVAL_REQUEST_TYPE_ID
                training_req_id = getattr(settings, "JIRA_TRAINING_REQUEST_TYPE_ID", None)
                if gf_req_id and request_type_id == gf_req_id:
                    target_form_id = getattr(settings, "JIRA_GF_EVAL_FORM_ID", None)
                elif training_req_id and request_type_id == str(training_req_id):
                    target_form_id = getattr(settings, "JIRA_TRAINING_FORM_ID", None)


            async with httpx.AsyncClient(timeout=30.0) as client:
                # If explicit form_id is known, fetch its design directly
                if target_form_id:
                    design_url = f"{forms_api_url}/project/{settings.JIRA_PROJECT_KEY or 'UN'}/form/{target_form_id}"
                    design_response = await self._execute_with_retry(
                        client=client,
                        method="GET",
                        url=design_url,
                        headers=headers
                    )
                    if design_response.status_code == 200:
                        data = design_response.json()
                        return data.get("design") or data

                    design_url_alt = f"{forms_api_url}/form/{target_form_id}/design"
                    design_response_alt = await self._execute_with_retry(
                        client=client,
                        method="GET",
                        url=design_url_alt,
                        headers=headers
                    )
                    if design_response_alt.status_code == 200:
                        data = design_response_alt.json()
                        return data.get("design") or data

                # 1. Try to get forms directly associated with the request type
                url = f"{forms_api_url}/requestType/{request_type_id}/form"
                response = await self._execute_with_retry(
                    client=client,
                    method="GET",
                    url=url,
                    headers=headers
                )
                if response.status_code == 429:
                    raise HTTPException(
                        status_code=429,
                        detail="Service temporarily busy, please try again in a moment."
                    )

                forms = []
                if response.status_code == 200:
                    forms = response.json()
                else:
                    logger.warning(f"Request-type based form discovery failed ({response.status_code}). Trying project-based fallback.")

                # 2. Fallback: Search all forms in the project if no form is linked to the request type
                if not forms:
                    project_key = settings.JIRA_PROJECT_KEY or "UN"
                    project_url = f"{forms_api_url}/project/{project_key}/form"
                    project_response = await self._execute_with_retry(
                        client=client,
                        method="GET",
                        url=project_url,
                        headers=headers
                    )
                    if project_response.status_code == 429:
                        raise HTTPException(
                            status_code=429,
                            detail="Service temporarily busy, please try again in a moment."
                        )

                    if project_response.status_code == 200:
                        forms = self._select_fallback_project_forms(project_response.json(), request_type_id)
                    else:
                        logger.error(f"Project-based form discovery failed: {project_response.status_code}")

                if not forms:
                    logger.warning(f"No forms found for request type {request_type_id} or project.")
                    return None

                # 3. Get the design of the selected form
                selected_form_id = forms[0].get("id") or forms[0].get("formId")
                if not selected_form_id:
                    logger.warning(f"Selected form for request type {request_type_id} is missing an id.")
                    return None

                # Note: JSM Forms API returns the design nested in the form metadata if fetched directly
                design_url = f"{forms_api_url}/project/{settings.JIRA_PROJECT_KEY or 'UN'}/form/{selected_form_id}"

                design_response = await self._execute_with_retry(
                    client=client,
                    method="GET",
                    url=design_url,
                    headers=headers
                )
                if design_response.status_code == 429:
                    raise HTTPException(
                        status_code=429,
                        detail="Service temporarily busy, please try again in a moment."
                    )
                
                if design_response.status_code != 200:
                    # Try the other design URL format if project-based one fails
                    design_url = f"{forms_api_url}/form/{selected_form_id}/design"
                    design_response = await self._execute_with_retry(
                        client=client,
                        method="GET",
                        url=design_url,
                        headers=headers
                    )
                    if design_response.status_code == 429:
                        raise HTTPException(
                            status_code=429,
                            detail="Service temporarily busy, please try again in a moment."
                        )

                if design_response.status_code != 200:
                    logger.error(f"Failed to fetch design for form {selected_form_id}: {design_response.status_code}")
                    return None
                
                data = design_response.json()
                # The project-based URL returns the whole form object including 'design'
                result = data.get("design") if "design" in data else data
                # Embed the resolved formId so callers (e.g. submit_jsm_form) can use it without re-querying
                if isinstance(result, dict):
                    result["_resolvedFormId"] = str(selected_form_id)
                return result
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error in get_request_type_form_design: {str(e)})")
            return None


    async def get_jsm_forms_data(self, issue_key: str) -> Optional[Dict[str, Any]]:
        """
        Fetch JSM (ProForma) form data for an issue.
        Uses the /jira/forms/cloud/{cloudId}/issue/{key}/form endpoint.
        """
        try:
            cloud_id = self.get_cloud_id()
            if not cloud_id:
                logger.warning(f"Could not extract cloudId from base_url: {self.base_url}")
                return None
            
            # Use direct Atlassian API domain (avoid /ex/jira gateway prefix for forms)
            forms_api_url = settings.JIRA_FORMS_API_URL.format(cloud_id=cloud_id)
            credentials = base64.b64encode(f"{self.api_email}:{self.api_token}".encode('utf-8')).decode('utf-8')
            headers = {
                "Authorization": f"Basic {credentials}",
                "Accept": "application/json"
            }

            async with httpx.AsyncClient(timeout=30.0) as client:
                # 2. Get list of forms for the issue
                url = f"{forms_api_url}/issue/{issue_key}/form"
                response = await self._execute_with_retry(
                    client=client,
                    method="GET",
                    url=url,
                    headers=headers
                )
                
                if response.status_code == 429:
                    raise HTTPException(
                        status_code=429,
                        detail="Service temporarily busy, please try again in a moment."
                    )
                
                if response.status_code != 200:
                    logger.error(f"Failed to fetch forms list for {issue_key}: {response.status_code}")
                    return None
                
                forms_list = response.json()
                if not isinstance(forms_list, list) or not forms_list:
                    return None
                
                # 3. Fetch details for each form and aggregate answers
                all_form_data = {}
                for form_meta in forms_list:
                    form_id = form_meta.get("id")
                    if not form_id:
                        continue
                    
                    detail_url = f"{forms_api_url}/issue/{issue_key}/form/{form_id}"
                    detail_resp = await self._execute_with_retry(
                        client=client,
                        method="GET",
                        url=detail_url,
                        headers=headers
                    )
                    
                    if detail_resp.status_code == 429:
                        raise HTTPException(
                            status_code=429,
                            detail="Service temporarily busy, please try again in a moment."
                        )
                    
                    if detail_resp.status_code != 200:
                        continue
                    
                    form_detail = detail_resp.json()
                    design = form_detail.get("design", {})
                    state = form_detail.get("state", {})
                    questions = design.get("questions", {})
                    answers = state.get("answers", {})
                    
                    for q_id, q in questions.items():
                        # Extract label and include ID if it's different (e.g. [1] Label)
                        label = q.get("description") or q.get("label")
                        if q.get("label") and q.get("description") and q.get("label") != q.get("description"):
                            label = f"[{q.get('label')}] {q.get('description')}"
                         
                        if not label:
                            continue
                        
                        ans = answers.get(q_id, {})
                        # Extract value based on answer type
                        val = ans.get("text") or ans.get("date") or ans.get("number")
                        
                        # Handle ADF (Atlassian Document Format) for rich text/paragraph fields
                        if val is None and isinstance(ans.get("adf"), dict):
                            def extract_text(node):
                                if not node: return ""
                                if isinstance(node, list): return " ".join([extract_text(n) for n in node])
                                if node.get("type") == "text": return node.get("text", "")
                                return extract_text(node.get("content", []))
                            val = extract_text(ans.get("adf")).strip()

                        # Handle choice-based answers (e.g. Yes/No, Radio, Dropdown)
                        if val is None and "choices" in ans:
                            choices = ans.get("choices", [])
                            q_choices_list = q.get("choices", [])
                            choice_map = {str(c.get("id")): c.get("label") for c in q_choices_list}
                            
                            if isinstance(choices, list):
                                resolved = [str(choice_map.get(str(c), c)) for c in choices]
                                val = ", ".join(resolved)
                            else:
                                val = str(choice_map.get(str(choices), choices))
                        
                        if val is not None:
                            all_form_data[label] = val
            
            return all_form_data
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error fetching forms data for {issue_key}: {str(e)}")
            return None

    async def get_jsm_request_type_form_id(self, request_type_id: str) -> Optional[str]:
        """
        Dynamically fetch the Form Template ID linked to a given Request Type in Jira Cloud.
        Uses the same two-step discovery logic as get_jsm_request_type_form_design.
        """
        try:
            cloud_id = self.get_cloud_id()
            if not cloud_id or not request_type_id:
                return None

            forms_api_url = settings.JIRA_FORMS_API_URL.format(cloud_id=cloud_id)
            credentials = base64.b64encode(f"{self.api_email}:{self.api_token}".encode('utf-8')).decode('utf-8')
            headers = {
                "Authorization": f"Basic {credentials}",
                "Accept": "application/json"
            }

            async with httpx.AsyncClient(timeout=30.0) as client:
                # Step 1: Try request-type-based form discovery
                url = f"{forms_api_url}/requestType/{request_type_id}/form"
                response = await self._execute_with_retry(client=client, method="GET", url=url, headers=headers)
                forms = []
                if response.status_code == 200:
                    forms = response.json()
                else:
                    logger.warning(f"Request-type form lookup failed ({response.status_code}) for requestType {request_type_id}. Trying project-based fallback.")

                # Step 2: Fallback — scan all project forms and match by name (same as get_jsm_request_type_form_design)
                if not forms:
                    project_key = settings.JIRA_PROJECT_KEY or "UN"
                    project_url = f"{forms_api_url}/project/{project_key}/form"
                    project_response = await self._execute_with_retry(client=client, method="GET", url=project_url, headers=headers)
                    if project_response.status_code == 200:
                        forms = self._select_fallback_project_forms(project_response.json(), request_type_id)

                if forms and isinstance(forms, list) and len(forms) > 0:
                    form_id_found = str(forms[0].get("id") or forms[0].get("formId") or "")
                    if form_id_found:
                        logger.info(f"Dynamically discovered Form ID {form_id_found} for Request Type {request_type_id}")
                        return form_id_found

            return None
        except Exception as e:
            logger.warning(f"Failed to dynamically fetch form ID for requestType {request_type_id}: {e}")
            return None


    async def submit_jsm_form(self, issue_key: str, answers: Dict[str, Any], form_template_id: Optional[str] = None, request_type_id: Optional[str] = None) -> bool:
        """
        Submit (store) ProForma form answers for a given issue.
        Dynamically fetches the form template from Jira Cloud if not already attached.
        """
        try:
            cloud_id = self.get_cloud_id()
            if not cloud_id:
                return False

            forms_api_url = settings.JIRA_FORMS_API_URL.format(cloud_id=cloud_id)
            credentials = base64.b64encode(f"{self.api_email}:{self.api_token}".encode('utf-8')).decode('utf-8')
            headers = {
                "Authorization": f"Basic {credentials}",
                "Content-Type": "application/json",
                "Accept": "application/json"
            }

            async with httpx.AsyncClient(timeout=30.0) as client:
                # 1. Find existing forms for the issue
                list_url = f"{forms_api_url}/issue/{issue_key}/form"
                list_resp = await client.get(list_url, headers=headers)
                
                forms = []
                if list_resp.status_code == 200:
                    forms = list_resp.json()

                target_form_id = None
                if forms and isinstance(forms, list) and len(forms) > 0:
                    target_form_id = forms[0].get("id")
                else:
                    # Form is not yet attached to issue; dynamically resolve template_id
                    template_id = form_template_id
                    if not template_id:
                        gf_req_id = getattr(settings, "JIRA_GF_EVAL_REQUEST_TYPE_ID", None)
                        if not request_type_id or (gf_req_id and str(request_type_id) == str(gf_req_id)):
                            template_id = getattr(settings, "JIRA_GF_EVAL_FORM_ID", None)
                    if not template_id and request_type_id:
                        template_id = await self.get_jsm_request_type_form_id(request_type_id)

                    if template_id:
                        logger.info(f"Attempting to attach ProForma form template {template_id} to issue {issue_key}")
                        attach_url = f"{forms_api_url}/issue/{issue_key}/form"

                        # Jira Forms API requires: POST /issue/{key}/form { "formTemplate": { "id": "<uuid>" } }
                        attach_payload = {"formTemplate": {"id": str(template_id)}}
                        try:
                            attach_resp = await client.post(attach_url, headers=headers, json=attach_payload)
                            logger.info(f"Attach form response: status={attach_resp.status_code}, body={attach_resp.text[:200]}")
                            if attach_resp.status_code in (200, 201):
                                attached_data = attach_resp.json()
                                target_form_id = attached_data.get("id") or str(template_id)
                        except Exception as attach_err:
                            logger.warning(f"Error attaching form template {template_id}: {attach_err}")


                        if not target_form_id:
                            # Retry GET — JSM may have auto-attached the form asynchronously
                            list_resp_retry = await client.get(list_url, headers=headers)
                            if list_resp_retry.status_code == 200:
                                retry_forms = list_resp_retry.json()
                                if retry_forms and isinstance(retry_forms, list) and len(retry_forms) > 0:
                                    target_form_id = retry_forms[0].get("id")


                if not target_form_id:
                    logger.warning(f"No forms found attached to {issue_key}. Cannot submit answers.")
                    return False

                
                # 2. Submit answers to the form
                submit_url = f"{forms_api_url}/issue/{issue_key}/form/{target_form_id}"
                payload = {"answers": answers}
                submit_resp = await client.put(submit_url, headers=headers, json=payload)
                
                if submit_resp.status_code in (200, 204):
                    logger.info(f"Successfully submitted form {target_form_id} for {issue_key}")
                    return True
                else:
                    logger.error(f"Failed to submit form {target_form_id} for {issue_key}: {submit_resp.status_code} - {submit_resp.text}")
                    return False

        except Exception as e:
            logger.error(f"Exception in submit_form for {issue_key}: {str(e)}")
            return False


    async def get_linked_issues(self, issue_key: str, exclude_restricted: bool = False) -> Dict[str, Any]:
        """
        Fetch all linked issues for a given issue key.
        Step 1: GET /rest/api/3/issue/{key}?fields=issuelinks → extract linked issue keys
        Step 2: JQL batch search for all linked keys → get summary, issuetype, created, status, priority
        Note: 'created' is available when fetching a linked issue directly but NOT in the parent's
              nested issuelinks sub-objects. Hence the 2-step approach.
        """
        try:
            logger.info(f"Fetching linked issues for {issue_key}")
            parent_fields = ["issuelinks", "labels"]
            if SITEID_CUSTOM_FIELD:
                parent_fields.append(SITEID_CUSTOM_FIELD)
            if ORGANIZATIONS_CUSTOM_FIELD:
                parent_fields.append(ORGANIZATIONS_CUSTOM_FIELD)

            response = await self._make_request(
                "GET",
                f"/rest/api/3/issue/{issue_key}",
                params={"fields": ",".join(parent_fields)},
                force_basic=False
            )

            if isinstance(response, dict) and "error" in response:
                status_code = response.get("status_code", 500)
                return {"success": False, "status_code": status_code, "error": response["error"]}

            fields = response.get("fields", {})

            # Check if parent ticket is restricted
            parent_labels = fields.get("labels") or []
            if exclude_restricted and RESTRICTED_LABEL in parent_labels:
                logger.warning(
                    f"Attempted access to restricted ticket {issue_key} with exclude_restricted=True"
                )
                return {"success": False, "status_code": 404, "error": "Ticket not found"}
            raw_links = fields.get("issuelinks", [])

            # Extract parent siteId and organization for inheritance if linked issue lacks them
            parent_site_id = ""
            if SITEID_CUSTOM_FIELD:
                raw_site = fields.get(SITEID_CUSTOM_FIELD)
                if isinstance(raw_site, list):
                    parent_site_id = ", ".join(str(s) for s in raw_site)
                elif isinstance(raw_site, str):
                    parent_site_id = raw_site.strip()
                elif raw_site:
                    parent_site_id = str(raw_site)

            parent_org = ""
            orgs_val = fields.get(ORGANIZATIONS_CUSTOM_FIELD) or fields.get("Organizations", [])
            if isinstance(orgs_val, list):
                names = [o.get("name") if isinstance(o, dict) else str(o) for o in orgs_val]
                parent_org = ", ".join(n for n in names if n)
            elif isinstance(orgs_val, str):
                parent_org = orgs_val

            logger.info(f"Found {len(raw_links)} raw issuelinks for {issue_key}")

            if not raw_links:
                return {"success": True, "linked_issues": [], "total": 0}

            # Build a lookup: linked_key -> link metadata
            link_meta: Dict[str, Dict] = {}
            for link in raw_links:
                if not is_relates_link(link):
                    continue
                for direction in ("inwardIssue", "outwardIssue"):
                    related = link.get(direction)
                    if not related:
                        continue
                    key = related.get("key", "")
                    if not key or key == issue_key:
                        continue
                    link_meta[key] = {
                        "linkType": (link.get("type") or {}).get("name", "Relates"),
                        "direction": direction.replace("Issue", ""),
                    }

            if not link_meta:
                return {"success": True, "linked_issues": [], "total": 0}

            # Step 2: Fetch each linked issue individually (concurrent)
            linked_keys = list(link_meta.keys())
            logger.info(f"Fetching individual issue details for linked keys: {linked_keys}")

            fetch_fields = ["summary", "issuetype", "created", "status", "priority", "labels", "Organizations"]
            if SITEID_CUSTOM_FIELD:
                fetch_fields.append(SITEID_CUSTOM_FIELD)
            if ORGANIZATIONS_CUSTOM_FIELD and ORGANIZATIONS_CUSTOM_FIELD not in fetch_fields:
                fetch_fields.append(ORGANIZATIONS_CUSTOM_FIELD)
            if OCCURRED_AT_CUSTOM_FIELD and OCCURRED_AT_CUSTOM_FIELD not in fetch_fields:
                fetch_fields.append(OCCURRED_AT_CUSTOM_FIELD)
            fetch_fields_str = ",".join(fetch_fields)

            async def fetch_issue(key: str) -> Dict[str, Any]:
                return await self._make_request(
                    "GET",
                    f"/rest/api/3/issue/{key}",
                    params={"fields": fetch_fields_str},
                    force_basic=False
                )

            issue_responses = await asyncio.gather(
                *[fetch_issue(k) for k in linked_keys],
                return_exceptions=True
            )

            linked = []
            for key, resp in zip(linked_keys, issue_responses):
                if isinstance(resp, Exception):
                    logger.warning(f"Error fetching linked issue {key}: {resp}")
                    continue
                if isinstance(resp, dict) and "error" in resp:
                    logger.warning(f"Jira error for linked issue {key}: {resp['error']}")
                    continue

                f = resp.get("fields", {})
                linked_labels = f.get("labels") or []
                if exclude_restricted and RESTRICTED_LABEL in linked_labels:
                    logger.info(f"Excluding restricted linked issue {key}")
                    continue

                raw_created = f.get("created", "")
                date_created = raw_created[:10] if raw_created else ""

                # Extract siteId for linked issue or fall back to parent
                item_site_id = parent_site_id
                if SITEID_CUSTOM_FIELD and f.get(SITEID_CUSTOM_FIELD):
                    s_val = f.get(SITEID_CUSTOM_FIELD)
                    if isinstance(s_val, list):
                        item_site_id = ", ".join(str(s) for s in s_val)
                    elif isinstance(s_val, str):
                        item_site_id = s_val.strip()
                    elif s_val:
                        item_site_id = str(s_val)

                # Extract organization for linked issue or fall back to parent for R&D issues
                item_org = ""
                o_val = f.get(ORGANIZATIONS_CUSTOM_FIELD) or f.get("Organizations")
                if o_val:
                    if isinstance(o_val, list):
                        names = [o.get("name") if isinstance(o, dict) else str(o) for o in o_val]
                        item_org = ", ".join(n for n in names if n)
                    elif isinstance(o_val, str):
                        item_org = o_val
                elif not is_portal_or_un_ticket(key):
                    item_org = parent_org

                occurred_at_val = _extract_option_value(f.get(OCCURRED_AT_CUSTOM_FIELD)) if OCCURRED_AT_CUSTOM_FIELD else ""

                meta = link_meta.get(key, {})
                linked.append({
                    "id": key,
                    "jiraId": key,
                    "supportRequestId": issue_key,
                    "supportRequestNumber": re.sub(r'^[A-Z]+-', '', issue_key),
                    "title": f.get("summary", ""),
                    "issueType": (f.get("issuetype") or {}).get("name", ""),
                    "status": (f.get("status") or {}).get("name", ""),
                    "priority": (f.get("priority") or {}).get("name", ""),
                    "dateCreated": date_created,
                    "siteId": item_site_id or "",
                    "organization": item_org or "",
                    "occurredAt": occurred_at_val,
                    "occurred_at": occurred_at_val,
                    "linkType": meta.get("linkType", ""),
                    "direction": meta.get("direction", ""),
                    "parentTickets": [issue_key],
                    "url": f"{self.browse_base_url}/{key}"
                })

            logger.info(f"Returning {len(linked)} linked issues for {issue_key}")
            return {
                "success": True,
                "linked_issues": linked,
                "total": len(linked)
            }
        except Exception as e:
            logger.error(f"Error fetching linked issues for {issue_key}: {str(e)}")
            logger.error(traceback.format_exc())
            return {"success": False, "error": str(e)}

    async def get_all_linked_issues(
        self,
        projects: Optional[Union[str, List[str]]] = None,
        site_ids: Optional[List[str]] = None,
        max_results: Optional[int] = None,
        exclude_restricted: bool = False
    ) -> Dict[str, Any]:
        """
        Fetch all linked issues across tickets in project(s), optionally filtered by site_ids.
        Rows are expanded per (support request, linked issue, site ID) combination.
        Uses pagination to retrieve all matching parent tickets across pages.
        """
        try:
            if not projects:
                proj_list = [settings.JIRA_PROJECT_KEY or "UN"]
            elif isinstance(projects, str):
                proj_list = [projects]
            else:
                proj_list = list(projects)

            projects_str = ", ".join(f'"{p}"' for p in proj_list)

            # Check site_ids
            has_sites_filter = site_ids is not None
            clean_sites = [s.strip() for s in site_ids if s and s.strip().lower() != "all"] if has_sites_filter else []

            if has_sites_filter and len(clean_sites) == 0:
                # Filter applied but 0 allowed sites for user
                return {"success": True, "linked_issues": [], "total": 0}

            restricted_clause = f' AND (labels IS EMPTY OR labels != "{RESTRICTED_LABEL}")' if exclude_restricted else ""

            if clean_sites and SITEID_CUSTOM_FIELD:
                site_clauses = [f'{SITEID_CUSTOM_FIELD} ~ "{sid}"' for sid in clean_sites]
                # Note: In Jira Cloud, combining `issueLinkType is not EMPTY` with custom field ~ search
                # fails with 0 results due to search index intersection. We query without it, then filter in Python.
                parent_jql = f"project IN ({projects_str}) AND ({' OR '.join(site_clauses)}){restricted_clause} ORDER BY updated DESC"
            else:
                parent_jql = f"project IN ({projects_str}) AND issueLinkType is not EMPTY{restricted_clause} ORDER BY updated DESC"

            logger.info(f"get_all_linked_issues parent JQL: {parent_jql}")

            parent_fields = ["key", "issuelinks", "labels"]
            if SITEID_CUSTOM_FIELD:
                parent_fields.append(SITEID_CUSTOM_FIELD)
            if ORGANIZATIONS_CUSTOM_FIELD:
                parent_fields.append(ORGANIZATIONS_CUSTOM_FIELD)

            all_issues = []
            page_token = None
            start_at = 0
            page_size = 100
            seen_tokens = set()
            seen_parent_keys = set()

            while True:
                body: Dict[str, Any] = {
                    "jql": parent_jql,
                    "maxResults": page_size,
                    "fields": parent_fields
                }
                if page_token:
                    body["nextPageToken"] = page_token
                elif start_at > 0:
                    body["startAt"] = start_at

                parent_res = await self._make_request(
                    "POST",
                    "/rest/api/3/search/jql",
                    json_data=body,
                    force_basic=False
                )

                if isinstance(parent_res, dict) and "error" in parent_res:
                    return {"success": False, "error": parent_res["error"]}

                if not isinstance(parent_res, dict):
                    break

                page_issues = parent_res.get("issues", [])
                if not page_issues:
                    break

                for issue in page_issues:
                    issue_key = issue.get("key")
                    if issue_key and issue_key in seen_parent_keys:
                        continue
                    if issue_key:
                        seen_parent_keys.add(issue_key)
                    all_issues.append(issue)

                # Cursor-based pagination (Jira Cloud /rest/api/3/search/jql uses nextPageToken)
                new_token = parent_res.get("nextPageToken")
                is_last = parent_res.get("isLast")
                total = parent_res.get("total")

                if new_token:
                    if new_token in seen_tokens:
                        logger.warning(f"Duplicate nextPageToken {new_token} encountered in get_all_linked_issues; stopping pagination.")
                        break
                    seen_tokens.add(new_token)
                    page_token = new_token
                elif is_last is True:
                    break
                elif total is not None and len(all_issues) >= total:
                    break
                elif is_last is False and total is not None and len(all_issues) < total:
                    start_at += len(page_issues)
                elif len(page_issues) < page_size:
                    # Received fewer issues than requested and no next token; end reached
                    break
                else:
                    break

            logger.info(f"Fetched {len(all_issues)} total parent issues matching JQL across all pages")

            # Filter in Python for tickets that actually have issue links (and exclude restricted if requested)
            parent_issues = [
                i for i in all_issues
                if len(i.get("fields", {}).get("issuelinks", [])) > 0
                and not (exclude_restricted and RESTRICTED_LABEL in (i.get("fields", {}).get("labels") or []))
            ]
            if not parent_issues:
                return {"success": True, "linked_issues": [], "total": 0}

            # Collect all unique linked issue keys
            unique_linked_keys = set()
            for p_issue in parent_issues:
                pkey = p_issue.get("key", "")
                for link in p_issue.get("fields", {}).get("issuelinks", []):
                    if not is_relates_link(link):
                        continue
                    for direction in ("inwardIssue", "outwardIssue"):
                        related = link.get(direction)
                        if related and related.get("key") and related.get("key") != pkey:
                            lkey = related.get("key")
                            unique_linked_keys.add(lkey)

            if not unique_linked_keys:
                return {"success": True, "linked_issues": [], "total": 0}

            # Batch fetch details for all unique linked keys in chunks of 50
            unique_keys_list = list(unique_linked_keys)
            detail_fields = ["summary", "issuetype", "created", "status", "priority", "labels"]
            if OCCURRED_AT_CUSTOM_FIELD and OCCURRED_AT_CUSTOM_FIELD not in detail_fields:
                detail_fields.append(OCCURRED_AT_CUSTOM_FIELD)
            chunk_size = 50
            chunks = [unique_keys_list[i:i + chunk_size] for i in range(0, len(unique_keys_list), chunk_size)]

            async def fetch_chunk(chunk: List[str]) -> List[Dict[str, Any]]:
                keys_clause = ", ".join(chunk)
                resp = await self._make_request(
                    "POST",
                    "/rest/api/3/search/jql",
                    json_data={
                        "jql": f"key IN ({keys_clause})",
                        "maxResults": len(chunk),
                        "fields": detail_fields
                    },
                    force_basic=False
                )
                if isinstance(resp, dict) and "issues" in resp:
                    return resp["issues"]
                return []

            chunk_results = await asyncio.gather(*[fetch_chunk(c) for c in chunks], return_exceptions=True)
            details_map: Dict[str, Dict[str, Any]] = {}
            for cr in chunk_results:
                if isinstance(cr, list):
                    for iss in cr:
                        details_map[iss.get("key")] = iss.get("fields", {})

            # Build rows expanded by (support request, linked issue, site ID)
            rows = []
            for p_issue in parent_issues:
                pkey = p_issue.get("key")
                pfields = p_issue.get("fields", {})

                # Extract site IDs from parent
                raw_site = pfields.get(SITEID_CUSTOM_FIELD) or ""
                if isinstance(raw_site, list):
                    sites = [str(s).strip() for s in raw_site if str(s).strip()]
                elif isinstance(raw_site, str):
                    sites = [s.strip() for s in raw_site.split(",") if s.strip()]
                else:
                    sites = [str(raw_site).strip()] if raw_site else []

                # If customer / site_ids filter provided, restrict to allowed sites
                if clean_sites:
                    clean_allowed_lower = [s.lower() for s in clean_sites]
                    matched = [s for s in sites if s.lower() in clean_allowed_lower]
                    if matched:
                        sites = matched
                    elif not sites:
                        sites = [""]
                if not sites:
                    sites = [""]

                # Extract parent organization
                p_orgs = []
                orgs_val = pfields.get(ORGANIZATIONS_CUSTOM_FIELD) or pfields.get("Organizations", [])
                if isinstance(orgs_val, list):
                    for o in orgs_val:
                        name = o.get("name") if isinstance(o, dict) else str(o)
                        if name:
                            p_orgs.append(name)
                elif isinstance(orgs_val, str) and orgs_val.strip():
                    p_orgs.append(orgs_val.strip())
                org_name = ", ".join(p_orgs)

                seen_p_links = set()
                for link in pfields.get("issuelinks", []):
                    if not is_relates_link(link):
                        continue
                    for direction in ("inwardIssue", "outwardIssue"):
                        related = link.get(direction)
                        if not related:
                            continue
                        lkey = related.get("key", "")
                        if not lkey or lkey == pkey:
                            continue
                        if is_portal_or_un_ticket(pkey) and is_portal_or_un_ticket(lkey):
                            continue
                        if lkey in seen_p_links:
                            continue
                        seen_p_links.add(lkey)

                        f = details_map.get(lkey, {})
                        if exclude_restricted and RESTRICTED_LABEL in (f.get("labels") or []):
                            continue

                        raw_created = f.get("created", "")
                        date_created = raw_created[:10] if raw_created else ""

                        occurred_at_val = _extract_option_value(f.get(OCCURRED_AT_CUSTOM_FIELD)) if OCCURRED_AT_CUSTOM_FIELD else ""

                        support_number = re.sub(r'^[A-Z]+-', '', pkey)
                        sites_str = ", ".join(s for s in sites if s)
                        row_id = f"{pkey}_{lkey}"
                        rows.append({
                            "id": row_id,
                            "supportRequestId": pkey,
                            "supportRequestNumber": support_number,
                            "jiraId": lkey,
                            "title": f.get("summary", ""),
                            "issueType": (f.get("issuetype") or {}).get("name", "Task"),
                            "status": (f.get("status") or {}).get("name", "Open"),
                            "priority": (f.get("priority") or {}).get("name", "Medium"),
                            "dateCreated": date_created,
                            "siteId": sites_str,
                            "organization": org_name,
                            "occurredAt": occurred_at_val,
                            "occurred_at": occurred_at_val,
                            "linkType": (link.get("type") or {}).get("name", "Relates"),
                            "direction": direction.replace("Issue", ""),
                            "parentTickets": [pkey],
                            "url": f"{self.browse_base_url}/{lkey}"
                        })

            logger.info(f"Returning {len(rows)} expanded linked requests across projects")
            return {
                "success": True,
                "linked_issues": rows,
                "total": len(rows)
            }
        except Exception as e:
            logger.error(f"Error getting all linked issues: {str(e)}")
            logger.error(traceback.format_exc())
            return {"success": False, "error": str(e)}

    async def delete_issue_link(self, link_id: str) -> Dict[str, Any]:
        """
        Delete an issue link by issue link ID.
        """
        try:
            logger.info(f"Deleting issue link {link_id}")
            response = await self._make_request(
                "DELETE",
                f"/rest/api/3/issueLink/{link_id}",
                force_basic=False
            )
            if isinstance(response, dict) and "error" in response:
                logger.warning(f"delete_issue_link with OAuth failed, retrying with force_basic=True: {response.get('error')}")
                fallback_res = await self._make_request(
                    "DELETE",
                    f"/rest/api/3/issueLink/{link_id}",
                    force_basic=True
                )
                if isinstance(fallback_res, dict) and "error" in fallback_res:
                    return {"success": False, "error": fallback_res["error"]}
            return {"success": True}
        except Exception as e:
            logger.error(f"Error deleting issue link {link_id}: {str(e)}")
            return {"success": False, "error": str(e)}

    async def unlink_issue_by_keys(self, issue_key_1: str, issue_key_2: str) -> Dict[str, Any]:
        """
        Find and delete issue link connecting issue_key_1 and issue_key_2.
        """
        try:
            project_prefix = settings.JIRA_PROJECT_KEY or "UN"
            k1 = (issue_key_1 or "").strip()
            if k1.isdigit():
                k1 = f"{project_prefix}-{k1}"

            k2 = (issue_key_2 or "").strip()
            if "_" in k2:
                k2 = k2.split("_")[-1]
            if k2.isdigit():
                k2 = f"{project_prefix}-{k2}"

            logger.info(f"Unlinking requests: {k1} and {k2}")

            # Try fetching links for k1 (first OAuth, then Basic auth fallback)
            response = await self._make_request(
                "GET",
                f"/rest/api/3/issue/{k1}",
                params={"fields": "issuelinks"},
                force_basic=False
            )
            if isinstance(response, dict) and "error" in response:
                response = await self._make_request(
                    "GET",
                    f"/rest/api/3/issue/{k1}",
                    params={"fields": "issuelinks"},
                    force_basic=True
                )

            link_to_delete = None
            if isinstance(response, dict) and "fields" in response:
                raw_links = response.get("fields", {}).get("issuelinks", [])
                for link in raw_links:
                    for direction in ("inwardIssue", "outwardIssue"):
                        related = link.get(direction)
                        if related and related.get("key", "").upper() == k2.upper():
                            link_to_delete = link.get("id")
                            break
                    if link_to_delete:
                        break

            # If not found on k1, try looking from k2's perspective
            if not link_to_delete:
                response2 = await self._make_request(
                    "GET",
                    f"/rest/api/3/issue/{k2}",
                    params={"fields": "issuelinks"},
                    force_basic=False
                )
                if isinstance(response2, dict) and "error" in response2:
                    response2 = await self._make_request(
                        "GET",
                        f"/rest/api/3/issue/{k2}",
                        params={"fields": "issuelinks"},
                        force_basic=True
                    )
                if isinstance(response2, dict) and "fields" in response2:
                    raw_links2 = response2.get("fields", {}).get("issuelinks", [])
                    for link in raw_links2:
                        for direction in ("inwardIssue", "outwardIssue"):
                            related = link.get(direction)
                            if related and related.get("key", "").upper() == k1.upper():
                                link_to_delete = link.get("id")
                                break
                        if link_to_delete:
                            break

            if not link_to_delete:
                error_msg = response.get("error") if (isinstance(response, dict) and "error" in response) else f"No active link found between {k1} and {k2}"
                return {"success": False, "error": error_msg}

            return await self.delete_issue_link(link_to_delete)
        except Exception as e:
            logger.error(f"Error unlinking {issue_key_1} and {issue_key_2}: {str(e)}")
            return {"success": False, "error": str(e)}


    async def create_core_issue(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """
        Create a new issue using the Core Jira API.
        """
        try:
            logger.info(f"Creating new core issue")
            response = await self._make_request(
                "POST",
                "/rest/api/3/issue",
                json_data=payload,
                force_basic=False
            )

            if isinstance(response, dict) and "error" in response:
                return {"success": False, "error": response["error"]}

            return {
                "success": True,
                "data": response
            }
        except Exception as e:
            logger.error(f"Error creating issue: {str(e)}")
            return {"success": False, "error": str(e)}

    async def link_issues(self, inward_issue_key: str, outward_issue_key: str, link_type_name: str = "Relates") -> Dict[str, Any]:
        """
        Link two issues together.
        """
        try:
            logger.info(f"Linking issue {inward_issue_key} to {outward_issue_key} with type {link_type_name}")
            payload = {
                "type": {"name": link_type_name},
                "inwardIssue": {"key": inward_issue_key},
                "outwardIssue": {"key": outward_issue_key}
            }
            response = await self._make_request(
                "POST",
                "/rest/api/3/issueLink",
                json_data=payload,
                force_basic=False
            )

            if isinstance(response, dict) and "error" in response:
                raw_error = str(response.get("error") or "")
                raw_lower = raw_error.lower()
                # Treat "already linked" variants as success (idempotent linking)
                if any(phrase in raw_lower for phrase in ("already linked", "already exists", "already relates", "link already exists")):
                    logger.info(
                        f"Issues {inward_issue_key} and {outward_issue_key} are already linked in Jira: {raw_error}"
                    )
                    return {"success": True, "alreadyLinked": True, "data": response}
                return {"success": False, "error": response["error"]}

            return {"success": True, "data": response}
        except Exception as e:
            logger.error(f"Error linking issues: {str(e)}")
            return {"success": False, "error": str(e)}

    async def get_issue_fields(self, issue_key: str, fields: List[str]) -> Dict[str, Any]:
        """
        Fetch specific fields (including custom fields and issuelinks) for an issue.
        """
        try:
            valid_fields = [f for f in fields if f]
            if not valid_fields:
                return {}
            response = await self._make_request(
                "GET",
                f"/rest/api/3/issue/{issue_key}",
                params={"fields": ",".join(valid_fields)},
                force_basic=False
            )
            if isinstance(response, dict) and "error" in response:
                response = await self._make_request(
                    "GET",
                    f"/rest/api/3/issue/{issue_key}",
                    params={"fields": ",".join(valid_fields)},
                    force_basic=True
                )
            if isinstance(response, dict) and "fields" in response:
                return response.get("fields") or {}
            return {}
        except Exception as e:
            logger.error(f"Error fetching fields for {issue_key}: {e}")
            return {}

    async def search_linkable_issues(
        self,
        query: str = "",
        current_issue_key: str = "",
        project_key: Optional[str] = None,
        limit: int = 20,
        exclude_restricted: bool = False,
        organization: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Search for Jira issues that can be linked to current_issue_key.
        Restricted strictly to the allowed projectOptions (from get_all_projects).
        Supports:
        - Specific project filter (project_key)
        - Full Jira issue URL (extracts key)
        - Issue key or prefix (e.g. NEWSCRUM, NEWSCRUM-, NEWSCRUM-8, SCRUM-14)
        - Empty query returns recently updated issues (Recently viewed)
        - Scoped to same organization for Support Requests / portal tickets
        """
        try:
            clean_org = (organization or "").strip()
            if clean_org in ("—", "None", "undefined"):
                clean_org = ""

            # 1. Restrict strictly to non-service-desk projectOptions
            all_proj_res = await self.get_all_projects()
            allowed_projects = []
            if all_proj_res.get("success") and all_proj_res.get("data"):
                allowed_projects = all_proj_res["data"]

            allowed_keys = [p.get("key") for p in allowed_projects if p.get("key")]
            portal_key = (getattr(settings, "JIRA_PROJECT_KEY", None) or "UN").upper()
            portal_keys = [k for k in [portal_key, "UN", "ATLPORTAL"] if k]
            for pk in portal_keys:
                if pk not in allowed_keys:
                    allowed_keys.append(pk)
            if not allowed_keys:
                return {"success": True, "issues": [], "total": 0}

            # Fetch already linked issues for current_issue_key to exclude them, and resolve organization if needed
            already_linked_keys = set()
            if current_issue_key:
                clean_ckey = current_issue_key.strip()
                if clean_ckey.isdigit():
                    prefix = getattr(settings, "JIRA_PROJECT_KEY", None) or "UN"
                    clean_ckey = f"{prefix}-{clean_ckey}"
                already_linked_keys.add(clean_ckey.upper())
                already_linked_keys.add(current_issue_key.strip().upper())

                fetch_parent_fields = ["issuelinks", "Organizations"]
                if ORGANIZATIONS_CUSTOM_FIELD and ORGANIZATIONS_CUSTOM_FIELD not in fetch_parent_fields:
                    fetch_parent_fields.append(ORGANIZATIONS_CUSTOM_FIELD)
                try:
                    p_res = await self._make_request(
                        "GET",
                        f"/rest/api/3/issue/{clean_ckey}",
                        params={"fields": ",".join(fetch_parent_fields)}
                    )
                    if isinstance(p_res, dict) and "fields" in p_res:
                        p_fields = p_res.get("fields", {}) or {}
                        for l in p_fields.get("issuelinks", []):
                            if "outwardIssue" in l and l["outwardIssue"].get("key"):
                                already_linked_keys.add(l["outwardIssue"]["key"].upper())
                            if "inwardIssue" in l and l["inwardIssue"].get("key"):
                                already_linked_keys.add(l["inwardIssue"]["key"].upper())
                        if not clean_org:
                            raw_orgs = p_fields.get(ORGANIZATIONS_CUSTOM_FIELD) or p_fields.get("Organizations") or []
                            if isinstance(raw_orgs, list) and raw_orgs:
                                first_o = raw_orgs[0]
                                clean_org = (first_o.get("name") if isinstance(first_o, dict) else str(first_o)) or ""
                            elif isinstance(raw_orgs, dict):
                                clean_org = raw_orgs.get("name") or raw_orgs.get("label") or ""
                            elif isinstance(raw_orgs, str):
                                clean_org = raw_orgs
                            if clean_org:
                                clean_org = clean_org.strip()
                except Exception as e:
                    logger.warning(f"Could not fetch existing links/org for {clean_ckey}: {e}")

            # Project scope restriction
            portal_keys_set = set(portal_keys)
            escaped_org = clean_org.replace('\\', '\\\\').replace('"', '\\"') if clean_org else ""
            if project_key and project_key.lower() != "all":
                target_p = str(project_key).upper()
                if target_p in portal_keys_set and clean_org:
                    jql_scope = f'project = "{target_p}" AND Organizations IN ("{escaped_org}")'
                elif target_p in allowed_keys:
                    jql_scope = f'project = "{target_p}"'
                else:
                    matched = [
                        p.get("key") for p in allowed_projects
                        if str(p.get("id")) == str(project_key) or str(p.get("key")).upper() == target_p
                    ]
                    if matched:
                        m_key = matched[0]
                        if m_key in portal_keys_set and clean_org:
                            jql_scope = f'project = "{m_key}" AND Organizations IN ("{escaped_org}")'
                        else:
                            jql_scope = f'project = "{m_key}"'
                    else:
                        return {"success": True, "issues": [], "total": 0}
            else:
                if clean_org:
                    portal_clause = ", ".join([f'"{k}"' for k in portal_keys])
                    eng_keys = [k for k in allowed_keys if k not in portal_keys_set]
                    if eng_keys:
                        eng_clause = ", ".join([f'"{k}"' for k in eng_keys])
                        jql_scope = f'((project in ({portal_clause}) AND Organizations IN ("{escaped_org}")) OR project in ({eng_clause}))'
                    else:
                        jql_scope = f'project in ({portal_clause}) AND Organizations IN ("{escaped_org}")'
                else:
                    proj_clause = ", ".join([f'"{k}"' for k in allowed_keys])
                    jql_scope = f'project in ({proj_clause})'

            if exclude_restricted:
                jql_scope += f' AND (labels IS EMPTY OR labels != "{RESTRICTED_LABEL}")'

            trimmed_query = (query or "").strip()

            # Extract key if URL is present (e.g. https://.../browse/NEWSCRUM-8 or .../tickets/UN-8 or .../tickets/8)
            key_pattern = r'[A-Za-z][A-Za-z0-9_]*-\d+'
            ticket_url_pattern = r'/tickets/([A-Za-z0-9_-]+)'
            key_matches = re.findall(key_pattern, trimmed_query)
            ticket_url_matches = re.findall(ticket_url_pattern, trimmed_query)
            if ('http://' in trimmed_query or 'https://' in trimmed_query or '/browse/' in trimmed_query or '/tickets/' in trimmed_query):
                if key_matches:
                    picker_query = key_matches[-1].upper()
                elif ticket_url_matches:
                    picker_query = ticket_url_matches[-1].upper()
                else:
                    picker_query = trimmed_query
            elif key_matches:
                picker_query = key_matches[-1].upper()
            else:
                picker_query = trimmed_query

            if not picker_query:
                # Empty query returns recently updated issues
                jql_empty = jql_scope
                if current_issue_key:
                    jql_empty += f' AND issueKey != "{current_issue_key}"'
                jql_empty += ' ORDER BY updated DESC'

                logger.info(f"Fetching recent linkable issues with JQL: {jql_empty}")
                fetch_empty_fields = ["summary", "issuetype", "status", "priority", "updated", "Organizations"]
                if ORGANIZATIONS_CUSTOM_FIELD and ORGANIZATIONS_CUSTOM_FIELD not in fetch_empty_fields:
                    fetch_empty_fields.append(ORGANIZATIONS_CUSTOM_FIELD)
                if REQUEST_TYPE_CUSTOM_FIELD and REQUEST_TYPE_CUSTOM_FIELD not in fetch_empty_fields:
                    fetch_empty_fields.append(REQUEST_TYPE_CUSTOM_FIELD)
                if SUPPORT_REQUEST_TYPE_CUSTOM_FIELD and SUPPORT_REQUEST_TYPE_CUSTOM_FIELD not in fetch_empty_fields:
                    fetch_empty_fields.append(SUPPORT_REQUEST_TYPE_CUSTOM_FIELD)
                if EVAL_PRODUCT_CUSTOM_FIELD and EVAL_PRODUCT_CUSTOM_FIELD not in fetch_empty_fields:
                    fetch_empty_fields.append(EVAL_PRODUCT_CUSTOM_FIELD)
                response = await self._make_request(
                    "POST",
                    "/rest/api/3/search/jql",
                    json_data={
                        "jql": jql_empty,
                        "maxResults": min(limit, 20),
                        "fields": fetch_empty_fields
                    }
                )

                if isinstance(response, dict) and "error" in response:
                    return {"success": False, "error": response["error"], "issues": []}

                target_org_norm = clean_org.strip().lower() if clean_org else ""
                issues = []
                raw_issues = response.get("issues", []) if isinstance(response, dict) else []
                for item in raw_issues:
                    k = item.get("key")
                    if k and k.upper() in already_linked_keys:
                        continue
                    fields = item.get("fields", {}) or {}

                    # Organization and request type check for portal tickets
                    item_org_name = ""
                    if is_portal_or_un_ticket(k):
                        if not is_portal_support_request(fields):
                            continue

                        orgs_raw = fields.get(ORGANIZATIONS_CUSTOM_FIELD) or fields.get("Organizations") or []
                        item_org_names = []
                        if isinstance(orgs_raw, list):
                            for o in orgs_raw:
                                n = o.get("name") if isinstance(o, dict) else str(o)
                                if n:
                                    item_org_names.append(n.strip().lower())
                        elif isinstance(orgs_raw, dict):
                            n = orgs_raw.get("name") or orgs_raw.get("label")
                            if n:
                                item_org_names.append(str(n).strip().lower())
                        elif isinstance(orgs_raw, str) and orgs_raw.strip():
                            item_org_names.append(orgs_raw.strip().lower())

                        if item_org_names:
                            item_org_name = item_org_names[0]

                        if target_org_norm and target_org_norm not in item_org_names:
                            continue

                    issuetype = fields.get("issuetype", {}) or {}
                    status = fields.get("status", {}) or {}
                    priority = fields.get("priority", {}) or {}

                    issues.append({
                        "id": str(item.get("id", "")),
                        "key": item.get("key"),
                        "summary": fields.get("summary") or item.get("key"),
                        "issueType": issuetype.get("name", "Support Request" if is_portal_or_un_ticket(k) else "Task"),
                        "issueTypeIconUrl": issuetype.get("iconUrl"),
                        "status": status.get("name", "Open"),
                        "priority": priority.get("name", "Medium"),
                        "organization": item_org_name
                    })

                return {
                    "success": True,
                    "issues": issues,
                    "total": len(issues)
                }

            # Use Jira's issue picker API for exact key/prefix matching
            jql_encoded = url_quote(jql_scope)
            params_str = f"query={url_quote(picker_query)}&currentJQL={jql_encoded}&showSubTasks=true"
            if current_issue_key:
                params_str += f"&currentIssueKey={url_quote(current_issue_key)}"

            logger.info(f"Searching linkable issues with issue/picker: query={picker_query}, currentJQL={jql_scope}")
            picker_res = await self._make_request(
                "GET",
                f"/rest/api/3/issue/picker?{params_str}"
            )

            if isinstance(picker_res, dict) and "error" in picker_res:
                logger.warning(f"issue/picker returned error: {picker_res.get('error')}")
                return {"success": False, "error": picker_res["error"], "issues": []}

            seen_keys = set()
            picker_issues = []
            for sec in (picker_res.get("sections", []) if isinstance(picker_res, dict) else []):
                for it in sec.get("issues", []):
                    k = it.get("key")
                    if k and k not in seen_keys:
                        if k.upper() in already_linked_keys:
                            continue
                        seen_keys.add(k)
                        picker_issues.append({
                            "id": str(it.get("id", "")),
                            "key": k,
                            "summary": it.get("summaryText") or it.get("summary") or k,
                            "issueType": "Support Request" if is_portal_or_un_ticket(k) else "Task",
                            "issueTypeIconUrl": it.get("img"),
                            "status": "Open",
                            "priority": "Medium",
                        })

            if picker_query.isdigit():
                candidate_keys = [f"{pk}-{picker_query}" for pk in portal_keys]
                candidate_clause = ", ".join([f'"{k}"' for k in candidate_keys])
                try:
                    fetch_direct_fields = ["summary", "issuetype", "status", "priority", "labels", "Organizations"]
                    if ORGANIZATIONS_CUSTOM_FIELD and ORGANIZATIONS_CUSTOM_FIELD not in fetch_direct_fields:
                        fetch_direct_fields.append(ORGANIZATIONS_CUSTOM_FIELD)
                    if REQUEST_TYPE_CUSTOM_FIELD and REQUEST_TYPE_CUSTOM_FIELD not in fetch_direct_fields:
                        fetch_direct_fields.append(REQUEST_TYPE_CUSTOM_FIELD)
                    if SUPPORT_REQUEST_TYPE_CUSTOM_FIELD and SUPPORT_REQUEST_TYPE_CUSTOM_FIELD not in fetch_direct_fields:
                        fetch_direct_fields.append(SUPPORT_REQUEST_TYPE_CUSTOM_FIELD)
                    if EVAL_PRODUCT_CUSTOM_FIELD and EVAL_PRODUCT_CUSTOM_FIELD not in fetch_direct_fields:
                        fetch_direct_fields.append(EVAL_PRODUCT_CUSTOM_FIELD)
                    direct_res = await self._make_request(
                        "POST",
                        "/rest/api/3/search/jql",
                        json_data={
                            "jql": f"issueKey in ({candidate_clause})",
                            "maxResults": len(candidate_keys),
                            "fields": fetch_direct_fields
                        }
                    )
                    if isinstance(direct_res, dict) and direct_res.get("issues"):
                        for direct_it in direct_res["issues"]:
                            k = direct_it.get("key")
                            if k and k.upper() not in already_linked_keys and k not in seen_keys:
                                f = direct_it.get("fields", {}) or {}
                                if not is_portal_support_request(f):
                                    continue
                                seen_keys.add(k)
                                itype = f.get("issuetype", {}) or {}
                                stat = f.get("status", {}) or {}
                                prio = f.get("priority", {}) or {}
                                picker_issues.insert(0, {
                                    "id": str(direct_it.get("id", "")),
                                    "key": k,
                                    "summary": f.get("summary") or k,
                                    "issueType": itype.get("name", "Support Request"),
                                    "issueTypeIconUrl": itype.get("iconUrl"),
                                    "status": stat.get("name", "Open"),
                                    "priority": prio.get("name", "Medium"),
                                })
                except Exception as e:
                    logger.warning(f"Could not directly query candidate portal keys {candidate_keys}: {e}")

            if not picker_issues:
                return {"success": True, "issues": [], "total": 0}

            # Batch enrich with search/jql to get full status, priority, issueType names, and organizations
            keys_to_fetch = [it["key"] for it in picker_issues[:min(len(picker_issues), 100)]]
            keys_clause = ", ".join([f'"{k}"' for k in keys_to_fetch])
            fetch_fields = ["summary", "issuetype", "status", "priority", "labels", "Organizations"]
            if ORGANIZATIONS_CUSTOM_FIELD and ORGANIZATIONS_CUSTOM_FIELD not in fetch_fields:
                fetch_fields.append(ORGANIZATIONS_CUSTOM_FIELD)
            if REQUEST_TYPE_CUSTOM_FIELD and REQUEST_TYPE_CUSTOM_FIELD not in fetch_fields:
                fetch_fields.append(REQUEST_TYPE_CUSTOM_FIELD)
            if SUPPORT_REQUEST_TYPE_CUSTOM_FIELD and SUPPORT_REQUEST_TYPE_CUSTOM_FIELD not in fetch_fields:
                fetch_fields.append(SUPPORT_REQUEST_TYPE_CUSTOM_FIELD)
            if EVAL_PRODUCT_CUSTOM_FIELD and EVAL_PRODUCT_CUSTOM_FIELD not in fetch_fields:
                fetch_fields.append(EVAL_PRODUCT_CUSTOM_FIELD)

            detail_res = await self._make_request(
                "POST",
                "/rest/api/3/search/jql",
                json_data={
                    "jql": f"issueKey in ({keys_clause})",
                    "maxResults": len(keys_to_fetch),
                    "fields": fetch_fields
                }
            )

            target_org_norm = clean_org.strip().lower() if clean_org else ""
            details_map = {}
            restricted_keys = set()
            if detail_res and isinstance(detail_res, dict) and "issues" in detail_res:
                for item in detail_res.get("issues", []):
                    item_key = item.get("key")
                    f = item.get("fields", {}) or {}
                    if exclude_restricted and RESTRICTED_LABEL in (f.get("labels") or []):
                        restricted_keys.add(item.get("key"))
                        continue

                    # Organization check and request type check for portal tickets
                    item_org_name = ""
                    if is_portal_or_un_ticket(item_key):
                        # Only allow Support Request tickets (exclude Eval, Access, GF Eval, etc.)
                        if not is_portal_support_request(f):
                            continue

                        orgs_raw = f.get(ORGANIZATIONS_CUSTOM_FIELD) or f.get("Organizations") or []
                        item_org_names = []
                        if isinstance(orgs_raw, list):
                            for o in orgs_raw:
                                n = o.get("name") if isinstance(o, dict) else str(o)
                                if n:
                                    item_org_names.append(n.strip().lower())
                        elif isinstance(orgs_raw, dict):
                            n = orgs_raw.get("name") or orgs_raw.get("label")
                            if n:
                                item_org_names.append(str(n).strip().lower())
                        elif isinstance(orgs_raw, str) and orgs_raw.strip():
                            item_org_names.append(orgs_raw.strip().lower())

                        if item_org_names:
                            item_org_name = item_org_names[0]

                        # If ticket belongs to another organization, discard it!
                        if target_org_norm and target_org_norm not in item_org_names:
                            continue

                    issuetype = f.get("issuetype", {}) or {}
                    status = f.get("status", {}) or {}
                    priority = f.get("priority", {}) or {}
                    details_map[item_key] = {
                        "id": str(item.get("id", "")),
                        "key": item_key,
                        "summary": f.get("summary") or item_key,
                        "issueType": issuetype.get("name", "Support Request" if is_portal_or_un_ticket(item_key) else "Task"),
                        "issueTypeIconUrl": issuetype.get("iconUrl"),
                        "status": status.get("name", "Open"),
                        "priority": priority.get("name", "Medium"),
                        "organization": item_org_name
                    }

            enriched_issues = []
            for it in picker_issues[:min(limit, 50)]:
                k = it["key"]
                if k in restricted_keys:
                    continue
                if k in details_map:
                    enriched_issues.append(details_map[k])
                elif not is_portal_or_un_ticket(k) and not target_org_norm:
                    enriched_issues.append(it)

            # Sort issues so exact key matches and prefix matches rank at the top
            target_key = picker_query.upper()
            portal_candidates = {f"{pk}-{picker_query}".upper() for pk in portal_keys} if picker_query.isdigit() else set()
            def sort_key(issue):
                k = (issue.get("key") or "").upper()
                prefix = k.split('-')[0] if '-' in k else k
                num_part = k.split('-')[1] if '-' in k and k.split('-')[1].isdigit() else '0'
                num = int(num_part) if num_part.isdigit() else 0

                if k == target_key or k in portal_candidates:
                    tier = 0
                elif k.startswith(target_key + '-') or k.startswith(target_key):
                    tier = 1
                elif target_key in k:
                    tier = 2
                else:
                    tier = 3
                return (tier, prefix, num, k)

            enriched_issues.sort(key=sort_key)

            return {
                "success": True,
                "issues": enriched_issues[:limit],
                "total": len(enriched_issues)
            }
        except Exception as e:
            logger.error(f"Error searching linkable issues: {str(e)}")
            return {"success": False, "error": str(e), "issues": []}


    async def get_user_account_info(self, accountId: str) -> Dict[str, Any]:
            """
            Get Jira user account type by email or accountId and return details.
            """
            try:
                # https://api.atlassian.com/ex/jira/49e25174-7570-4e02-b1b2-00b41b5ae243/rest/api/3/user/email?accountId=...

                user_data = await self._make_request(
                        "GET", 
                        "/rest/api/3/user/email", 
                        params={"accountId": accountId}
                    )
                    
                if "error" in user_data:
                    return user_data

                account_id = user_data.get("accountId") or accountId
                email = user_data.get("emailAddress") or user_data.get("email")

                return {
                    "accountId": account_id,
                    "accountType": user_data.get("accountType", "customer"),
                    "displayName": user_data.get("displayName"),
                    "emailAddress": email,
                    "email": email,
                    "status_code": 200
                }
            except Exception as e:
                logger.error(f"Error fetching user account info: {str(e)}")
                return {"error": str(e), "status_code": 500, "type": "INTERNAL_ERROR"}

    async def resolve_user_email(self, user: Union[Dict[str, Any], str, None]) -> Optional[str]:
        """
        Resolve authoritative email address for a Jira user (agent or customer).
        
        Resolution priority:
        1. Pre-existing emailAddress / email on the user dict (if email-shaped).
        2. Email-shaped displayName on the user dict (JSM often sets displayName to email for portal customers).
        3. DynamoDB starling-jsm-agents table lookup (fast, covers internal agents).
        4. Jira Cloud REST API: /rest/api/3/user/email?accountId=... (covers customers & agents).
        5. Jira Cloud REST API fallback: /rest/api/3/user?accountId=... (extracts emailAddress or email-shaped displayName).
        """
        if not user:
            return None

        account_id = None
        if isinstance(user, dict):
            email_val = user.get("emailAddress") or user.get("email")
            if is_email_shaped(email_val):
                return str(email_val).strip().lower()

            display_name = user.get("displayName")
            if is_email_shaped(display_name):
                return str(display_name).strip().lower()

            account_id = user.get("accountId")
        elif isinstance(user, str):
            if is_email_shaped(user):
                return user.strip().lower()
            account_id = user

        if not account_id:
            return None

        account_id_str = str(account_id).strip()

        # Check DynamoDB starling-jsm-agents table
        try:
            user_info = self.activity_logger.get_user_by_account_id(account_id_str)
            if user_info:
                email = user_info.get("email") or user_info.get("emailAddress")
                if is_email_shaped(email):
                    logger.info(f"[EMAIL_RESOLVE] Found email in agents table for accountId {account_id_str}: {email}")
                    return str(email).strip().lower()
        except Exception as e:
            logger.debug(f"[EMAIL_RESOLVE] DynamoDB lookup failed for {account_id_str}: {e}")

        # Check Jira Cloud API: /rest/api/3/user/email
        try:
            info = await self.get_user_account_info(account_id_str)
            if isinstance(info, dict) and not info.get("error"):
                email = info.get("emailAddress") or info.get("email")
                if is_email_shaped(email):
                    logger.info(f"[EMAIL_RESOLVE] Resolved email via get_user_account_info for accountId {account_id_str}: {email}")
                    return str(email).strip().lower()
        except Exception as e:
            logger.debug(f"[EMAIL_RESOLVE] get_user_account_info failed for {account_id_str}: {e}")

        # Check Jira Cloud API fallback: /rest/api/3/user
        try:
            type_info = await self.get_user_account_type(account_id_str)
            if isinstance(type_info, dict) and not type_info.get("error"):
                email = type_info.get("emailAddress") or type_info.get("email")
                if is_email_shaped(email):
                    logger.info(f"[EMAIL_RESOLVE] Resolved email via get_user_account_type for accountId {account_id_str}: {email}")
                    return str(email).strip().lower()
                disp = type_info.get("displayName")
                if is_email_shaped(disp):
                    logger.info(f"[EMAIL_RESOLVE] Resolved email via get_user_account_type displayName for accountId {account_id_str}: {disp}")
                    return str(disp).strip().lower()
        except Exception as e:
            logger.debug(f"[EMAIL_RESOLVE] get_user_account_type failed for {account_id_str}: {e}")

        logger.info(f"[EMAIL_RESOLVE] Could not resolve email for accountId {account_id_str}")
        return None



def get_jira_client() -> Optional[JiraClient]:
    """
    Get a fresh JIRA client instance (No caching)

    Returns:
        JiraClient instance or None if not configured
    """
    try:
        return JiraClient()
    except ValueError as e:
        logger.warning(f"⚠️ JIRA not configured: {e}")
        return None


def compute_days_in_status(changelog: Optional[Dict[str, Any]], created: Optional[str]) -> Optional[int]:
    """
    How many days a ticket has been sitting in its current status.
    Reads the changelog `get_issue_activities` already returns (expand=changelog):
    the most recent history entry with a "status" field change marks when the
    ticket entered its current status. Falls back to the ticket's creation date
    if the status has never changed.
    """
    histories = (changelog or {}).get("histories", []) if isinstance(changelog, dict) else []
    since_str = None
    for entry in histories:  # newest-first, same as the frontend's getDaysInCurrentStatus
        items = entry.get("items", [])
        if any(item.get("field") == "status" for item in items):
            since_str = entry.get("created")
            break
    since = since_str or created
    if not since:
        return None
    try:
        since_dt = datetime.fromisoformat(since)
    except ValueError:
        return None
    diff = datetime.now(since_dt.tzinfo) - since_dt
    return max(0, int(diff.total_seconds() // 86400))


def extract_field_value(field):
    """
    Normalize Jira field values for comparison
    """
    if isinstance(field, dict):
        return field.get("displayName") or field.get("name") or field.get("value")
    return field


def extract_description_text(desc):
    """
    Extract plain text from Jira ADF (rich text JSON)
    """
    if not desc:
        return ""
        
    if not isinstance(desc, dict):
        return str(desc)

    result = []

    def recurse(content):
        for item in content:
            if item.get("type") == "text":
                result.append(item.get("text", ""))
            elif item.get("type") == "mention":
                attrs = item.get("attrs") or {}
                m_text = attrs.get("text")
                if m_text:
                    result.append(m_text)
            elif "content" in item:
                recurse(item["content"])

    recurse(desc.get("content", []))
    return " ".join(result).strip()

def normalize_field(key, value, lbl, priority_options_dct:dict, internal_priority_options_dct:dict, internal_priority_options_lbl_dct:dict, product_l1_options_dct:dict,  product_l1_options_lbl_dct:dict):
    """
    Normalize Jira fields for proper comparison
    """
    
    if value is None:
        return None

    if key == INTERNAL_CC_CUSTOM_FIELD and isinstance(value, list):
        user_list = []
        for u in value:
            if isinstance(u, dict):
                val = u.get("displayName") if lbl else u.get("accountId")
                if val:
                    user_list.append(str(val))
            elif isinstance(u, str):
                user_list.append(u)
        return sorted(user_list)

    # 🔹 Handle dict fields (Jira format)
    if isinstance(value, dict):

        if key == "assignee" and lbl == False:
            return value.get("accountId")
        
        if key == "assignee" and lbl == True:
            return value.get("displayName")
        
        if key == "priority" and lbl == True:
            return priority_options_dct.get(value.get("id"))

        if key == "priority" and lbl == False:
            return value.get("id")
        
        if key == "internalPriority" and lbl == True:
            return value
        
        if key == "internalPriority" and lbl == False:
            return internal_priority_options_lbl_dct.get(value)
        
        if key == INTERNAL_PRIORITY_CUSTOM_FIELD and lbl == True:
            return internal_priority_options_dct.get(value.get("id"))
    
        if key == INTERNAL_PRIORITY_CUSTOM_FIELD and lbl == False:
            return value.get("id")
        
        if key == PRODUCT_L1_CUSTOM_FIELD and lbl == True:
            return product_l1_options_dct.get(value.get("id"))
    
        if key == PRODUCT_L1_CUSTOM_FIELD and lbl == False:
            return value.get("id")
            
        if key == "status":
            return value.get("name")

        if key == "reporter":
            if lbl:
                return value.get("emailAddress") or value.get("displayName") or value.get("email")
            else:
                return value.get("accountId")

        # ✅ FIXED: Proper description handling
        if key == "description":
            if lbl:
                return extract_description_text(value)
            # When comparing for change detection (lbl=False), include both text and media IDs
            plain = extract_description_text(value)
            media_list = []
            if isinstance(value, dict):
                def _find_media(nodes):
                    for n in nodes:
                        if isinstance(n, dict):
                            if n.get("type") == "media":
                                m_id = (n.get("attrs") or {}).get("id") or (n.get("attrs") or {}).get("alt")
                                if m_id:
                                    media_list.append(str(m_id))
                            if "content" in n and isinstance(n["content"], list):
                                _find_media(n["content"])
                _find_media(value.get("content", []))
            return f"{plain}|media:{','.join(sorted(media_list))}" 

        if key == "file":
            return value.get("filename")
    
        # fallback
        return (
            value.get("displayName")
            or value.get("name")
            or value.get("value")
            or value.get("accountId")
        )

    # 🔹 Handle list fields (watchers, labels, etc.)
    if isinstance(value, list):
        return sorted([str(v) for v in value])

    return value

def _parse_emails(value):
                if not value:
                    return []
                if isinstance(value, list):
                    return [str(e).strip().lower() for e in value if e and str(e).strip()]
                if isinstance(value, str):
                    return [e.strip().lower() for e in value.split(",") if e and e.strip()]
                return []

async def get_field_changes(old_fields: dict, request: UpdateTicketRequest, priority_options_dct:dict, priority_options_lbl_dct:dict, internal_priority_options_dct:dict, internal_priority_options_lbl_dct:dict, product_l1_options_dct:dict,  product_l1_options_lbl_dct:dict):
    changes = []
    new_fields = request.fields;
    watchers = request.watchers;
    if watchers:
        watchers_old = old_fields.get("watchers", [])

        old_ids = {w.get("accountId") for w in watchers_old}
        jira_client = get_jira_client()
        add_ids = set(watchers.add or [])
        remove_ids = set(watchers.remove or [])
        
        newly_added = add_ids - old_ids
        
        actually_removed = remove_ids & old_ids

        added_labels = set()
        removed_labels = set()
        for user_acc_id in newly_added:
            account_info = await jira_client.get_user_account_type(user_acc_id) 
            added_labels.add(account_info.get("displayName"))
            
           
        for user_acc_id in actually_removed:
            account_info = await jira_client.get_user_account_type(user_acc_id) 
            removed_labels.add(account_info.get("displayName"))
            
        # ➕ Added watchers (single entry)
        if added_labels:
            changes.append({
                "field": "Watchers",
                "from": None,
                "to": list(newly_added),
                "from_lbl": None,
                "to_lbl": ", ".join(sorted(added_labels))
            })

        # ➖ Removed watchers (single entry)
        if removed_labels:
            changes.append({
                "field": "Watchers",
                "from": list(actually_removed),
                "to": None,
                "from_lbl": ", ".join(sorted(removed_labels)),
                "to_lbl": None
            })
       

    for key, new_value in new_fields.items():
        old_value = old_fields.get(key)
        old_val = None
        new_val = None
        old_lbl_val = None
        new_lbl_val = None

        
        if key == PRODUCT_L1_CUSTOM_FIELD:
            # get the name of p l1, l2 name from old values
            product_l1_name = old_fields.get("productL1")
            product_l2_name = old_fields.get("productL2")

            # get p l1 detail from options by old p1 name
            product_l1_detail = product_l1_options_lbl_dct.get(product_l1_name) if product_l1_name else None

        
            # p l1 id from old product detail
            product_li_id = product_l1_detail.get("value") if product_l1_detail else None

            # prod l1 child from old product
            product_li_children = product_l1_detail.get("children") if product_l1_detail else []

            product_l2_id = None
            if product_li_children:
                for item in product_li_children:
                    if product_l2_name and product_l2_name in item:
                        product_l2_id = item[product_l2_name]
                        break


                #"product_hierarchy":{"id":"10092","child":{"id":"10093"}}
            product_l1_new_field = new_fields.get(PRODUCT_L1_CUSTOM_FIELD)
        
            # product_l1_new_field e.g. {'id': '10173', 'child': {'id': '10174'}}

            if not product_l1_new_field or not isinstance(product_l1_new_field, dict):
                # Can't track the change without a valid new value — skip silently
                continue

            product_l1_new_field_id = product_l1_new_field.get("id")
            product_l1_new_field_child = product_l1_new_field.get("child") or {}
            product_l2_new_id = product_l1_new_field_child.get("id") if product_l1_new_field_child else None

            prod_l1_new_field_detail_dict = product_l1_options_dct.get(product_l1_new_field_id) if product_l1_new_field_id else None
            prod_li_new_field_children = prod_l1_new_field_detail_dict.get("children") if prod_l1_new_field_detail_dict else []

            product_l2_new_field_name = None
            if prod_li_new_field_children:
                for item in prod_li_new_field_children:
                    for name, val in item.items():
                        if str(name) == str(product_l2_new_id):
                            product_l2_new_field_name = val
                            break
                    if product_l2_new_field_name:
                        break
            

            if product_l1_new_field_id != product_li_id:
                changes.append({
                    "field": "Product L1",
                    "from": product_li_id,
                    "to": product_l1_new_field_id,
                    "from_lbl": product_l1_name,
                    "to_lbl": prod_l1_new_field_detail_dict.get("label") if prod_l1_new_field_detail_dict else product_l1_new_field_id
                })
            
            if product_l2_id != product_l2_new_id:
                changes.append({
                    "field": "Product L2",
                    "from": product_li_id,
                    "to": product_l1_new_field_id,
                    "from_lbl": product_l2_name,
                    "to_lbl": product_l2_new_field_name
                })

        elif key == INTERNAL_PRIORITY_CUSTOM_FIELD:
            
            old_lbl_val = old_fields.get("internalPriority")
            old_val = internal_priority_options_lbl_dct.get(old_lbl_val)

            new_val = normalize_field(key, new_value, False, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            new_lbl_val = normalize_field(key, new_value, True, priority_options_dct,  internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)

        elif key == "priority":
            # old value from jira ticket are as "High", we need to get its id
            old_lbl_val = old_fields.get(key)
            
            old_val = priority_options_lbl_dct.get(old_lbl_val)
            
            new_val = normalize_field(key, new_value, False, priority_options_dct,  internal_priority_options_dct,  internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            new_lbl_val = normalize_field(key, new_value, True, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)

        elif key == "assignee":

            old_val = old_fields.get("assigneeAccountId")
            old_lbl_val = old_value

            new_val = normalize_field(key, new_value, False, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            new_lbl_val = normalize_field(key, new_value, True, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            
        elif key == INTERNAL_CC_CUSTOM_FIELD:
            old_val = None
            old_lbl_val = None
            new_val = None
            new_lbl_val = None
            #skip internal cc custom field to being logged
        elif key == EMAIL_LIST_CUSTOM_FIELD:
            old_emails = sorted(_parse_emails(old_fields.get("emailList")))
            new_emails = sorted(_parse_emails(new_value))
            old_val = old_emails
            new_val = new_emails
            old_lbl_val = ", ".join(old_emails) if old_emails else None
            new_lbl_val = ", ".join(new_emails) if new_emails else None

            if old_emails != new_emails:
                changes.append({
                    "field": "Email List",
                    "from": old_emails or None,
                    "to": new_emails or None,
                    "from_lbl": old_lbl_val,
                    "to_lbl": new_lbl_val
                })
        elif TRACKING_NUMBER_CUSTOM_FIELD and key == TRACKING_NUMBER_CUSTOM_FIELD:
            old_val = (old_fields.get("trackingNumber") or "").strip() or None
            new_val = (str(new_value).strip() if new_value is not None else "") or None
            if old_val != new_val:
                changes.append({
                    "field": "Tracking Number",
                    "from": old_val,
                    "to": new_val,
                    "from_lbl": old_val,
                    "to_lbl": new_val,
                })
            old_val = None  # skip generic append below
            new_val = None
        elif key == "file":
        
            old_val = normalize_field(key, old_value, False, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            old_lbl_val = normalize_field(key, old_value, True, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)

            new_val = normalize_field(key, new_value, False, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            new_lbl_val = normalize_field(key, new_value, True, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
        
        else:
            old_val = normalize_field(key, old_value, False, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            old_lbl_val = normalize_field(key, old_value, True, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)

            new_val = normalize_field(key, new_value, False, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            new_lbl_val = normalize_field(key, new_value, True, priority_options_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            
        
        if key == "assignee" and new_val:
            if old_val != new_val:
                changes.append({
                    "field": key,
                    "from": old_val,
                    "to": new_val,
                    "from_lbl": old_lbl_val,
                    "to_lbl": new_lbl_val
                })
        elif old_val and key != PRODUCT_L1_CUSTOM_FIELD and key != INTERNAL_CC_CUSTOM_FIELD and key != EMAIL_LIST_CUSTOM_FIELD and key != TRACKING_NUMBER_CUSTOM_FIELD:
            if str(old_val) != str(new_val):
                changes.append({
                    "field": key,
                    "from": old_val,
                    "to": new_val,
                    "from_lbl": old_lbl_val,
                    "to_lbl": new_lbl_val
                })

    
    return changes


async def get_jira_priorty_options(jira_client):
    service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
    fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, settings.JIRA_SUPPORT_REQUEST_TYPE_ID)
    if not fields_resp or not isinstance(fields_resp, dict):
        fields = []
    else:
        fields = fields_resp.get("requestTypeFields", [])
   
    priority_field = next((f for f in fields if f.get("fieldId") == "priority"), None)
    priority_valid_values = priority_field.get("validValues", []) if priority_field else []

    internal_priority_field = next((f for f in fields if f.get("fieldId") == INTERNAL_PRIORITY_CUSTOM_FIELD), None)
    internal_priority_valid_values = internal_priority_field.get("validValues", []) if internal_priority_field else []

    product_l1_field = next((f for f in fields if f.get("fieldId") == PRODUCT_L1_CUSTOM_FIELD), None)
    product_l1_field_valid_values = product_l1_field.get("validValues", []) if product_l1_field else []

    
    priority_options_dct = {item['value']: item['label'] for item in priority_valid_values}
    priority_options_lbl_dct = {item['label']: item['value'] for item in priority_valid_values}

    internal_priority_options_dct = {item['value']: item['label'] for item in internal_priority_valid_values}
    internal_priority_options_lbl_dct = {item['label']: item['value'] for item in internal_priority_valid_values}


    # product_l1_options_dct = {item['value']: item['label'] for item in product_l1_field_valid_values}
    # product_l1_options_lbl_dct = {item['label']: item['value'] for item in product_l1_field_valid_values}

    product_l1_options_dct = {
        item['value']: {
            "label": item['label'],
            "children": [
                {child['value']: child['label']}
                for child in item.get('children', [])
            ]
        }
        for item in product_l1_field_valid_values
    }
        
    product_l1_options_lbl_dct = {
        item['label']: {
            "value": item['value'],
            "children": [
                {child['label']: child['value']}
                for child in item.get('children', [])
            ]
        }
        for item in product_l1_field_valid_values
    }

    
    return priority_options_dct, internal_priority_options_dct, priority_options_lbl_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct







class MentionUserIdParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.user_ids = []

    def handle_starttag(self, tag, attrs):
        if tag == "span":
            attrs_dict = dict(attrs)

            if attrs_dict.get("class") == "mention-pill":
                user_id = attrs_dict.get("data-user-id")

                if user_id:
                    self.user_ids.append(user_id)


def fetch_mention_user_ids(comment_text: Optional[str]) -> list[str]:
    if not comment_text:
        return []
    
    # Try parsing as ADF JSON
    if comment_text.strip().startswith("{"):
        try:
            adf_data = json.loads(comment_text)
            user_ids = []
            
            def find_mentions(node):
                if isinstance(node, dict):
                    if node.get("type") == "mention" and "attrs" in node:
                        user_id = node["attrs"].get("id")
                        if user_id:
                            user_ids.append(user_id)
                    for val in node.values():
                        find_mentions(val)
                elif isinstance(node, list):
                    for item in node:
                        find_mentions(item)
                        
            find_mentions(adf_data)
            return user_ids
        except Exception:
            pass
            
    # Fallback to HTML parsing
    parser = MentionUserIdParser()
    parser.feed(comment_text)
    return parser.user_ids

