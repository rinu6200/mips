import pytest
from unittest.mock import MagicMock, patch
from services.component_files_repo import ComponentFilesRepo, get_component_files_repo

def test_component_files_repo_methods():
    repo = ComponentFilesRepo()
    repo.get_item = MagicMock(return_value={"componentId": "c1", "name": "comp1"})
    repo.batch_get_items = MagicMock(return_value=[{"componentId": "c1"}, {"componentId": "c2"}])

    res = repo.get_component_by_id("c1")
    assert res == {"componentId": "c1", "name": "comp1"}
    repo.get_item.assert_called_once_with(key={"componentId": "c1"})

    empty_batch = repo.get_components_by_ids([])
    assert empty_batch == []

    batch_res = repo.get_components_by_ids(["c1", "c2"])
    assert len(batch_res) == 2
    repo.batch_get_items.assert_called_once_with([{"componentId": "c1"}, {"componentId": "c2"}])

def test_get_component_files_repo_singleton():
    with patch("services.component_files_repo._repo", None):
        r1 = get_component_files_repo()
        r2 = get_component_files_repo()
        assert r1 is r2
