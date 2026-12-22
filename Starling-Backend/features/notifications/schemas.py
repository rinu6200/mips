from typing import List

from pydantic import BaseModel, Field


class MarkNotificationsReadRequest(BaseModel):
    ids: List[str] = Field(..., min_length=1, max_length=100)
