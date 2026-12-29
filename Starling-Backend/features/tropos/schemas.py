from typing import Literal, Optional

from pydantic import BaseModel, Field


class TroposSubmitRequest(BaseModel):
    """Same fields as Nova's submit payload. Nova validates the URL and the prompt rule."""

    github_url: str = Field(..., min_length=1, max_length=500)
    mode: Literal["Repo", "Kernel"]
    prompt: Optional[str] = None
