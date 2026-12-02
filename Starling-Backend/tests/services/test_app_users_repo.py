import os
from unittest.mock import MagicMock, patch

import pytest
from botocore.exceptions import ClientError

from services.app_users_repo import AppUsersRepo, get_app_users_repo


@pytest.fixture
def repo():
    with patch.dict(os.environ, {"AWS_REGION": "us-east-1"}, clear=True):
        with patch("services.app_users_repo.boto3.resource") as resource:
            instance = AppUsersRepo()
            instance.table = MagicMock()
            yield instance


def test_init_requires_region():
    with patch.dict(os.environ, {}, clear=True):
        with pytest.raises(ValueError, match="AWS_REGION not set"):
            AppUsersRepo()


def test_init_uses_default_table_without_optional_credentials():
    with patch.dict(os.environ, {"AWS_REGION": "us-east-1"}, clear=True):
        with patch("services.app_users_repo.boto3.resource") as resource:
            AppUsersRepo()
    resource.assert_called_once_with("dynamodb", region_name="us-east-1")
    resource.return_value.Table.assert_called_once_with("starling-app-users")


def test_create_user_normalizes_email_and_sets_conditional_write(repo):
    item = repo.create_user(" User@Example.COM ")

    assert item["pk"] == "EMAIL#user@example.com"
    assert item["email"] == "user@example.com"
    assert item["userId"]
    assert item["createdAt"] == item["updatedAt"]
    repo.table.put_item.assert_called_once_with(
        Item=item,
        ConditionExpression="attribute_not_exists(pk)",
    )


def test_get_or_create_returns_existing_user(repo):
    existing = {"email": "user@example.com"}
    repo.table.get_item.return_value = {"Item": existing}

    assert repo.get_or_create_user("USER@example.com") == existing
    repo.table.put_item.assert_not_called()


def test_get_or_create_returns_user_created_by_concurrent_request(repo):
    created = {"email": "user@example.com"}
    repo.table.get_item.side_effect = [{}, {"Item": created}]
    repo.table.put_item.side_effect = ClientError(
        {"Error": {"Code": "ConditionalCheckFailedException", "Message": "exists"}},
        "PutItem",
    )

    assert repo.get_or_create_user("user@example.com") == created
    assert repo.table.get_item.call_count == 2


def test_get_or_create_reraises_unexpected_client_error(repo):
    error = ClientError(
        {"Error": {"Code": "InternalServerError", "Message": "failed"}},
        "PutItem",
    )
    repo.table.get_item.return_value = {}
    repo.table.put_item.side_effect = error

    with pytest.raises(ClientError):
        repo.get_or_create_user("user@example.com")


def test_get_app_users_repo_reuses_singleton(monkeypatch):
    import services.app_users_repo as app_users_repo

    instance = object()
    factory = MagicMock(return_value=instance)
    monkeypatch.setattr(app_users_repo, "_app_users_repo", None)
    monkeypatch.setattr(app_users_repo, "AppUsersRepo", factory)

    assert get_app_users_repo() is instance
    assert get_app_users_repo() is instance
    factory.assert_called_once_with()
