import pytest
from unittest.mock import MagicMock, patch
from services.feature_flag_service import FeatureFlagService
from services.feature_flag_repo import FeatureFlagRepo

def test_feature_flag_repo_build_key():
    with patch("services.feature_flag_repo.settings") as mock_settings:
        mock_settings.DYNAMODB_ACCESS_FLAG_TABLE = "dummy-table"
        repo = FeatureFlagRepo()
        key = repo.build_key("NEW_FEATURE", "dev")
        assert key == {"feature": "NEW_FEATURE", "env": "dev"}

def test_feature_flag_service_get_all_flags():
    service = FeatureFlagService()
    service.repo.scan_all = MagicMock(return_value=[{"feature": "f1", "env": "dev", "status": 1}])

    res = service.get_all_flags()
    assert res["message"] == "success"
    assert res["result"] == [{"feature": "f1", "env": "dev", "status": 1}]
    service.repo.scan_all.assert_called_once()

def test_feature_flag_service_get_flag():
    service = FeatureFlagService()
    service.repo.get_item = MagicMock(return_value={"feature": "f1", "env": "dev", "status": 1})

    res = service.get_flag("f1", "dev")
    assert res["message"] == "success"
    assert res["result"]["status"] == 1

def test_feature_flag_service_create_flag():
    service = FeatureFlagService()
    service.repo.now_iso = MagicMock(return_value="2026-09-25T12:00:00Z")
    service.repo.create_item = MagicMock(return_value={"feature": "f1", "env": "dev", "status": 1})

    res = service.create_flag("f1", "dev", 1)
    assert res["message"] == "success"
    service.repo.create_item.assert_called_once_with(
        {
            "feature": "f1",
            "env": "dev",
            "status": 1,
            "createdAt": "2026-09-25T12:00:00Z",
            "lastUpdated": "2026-09-25T12:00:00Z",
        },
        condition_expression="attribute_not_exists(pk) AND attribute_not_exists(sk)"
    )

def test_feature_flag_service_update_flag_not_found():
    service = FeatureFlagService()
    service.repo.get_item = MagicMock(return_value=None)

    with pytest.raises(ValueError) as exc_info:
        service.update_flag("non_existent", "prod", 0)
    assert "Feature flag not found" in str(exc_info.value)

def test_feature_flag_service_update_flag_success():
    service = FeatureFlagService()
    service.repo.get_item = MagicMock(return_value={"feature": "f1", "env": "prod", "status": 1})
    service.repo.now_iso = MagicMock(return_value="2026-09-25T12:05:00Z")
    service.repo.update_item = MagicMock(return_value={"feature": "f1", "env": "prod", "status": 0})

    res = service.update_flag("f1", "prod", 0)
    assert res["message"] == "updated successfully"
    assert res["result"]["status"] == 0
    service.repo.update_item.assert_called_once_with(
        key={"feature": "f1", "env": "prod"},
        updates={"status": 0, "lastUpdated": "2026-09-25T12:05:00Z"}
    )
