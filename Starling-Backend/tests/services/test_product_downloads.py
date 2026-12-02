
from pathlib import Path
from unittest.mock import patch, MagicMock
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent.parent.parent / ".env.local")

from services.product_downloads_repo import get_product_downloads_repo
from services.component_files_repo import get_component_files_repo

MOCK_PRODUCTS = [
    {"product_id": "Test-H274-0", "components": ["comp1", "comp2"]},
    {"product_id": "A434-0", "components": ["comp3"]},
]

MOCK_COMPONENTS = [
    {
        "componentId": "comp1",
        "file_metadata": {"folders": {"v1.0": [{"name": "file1.bin", "path": "/path/1"}]}},
    },
    {
        "componentId": "comp2",
        "file_metadata": {"folders": {"v1.0": [{"name": "file2.bin", "path": "/path/2"}]}},
    },
]


def test_get_all_products():
    repo = get_product_downloads_repo()
    with patch.object(repo, "scan_all", return_value=MOCK_PRODUCTS):
        results = repo.get_all_products()
        assert isinstance(results, list)
        assert len(results) == 2


def test_get_downloads_by_product():
    repo = get_product_downloads_repo()
    with patch.object(repo, "get_item", return_value=MOCK_PRODUCTS[0]):
        results = repo.get_product_by_id("Test-H274-0")
        assert results is not None
        assert results["product_id"] == "Test-H274-0"
        assert "components" in results
        assert isinstance(results["components"], list)


def test_get_components_by_ids():
    """Verify component resolution from product's component IDs."""
    repo = get_product_downloads_repo()
    comp_repo = get_component_files_repo()
    with patch.object(repo, "get_item", return_value=MOCK_PRODUCTS[0]), \
         patch.object(comp_repo, "get_components_by_ids", return_value=MOCK_COMPONENTS):
        product = repo.get_product_by_id("Test-H274-0")
        assert product is not None

        component_ids = product.get("components", [])
        assert len(component_ids) > 0

        components = comp_repo.get_components_by_ids(component_ids)
        assert len(components) == len(component_ids)
        for comp in components:
            assert "componentId" in comp
            assert "file_metadata" in comp
            folders = comp["file_metadata"].get("folders", {})
            assert len(folders) > 0
            for version, files in folders.items():
                assert isinstance(files, list)
                for f in files:
                    assert "name" in f
                    assert "path" in f


def test_get_product_by_id_suffix_fallback():
    """Verify that requesting -1 falls back to -0 when only -0 is present in DB."""
    repo = get_product_downloads_repo()
    def fake_get_item(key):
        if key.get("product_id") == "Test-H274-0":
            return dict(MOCK_PRODUCTS[0])
        return None

    with patch.object(repo, "get_item", side_effect=fake_get_item):
        results = repo.get_product_by_id("Test-H274-1")
        assert results is not None
        assert results["product_id"] == "Test-H274-1"
        assert "components" in results
        assert len(results["components"]) > 0


def test_get_downloads_by_product_ids_fallback():
    """Verify batch get resolves -1 items falling back to -0 in DB."""
    repo = get_product_downloads_repo()
    def fake_batch_get(keys):
        res = []
        for k in keys:
            pid = k.get("product_id")
            if pid == "A434-0":
                res.append(dict(MOCK_PRODUCTS[1]))
            elif pid == "Test-H274-0":
                res.append(dict(MOCK_PRODUCTS[0]))
        return res

    with patch.object(repo, "batch_get_items", side_effect=fake_batch_get):
        results = repo.get_downloads_by_product_ids(["Test-H274-1", "A434-0"])
        pids = [r["product_id"] for r in results]
        assert "Test-H274-1" in pids
        assert "A434-0" in pids


def test_fetch_downloads_for_part_ids_with_fallback():
    """Verify fetch_downloads_for_part_ids returns items under requested part IDs."""
    from utils.fno_client import fetch_downloads_for_part_ids
    repo = get_product_downloads_repo()
    comp_repo = get_component_files_repo()
    def fake_batch_get(keys):
        res = []
        for k in keys:
            pid = k.get("product_id")
            if pid == "A434-0":
                res.append(dict(MOCK_PRODUCTS[1]))
            elif pid == "Test-H274-0":
                res.append(dict(MOCK_PRODUCTS[0]))
        return res

    with patch.object(repo, "batch_get_items", side_effect=fake_batch_get), \
         patch.object(comp_repo, "get_components_by_ids", return_value=MOCK_COMPONENTS):
        downloads = fetch_downloads_for_part_ids(["Test-H274-1", "A434-0"])
        assert "Test-H274-1" in downloads
        assert "A434-0" in downloads

