import pytest
from unittest.mock import MagicMock, patch
from services.siteid_name_mapping_repo import SiteIdNameMappingRepo, get_siteid_name_mapping_repo

def test_siteid_name_mapping_repo_basic_methods():
    repo = SiteIdNameMappingRepo()
    repo.get_item = MagicMock(return_value={"id": "101", "name": "Site A"})
    repo.batch_get_items = MagicMock(return_value=[{"id": "101"}, {"id": "102"}])

    res = repo.get_by_id("101")
    assert res["name"] == "Site A"
    repo.get_item.assert_called_once_with(key={"id": "101"})

    res_batch = repo.batch_get_by_ids(["101", "102"])
    assert len(res_batch) == 2

def test_get_mappings_for_ids_with_children():
    repo = SiteIdNameMappingRepo()

    # Empty case
    assert repo.get_mappings_for_ids_with_children([]) == []

    # Non-empty case with parent lookup and paginated scan
    repo.batch_get_by_ids = MagicMock(side_effect=[
        [{"id": "1", "parentId": "10"}], # step 1
        [{"id": "10"}]                     # step 3
    ])

    repo.table = MagicMock()
    repo.table.scan.side_effect = [
        {"Items": [{"id": "2", "parentId": "1"}], "LastEvaluatedKey": "key1"},
        {"Items": [{"id": "3", "parentId": "1"}]}
    ]

    res = repo.get_mappings_for_ids_with_children(["1"])
    assert len(res) == 4 # id 1, parent 10, child 2, child 3
    ids = [item["id"] for item in res]
    assert "1" in ids
    assert "10" in ids
    assert "2" in ids
    assert "3" in ids

def test_get_siteid_name_mapping_repo_singleton():
    with patch("services.siteid_name_mapping_repo._repo", None):
        r1 = get_siteid_name_mapping_repo()
        r2 = get_siteid_name_mapping_repo()
        assert r1 is r2
