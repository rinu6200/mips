from unittest.mock import MagicMock, patch

from services.mips_components_repo import (
    MipsComponentsRepo,
    _unwrap_dynamo_val,
    get_mips_components_repo,
)


def test_unwrap_component_values_and_normalize_legacy_fields():
    assert _unwrap_dynamo_val(
        {"componentId": {"S": "c1"}, "nested": {"M": {"count": {"N": "2"}}}}
    ) == {"componentId": "c1", "nested": {"count": 2}}

    repo = MipsComponentsRepo.__new__(MipsComponentsRepo)
    assert repo._normalize_component(None) is None
    assert repo._normalize_component(
        {"ComponentId": {"S": "c1"}, "url": {"S": "https://example.test"}, "name": {"S": "Core"}}
    ) == {
        "ComponentId": "c1",
        "url": "https://example.test",
        "name": "Core",
        "componentId": "c1",
        "Link": "https://example.test",
        "component_friendly_name": "Core",
    }


def test_normalize_component_defaults_and_lookup_variants():
    repo = MipsComponentsRepo.__new__(MipsComponentsRepo)
    assert repo._normalize_component({"id": "c2"})["component_friendly_name"] == "Component c2"
    assert repo._normalize_component({"componentId": "c3", "path": "/c3"})["Link"] == "/c3"
    assert repo.get_component_by_id("") is None

    repo.get_item = MagicMock(return_value={"componentId": "c1"})
    repo.batch_get_items = MagicMock(return_value=[{"id": "c2"}, None])
    assert repo.get_component_by_id("c1")["componentId"] == "c1"
    assert repo.get_components_by_ids([]) == []
    assert [item["componentId"] for item in repo.get_components_by_ids(["c2", " "])] == ["c2"]
    repo.batch_get_items.assert_called_once_with([{"componentId": "c2"}])

    with patch("services.mips_components_repo._repo", None):
        first = get_mips_components_repo()
        assert get_mips_components_repo() is first
