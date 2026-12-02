"""
Path-traversal validation for artifact_file_url() / storage_api_url() (app/artifactory.py).
Kept separate from tests/app/test_artifactory.py, which imports respx -- a module-level
@respx.mock usage there currently fails to collect in this environment (pre-existing respx
version mismatch), which would silently make these security tests uncollectable too.
"""

import pytest

from app.config import Settings
from app.artifactory import artifact_file_url, storage_api_url, PathTraversalError


@pytest.fixture
def test_settings():
    return Settings(
        ARTIFACTORY_URL="https://artifactory.example.com",
        ARTIFACTORY_USERNAME="test-user",
        ARTIFACTORY_PASSWORD="test-password",
        ARTIFACTORY_REPO="test-repo",
        ARTIFACTORY_PATH_PREFIX="KB/articles",
        STARLING_API_BASE_URL="http://127.0.0.1:8000",
        PROXY_ROUTE_PREFIX="/external-page",
        ARTIFACTORY_VERIFY_SSL=True,
    )


@pytest.mark.parametrize(
    "payload",
    [
        "../etc/passwd",
        "..",
        ".",
        "foo/../../../etc/passwd",
        "foo/..;/etc/passwd",
        "..;",
        "KB/articles/../../secret",
        "%2e%2e/etc/passwd",
        "%2e%2e%2fetc%2fpasswd",
        "%252e%252e/etc/passwd",  # double-encoded
        "foo/%2e%2e;/bar",
    ],
)
def test_artifact_file_url_rejects_path_traversal(test_settings, payload):
    with pytest.raises(PathTraversalError):
        artifact_file_url(test_settings, payload)


@pytest.mark.parametrize(
    "payload",
    [
        "../etc/passwd",
        "..;",
        "%2e%2e/etc/passwd",
        "%252e%252e/etc/passwd",
    ],
)
def test_storage_api_url_rejects_path_traversal(test_settings, payload):
    with pytest.raises(PathTraversalError):
        storage_api_url(test_settings, payload)


@pytest.mark.parametrize(
    "payload",
    [
        "file.pdf",
        "some folder/file.pdf",
        "a..b.txt",  # literal dots in a filename are fine -- only a bare `.`/`..` segment is rejected
        "2024.12.31/report.pdf",
    ],
)
def test_artifact_file_url_allows_legitimate_paths_with_dots(test_settings, payload):
    url = artifact_file_url(test_settings, payload)
    assert url.startswith("https://artifactory.example.com/artifactory/test-repo/KB/articles/")


def test_artifact_file_url_allows_sibling_root_under_prefix(test_settings):
    # resolve_repo_object_path deliberately allows sibling roots sharing the prefix's
    # top-level segment (e.g. .../Documents alongside a .../Articles prefix) -- the
    # confinement check must not break that.
    url = artifact_file_url(test_settings, "KB/documents/file.html")
    assert url == "https://artifactory.example.com/artifactory/test-repo/KB/documents/file.html"


def test_storage_api_url_rejects_path_escaping_configured_root(test_settings):
    # storage_api_url doesn't go through resolve_repo_object_path's prefix-prepending,
    # so this is the real test of root confinement: no traversal segment here, just an
    # unrelated top-level path.
    with pytest.raises(PathTraversalError):
        storage_api_url(test_settings, "Other/secret")


def test_storage_api_url_allows_sibling_root_under_prefix(test_settings):
    url = storage_api_url(test_settings, "KB/documents")
    assert url == "https://artifactory.example.com/artifactory/api/storage/test-repo/KB/documents"
