"""
Unit tests for utils/artifactory_utils.py

Coverage targets (currently 0%):
  - get_artifactory_data()      -> 200, 404, other error codes
  - find_file_in_repo()         -> file found at current level, folder traversal, not found
  - find_folder_path()          -> exact folder found, recursive descent, not found, None data
  - fetch_repo_files()          -> no args, file arg, folder_path arg, folder not found
  - download_repo_file()        -> success, HTTP error

Pattern: AAA (Arrange - Act - Assert)

Note: module-level env var reads (username/token/repo_name/base_url) happen at import
      time, so we patch them directly on the module where they are consumed.
"""
from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
import respx

import utils.artifactory_utils as art_utils


# ---------------------------------------------------------------------------
# Helpers: shared fake settings injected at module level
# ---------------------------------------------------------------------------

_FAKE_BASE = "https://fake-art.example.com/artifactory"
_FAKE_REPO = "fake-repo"
_FAKE_USER = "testuser"
_FAKE_TOKEN = "testtoken"


@pytest.fixture(autouse=True)
def patch_module_globals(monkeypatch):
    """Replace module-level vars read from env at import time."""
    monkeypatch.setattr(art_utils, "username", _FAKE_USER)
    monkeypatch.setattr(art_utils, "token", _FAKE_TOKEN)
    monkeypatch.setattr(art_utils, "repo_name", _FAKE_REPO)
    monkeypatch.setattr(art_utils, "base_url", _FAKE_BASE)


# ===========================================================================
# 1. get_artifactory_data()
# ===========================================================================

class TestGetArtifactoryData:
    @pytest.mark.asyncio
    @respx.mock
    async def test_200_returns_json(self):
        # Arrange
        url = f"{_FAKE_BASE}/api/storage/{_FAKE_REPO}/some/path"
        respx.get(url).mock(return_value=httpx.Response(200, json={"children": []}))
        # Act
        result = await art_utils.get_artifactory_data(_FAKE_REPO, "some/path")
        # Assert
        assert result == {"children": []}

    @pytest.mark.asyncio
    @respx.mock
    async def test_404_returns_none(self):
        url = f"{_FAKE_BASE}/api/storage/{_FAKE_REPO}/missing"
        respx.get(url).mock(return_value=httpx.Response(404))
        result = await art_utils.get_artifactory_data(_FAKE_REPO, "missing")
        assert result is None

    @pytest.mark.asyncio
    @respx.mock
    async def test_500_raises_runtime_error(self):
        url = f"{_FAKE_BASE}/api/storage/{_FAKE_REPO}"
        respx.get(url.rstrip("/")).mock(return_value=httpx.Response(500, text="Internal Server Error"))
        with pytest.raises(RuntimeError, match="Artifactory request failed"):
            await art_utils.get_artifactory_data(_FAKE_REPO, "")

    @pytest.mark.asyncio
    @respx.mock
    async def test_empty_path_strips_trailing_slash(self):
        # URL should not end with "/" when path is empty
        url = f"{_FAKE_BASE}/api/storage/{_FAKE_REPO}"
        respx.get(url).mock(return_value=httpx.Response(200, json={"repo": "ok"}))
        result = await art_utils.get_artifactory_data(_FAKE_REPO, "")
        assert result == {"repo": "ok"}


# ===========================================================================
# 2. find_file_in_repo()
# ===========================================================================

class TestFindFileInRepo:
    @pytest.mark.asyncio
    async def test_file_found_at_root_level(self):
        """When the target file exists in the root children, return its details."""
        mock_data = {
            "children": [
                {"uri": "/target.pdf", "folder": False}
            ]
        }
        with patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=mock_data)):
            result = await art_utils.find_file_in_repo(_FAKE_REPO, "target.pdf", path="")
        assert len(result) == 1
        assert result[0]["name"] == "target.pdf"
        assert result[0]["type"] == "pdf"
        assert result[0]["product"] == "Artifactory"
        assert _FAKE_REPO in result[0]["path"]

    @pytest.mark.asyncio
    async def test_no_data_returns_empty_list(self):
        with patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=None)):
            result = await art_utils.find_file_in_repo(_FAKE_REPO, "file.pdf")
        assert result == []

    @pytest.mark.asyncio
    async def test_file_not_found_returns_empty_list(self):
        """No matching file or folder – should return []."""
        mock_data = {
            "children": [
                {"uri": "/other.pdf", "folder": False}
            ]
        }
        with patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=mock_data)):
            result = await art_utils.find_file_in_repo(_FAKE_REPO, "wanted.pdf")
        assert result == []

    @pytest.mark.asyncio
    async def test_file_found_inside_subfolder(self):
        """The target is inside a subfolder that matches the first path segment."""
        root_data = {
            "children": [
                {"uri": "/sub", "folder": True}
            ]
        }
        sub_data = {
            "children": [
                {"uri": "/target.pdf", "folder": False}
            ]
        }
        call_count = {"n": 0}

        async def fake_get(repo, path=""):
            call_count["n"] += 1
            if path == "":
                return root_data
            return sub_data

        with patch.object(art_utils, "get_artifactory_data", new=fake_get):
            result = await art_utils.find_file_in_repo(_FAKE_REPO, "sub/target.pdf", path="")
        assert len(result) == 1
        assert result[0]["name"] == "target.pdf"

    @pytest.mark.asyncio
    async def test_empty_children_returns_empty_list(self):
        mock_data = {"children": []}
        with patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=mock_data)):
            result = await art_utils.find_file_in_repo(_FAKE_REPO, "file.pdf")
        assert result == []


# ===========================================================================
# 3. find_folder_path()
# ===========================================================================

class TestFindFolderPath:
    @pytest.mark.asyncio
    async def test_folder_found_at_root(self):
        mock_data = {
            "children": [
                {"uri": "/css", "folder": True}
            ]
        }
        with patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=mock_data)):
            result = await art_utils.find_folder_path(_FAKE_REPO, "css", path="")
        assert result == "css"

    @pytest.mark.asyncio
    async def test_nested_folder_found(self):
        root_data = {"children": [{"uri": "/guide", "folder": True}]}
        guide_data = {"children": [{"uri": "/css", "folder": True}]}

        async def fake_get(repo, path=""):
            if path == "":
                return root_data
            if path == "guide":
                return guide_data
            return {"children": []}

        with patch.object(art_utils, "get_artifactory_data", new=fake_get):
            result = await art_utils.find_folder_path(_FAKE_REPO, "guide/css", path="")
        assert result == "guide/css"

    @pytest.mark.asyncio
    async def test_no_data_returns_none(self):
        with patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=None)):
            result = await art_utils.find_folder_path(_FAKE_REPO, "css")
        assert result is None

    @pytest.mark.asyncio
    async def test_folder_not_found_returns_none(self):
        # Arrange: root has one folder ("docs") that does not contain "css"
        # The recursive call into "docs" should return empty children to terminate
        root_data = {"children": [{"uri": "/docs", "folder": True}]}
        docs_data = {"children": []}  # no subfolders, terminates recursion

        async def fake_get(repo, path=""):
            if path == "":
                return root_data
            return docs_data

        with patch.object(art_utils, "get_artifactory_data", new=fake_get):
            result = await art_utils.find_folder_path(_FAKE_REPO, "css")
        assert result is None


    @pytest.mark.asyncio
    async def test_folder_found_via_recursive_search_at_index_zero(self):
        """When folder name doesn't match target at root level, recurse into every folder."""
        root_data = {"children": [{"uri": "/other", "folder": True}]}
        other_data = {"children": [{"uri": "/css", "folder": True}]}
        css_data = {"children": []}

        async def fake_get(repo, path=""):
            if path == "":
                return root_data
            if path == "other":
                return other_data
            if path == "other/css":
                return css_data
            return {"children": []}

        with patch.object(art_utils, "get_artifactory_data", new=fake_get):
            result = await art_utils.find_folder_path(_FAKE_REPO, "css", path="")
        assert result == "other/css"


# ===========================================================================
# 4. fetch_repo_files()
# ===========================================================================

class TestFetchRepoFiles:
    @pytest.mark.asyncio
    async def test_no_file_and_no_folder_returns_empty_list(self):
        result = await art_utils.fetch_repo_files(_FAKE_REPO, folder_path="", file="")
        assert result == []

    @pytest.mark.asyncio
    async def test_file_arg_delegates_to_find_file_in_repo(self):
        fake_result = [{"name": "f.pdf", "path": "http://x/f.pdf", "type": "pdf", "product": "Artifactory"}]
        with patch.object(art_utils, "find_file_in_repo", new=AsyncMock(return_value=fake_result)):
            result = await art_utils.fetch_repo_files(_FAKE_REPO, file="f.pdf")
        assert result == fake_result

    @pytest.mark.asyncio
    async def test_file_arg_not_found_returns_empty_list(self):
        with patch.object(art_utils, "find_file_in_repo", new=AsyncMock(return_value=[])):
            result = await art_utils.fetch_repo_files(_FAKE_REPO, file="missing.pdf")
        assert result == []

    @pytest.mark.asyncio
    async def test_folder_path_not_found_returns_empty_list(self):
        with patch.object(art_utils, "find_folder_path", new=AsyncMock(return_value=None)):
            result = await art_utils.fetch_repo_files(_FAKE_REPO, folder_path="no/such/path")
        assert result == []

    @pytest.mark.asyncio
    async def test_folder_path_found_lists_files(self):
        folder_data = {
            "children": [
                {"uri": "/file1.pdf", "folder": False},
                {"uri": "/file2.zip", "folder": False},
                {"uri": "/subdir", "folder": True},  # folders are skipped
            ]
        }
        with (
            patch.object(art_utils, "find_folder_path", new=AsyncMock(return_value="docs")),
            patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=folder_data)),
        ):
            result = await art_utils.fetch_repo_files(_FAKE_REPO, folder_path="docs")
        assert len(result) == 2
        names = [r["name"] for r in result]
        assert "file1.pdf" in names
        assert "file2.zip" in names

    @pytest.mark.asyncio
    async def test_folder_path_no_data_returns_empty_list(self):
        with (
            patch.object(art_utils, "find_folder_path", new=AsyncMock(return_value="docs")),
            patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=None)),
        ):
            result = await art_utils.fetch_repo_files(_FAKE_REPO, folder_path="docs")
        assert result == []


# ===========================================================================
# 5. download_repo_file()
# ===========================================================================

class TestDownloadRepoFile:
    @pytest.mark.asyncio
    @respx.mock
    async def test_successful_download_returns_bytes(self):
        # Arrange: resolve_path returns a real URL
        fake_entry = [{"path": f"{_FAKE_BASE}/{_FAKE_REPO}/myfile.bin"}]
        download_url = f"{_FAKE_BASE}/{_FAKE_REPO}/myfile.bin"
        respx.get(download_url).mock(return_value=httpx.Response(200, content=b"binary-data"))
        with patch.object(art_utils, "find_file_in_repo", new=AsyncMock(return_value=fake_entry)):
            result = await art_utils.download_repo_file("myfile.bin", _FAKE_REPO)
        assert result == b"binary-data"

    @pytest.mark.asyncio
    @respx.mock
    async def test_http_error_raises_runtime_error(self):
        fake_entry = [{"path": f"{_FAKE_BASE}/{_FAKE_REPO}/myfile.bin"}]
        download_url = f"{_FAKE_BASE}/{_FAKE_REPO}/myfile.bin"
        respx.get(download_url).mock(return_value=httpx.Response(403, text="Forbidden"))
        with patch.object(art_utils, "find_file_in_repo", new=AsyncMock(return_value=fake_entry)):
            with pytest.raises(RuntimeError, match="Failed to download file from Artifactory"):
                await art_utils.download_repo_file("myfile.bin", _FAKE_REPO)


# ===========================================================================
# 6. Partner Share Folder (pr-partner-generic-prod-local -> remote)
# ===========================================================================

class TestPartnerShareFolder:
    @pytest.mark.asyncio
    @respx.mock
    async def test_get_artifactory_data_uses_partner_setting_for_local_repo(self):
        partner_base = art_utils._normalize_artifactory_base(
            art_utils.settings.PARTNER_ARTIFACTORY_URL
        )
        expected_url = (
            f"{partner_base}/api/storage/"
            f"{art_utils.LOCAL_REPO_NAME}/partner-logoA-pyrenees-T-JKL"
        )
        respx.get(expected_url).mock(return_value=httpx.Response(200, json={"children": []}))
        result = await art_utils.get_artifactory_data(
            art_utils.LOCAL_REPO_NAME, "partner-logoA-pyrenees-T-JKL"
        )
        assert result == {"children": []}

    def test_construct_partner_download_url(self):
        url = art_utils.construct_partner_download_url("partner-1234-pyrenees-9876", "/sk_test_file.txt")
        assert url == (
            "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/"
            "partner-1234-pyrenees-9876/sk_test_file.txt"
        )

        nested_url = art_utils.construct_partner_download_url(
            "partner-logoA-pyrenees-T-JKL", "test1/example.txt"
        )
        assert nested_url == (
            "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/"
            "partner-logoA-pyrenees-T-JKL/test1/example.txt"
        )

    @pytest.mark.asyncio
    async def test_find_partner_folder_for_site_matches_numeric_and_alphanumeric(self):
        root_data = {
            "children": [
                {"uri": "/partner-1234-pyrenees-9876", "folder": True},
                {"uri": "/partner-logoA-pyrenees-T-JKL", "folder": True},
                {"uri": "/partner-11001112-mips-99992119", "folder": True},
            ]
        }
        with patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=root_data)):
            assert await art_utils.find_partner_folder_for_site("9876") == "partner-1234-pyrenees-9876"
            assert await art_utils.find_partner_folder_for_site("t-jkl") == "partner-logoA-pyrenees-T-JKL"
            assert await art_utils.find_partner_folder_for_site("0000") is None
            assert await art_utils.find_partner_folder_for_site("  ") is None

    @pytest.mark.asyncio
    async def test_find_partner_folder_propagates_artifactory_error(self):
        with patch.object(
            art_utils,
            "get_artifactory_data",
            new=AsyncMock(side_effect=RuntimeError("Artifactory request failed")),
        ):
            with pytest.raises(RuntimeError, match="Artifactory request failed"):
                await art_utils.find_partner_folder_for_site("T-JKL")

    @pytest.mark.asyncio
    async def test_fetch_partner_folder_contents_recursive_and_skips_hidden(self):
        root_folder = {
            "lastModified": "2026-12-02T19:49:47Z",
            "children": [
                {"uri": "/.keep", "folder": False},
                {"uri": "/.gitkeep", "folder": False},
                {"uri": "/small.txt", "folder": False},
                {"uri": "/test1", "folder": True},
            ],
        }
        sub_folder = {
            "lastModified": "2026-12-04T09:09:23Z",
            "children": [
                {"uri": "/example.txt", "folder": False},
            ],
        }

        async def fake_get(repo, path=""):
            if path == "partner-logoA-pyrenees-T-JKL":
                return root_folder
            if path == "partner-logoA-pyrenees-T-JKL/test1":
                return sub_folder
            return None

        with patch.object(art_utils, "get_artifactory_data", new=fake_get):
            files, tree = await art_utils.fetch_partner_folder_contents(
                art_utils.LOCAL_REPO_NAME, "partner-logoA-pyrenees-T-JKL"
            )

        assert len(files) == 2
        assert files[0]["name"] == "small.txt"
        assert files[0]["url"] == (
            "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/"
            "partner-logoA-pyrenees-T-JKL/small.txt"
        )
        assert files[1]["name"] == "example.txt"
        assert files[1]["url"] == (
            "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/"
            "partner-logoA-pyrenees-T-JKL/test1/example.txt"
        )
        assert tree["name"] == "partner-logoA-pyrenees-T-JKL"
        assert len(tree["files"]) == 1
        assert len(tree["subfolders"]) == 1
        assert tree["subfolders"][0]["name"] == "test1"
        assert len(tree["subfolders"][0]["files"]) == 1

    @pytest.mark.asyncio
    async def test_fetch_partner_folder_contents_missing_returns_empty(self):
        with patch.object(art_utils, "get_artifactory_data", new=AsyncMock(return_value=None)):
            files, tree = await art_utils.fetch_partner_folder_contents(
                art_utils.LOCAL_REPO_NAME, "missing-group"
            )
        assert files == []
        assert tree["files"] == []
        assert tree["subfolders"] == []

    @pytest.mark.asyncio
    async def test_get_partner_share_data_found(self):
        sample_files = [
            {
                "name": "small.txt",
                "folder": "General",
                "url": "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-logoA-pyrenees-T-JKL/small.txt",
                "size": "—",
                "date": "2026-12-02 19:49:47",
            },
            {
                "name": "example.txt",
                "folder": "test1",
                "url": "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-logoA-pyrenees-T-JKL/test1/example.txt",
                "size": "—",
                "date": "2026-12-04 09:09:23",
            },
        ]
        sample_tree = {
            "name": "partner-logoA-pyrenees-T-JKL",
            "path": "",
            "type": "folder",
            "files": [sample_files[0]],
            "subfolders": [
                {
                    "name": "test1",
                    "path": "test1",
                    "type": "folder",
                    "files": [sample_files[1]],
                    "subfolders": [],
                }
            ],
        }
        with (
            patch.object(
                art_utils,
                "find_partner_folder_for_site",
                new=AsyncMock(return_value="partner-logoA-pyrenees-T-JKL"),
            ),
            patch.object(
                art_utils,
                "fetch_partner_folder_contents",
                new=AsyncMock(return_value=(sample_files, sample_tree)),
            ),
        ):
            result = await art_utils.get_partner_share_data("T-JKL")

        assert result["exists"] is True
        assert result["siteId"] == "T-JKL"
        assert result["groupName"] == "partner-logoA-pyrenees-T-JKL"
        assert result["totalCount"] == 2
        assert [f["version"] for f in result["folders"]] == ["General", "test1"]
        assert result["tree"] == sample_tree

    @pytest.mark.asyncio
    async def test_get_partner_share_data_not_found(self):
        with patch.object(art_utils, "find_partner_folder_for_site", new=AsyncMock(return_value=None)):
            result = await art_utils.get_partner_share_data("unknown")
        assert result == {
            "exists": False,
            "siteId": "unknown",
            "groupName": None,
            "totalCount": 0,
            "folders": [],
            "tree": None,
        }
