"""
Models for CSV Export Jobs
"""
from typing import Optional, Dict, Any, List
from pydantic import BaseModel, ConfigDict, Field


class CsvExportRequest(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    user_email: Optional[str] = Field(None, alias="userEmail")
    userEmail: Optional[str] = None
    activeTab: Optional[str] = None
    debouncedSearchQuery: Optional[str] = None
    searchQuery: Optional[str] = None
    productL1Filter: Optional[str] = None
    siteIdFilter: Optional[str] = None
    sortConfig: Optional[Dict[str, Any]] = None
    export_type: Optional[str] = "tickets"
    filters: Optional[Dict[str, Any]] = None
    params: Optional[Dict[str, Any]] = None
    data: Optional[List[Dict[str, Any]]] = None
    filename: Optional[str] = None
    isCustomer: Optional[bool] = Field(False, alias="isCustomer", description="Whether user is exporting a customer-facing view")
    visibleColumns: Optional[List[str]] = Field(None, alias="visibleColumns")
    visible_columns: Optional[List[str]] = None

    def resolved_email(self) -> str:
        """Resolve email from user_email or userEmail"""
        email = self.user_email or self.userEmail or ""
        return email.strip().lower()


class CsvExportStatusResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    job_id: str
    user_email: Optional[str] = None
    download_csv_job: int = 0
    s3_url: Optional[str] = None
    created_at: Optional[str] = None
    completed_at: Optional[str] = None
    error: Optional[str] = None
    ttl: Optional[int] = None


class CsvExportInitResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    job_id: str
    user_email: str
    download_csv_job: int = 0
    s3_url: Optional[str] = None
    created_at: str
    completed_at: Optional[str] = None
    error: Optional[str] = None
    ttl: Optional[int] = None
    message: str = "CSV export job initiated successfully"
