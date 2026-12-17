"""
Request models for system-integration endpoints.

The Teamcenter → Boomi Product Master payload is not final yet, so only the
envelope fields both sides have agreed on are validated here. Everything else in
the message (and inside `Product`) is accepted as-is. Strict field validation
arrives with the table sync.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

PRODUCT_MASTER_EVENT_TYPE = "ProductMasterChanged"


class ProductMasterProduct(BaseModel):
    model_config = ConfigDict(extra="allow", str_strip_whitespace=True)

    ProductId: str = Field(min_length=1, max_length=64)


class ProductMasterEvent(BaseModel):
    model_config = ConfigDict(extra="allow", str_strip_whitespace=True)

    CorrelationId: str = Field(min_length=1, max_length=128)
    EventType: Literal["ProductMasterChanged"]
    SourceSystem: Optional[str] = Field(default=None, max_length=64)
    TargetSystem: Optional[str] = Field(default=None, max_length=64)
    EventTimestamp: Optional[datetime] = None
    Product: ProductMasterProduct
