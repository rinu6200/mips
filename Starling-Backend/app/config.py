"""Central settings (env-driven)."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

# Always resolve to backend/.env (uvicorn cwd may not be backend/)
_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(_ENV_PATH)


def _default_manifest_path() -> Path:
    # backend/app/config.py -> Artifact/artifactory_manifest.json
    return Path(__file__).resolve().parent.parent.parent / "artifactory_manifest.json"


class Settings(BaseSettings):
    # Values come from the process environment (including after load_dotenv above).
    model_config = SettingsConfigDict(extra="ignore")

    ARTIFACTORY_URL: str
    ARTIFACTORY_USERNAME: str
    ARTIFACTORY_PASSWORD: str
    ARTIFACTORY_REPO: str
    ARTIFACTORY_PATH_PREFIX: str = "Knowledgebase"
    STARLING_API_BASE_URL: str
    PROXY_ROUTE_PREFIX: str = "/external-page"
    INJECT_HTML_BASE: bool = True
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"
    ARTIFACTORY_VERIFY_SSL: bool = True
    MANIFEST_PATH: Optional[str] = None
    # Catalog source for /api/pages and metadata endpoints:
    # - artifactory: live listing via Storage API (primary)
    # - manifest: local artifactory_manifest.json only
    # - auto: artifactory first, fallback to manifest
    CATALOG_SOURCE: str = "artifactory"
    CATALOG_CACHE_TTL_SECONDS: int = 300
    CATALOG_FALLBACK_TO_MANIFEST: bool = True
    MERGED_HTML_CACHE_ENABLED: bool = True
    MERGED_HTML_CACHE_BACKEND: str = "disk"
    MERGED_HTML_CACHE_DIR: str = ".cache/merged-html"
    MERGED_HTML_CACHE_TTL_SECONDS: int = 86400

    def manifest_file(self) -> Optional[Path]:
        if self.MANIFEST_PATH:
            return Path(self.MANIFEST_PATH)
        default = _default_manifest_path()
        return default if default.is_file() else None

    def catalog_source_normalized(self) -> str:
        src = (self.CATALOG_SOURCE or "artifactory").strip().lower()
        if src not in ("artifactory", "manifest", "auto"):
            return "artifactory"
        return src

    def merged_html_cache_backend_normalized(self) -> str:
        backend = (self.MERGED_HTML_CACHE_BACKEND or "disk").strip().lower()
        if backend not in ("disk",):
            return "disk"
        return backend

    def merged_html_cache_dir_path(self) -> Path:
        p = (self.MERGED_HTML_CACHE_DIR or ".cache/merged-html").strip()
        path = Path(p)
        if not path.is_absolute():
            path = Path(__file__).resolve().parent.parent / path
        return path


@lru_cache
def get_settings() -> Settings:
    return Settings()
