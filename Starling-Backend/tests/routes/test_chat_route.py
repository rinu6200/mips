import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi.testclient import TestClient
from fastapi import HTTPException
from openai import OpenAIError
from application import app
from configurator.deps import get_current_user, get_ip_names_registry
from configurator.ip_names import IpNamesRegistry
from routes.chat import (
    _get_nova_client,
    _get_knowledge_base_name,
    KNOWLEDGE_BASE_NOTICE,
    NO_KNOWLEDGE_BASE_NOTICE,
)

client = TestClient(app, raise_server_exceptions=False)


def _registry() -> IpNamesRegistry:
    table = MagicMock()
    table.scan.return_value = {
        "Items": [
            {"ipId": "ip8527", "displayName": "I8500", "status": "published"},
            {"ipId": "ip2401", "displayName": "M8500", "status": "published"},
            {"ipId": "ip3878", "displayName": "S8200", "status": "draft"},
        ]
    }
    return IpNamesRegistry(table)


def _user(allowed=frozenset({"ip8527"})):
    return {
        "userId": "user@example.com",
        "email": "user@example.com",
        "displayName": "User",
        "logos": {},
        "allowedIpIds": allowed,
        "entraGroupDisplayNames": frozenset(),
    }


@pytest.fixture(autouse=True)
def _auth_overrides():
    """Authenticated user with access to I8500 only."""
    app.dependency_overrides[get_current_user] = lambda: _user()
    app.dependency_overrides[get_ip_names_registry] = _registry
    yield
    app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# Unit tests for helpers
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    ("product", "expected"),
    [("I8500", "product-i8500"), (" M8500 ", "product-m8500"), ("new_prod-1", "product-new_prod-1")],
)
def test_get_knowledge_base_name(product, expected):
    assert _get_knowledge_base_name(product) == expected


@pytest.mark.parametrize("product", ["", "  ", "../product", "invalid product"])
def test_get_knowledge_base_name_invalid(product):
    with pytest.raises(HTTPException) as exc:
        _get_knowledge_base_name(product)
    assert exc.value.status_code == 400


def test_get_nova_client_missing_config():
    with patch("routes.chat.settings.NOVA_API_KEY", None), \
         patch("routes.chat._nova_client", None):
        with pytest.raises(HTTPException) as exc:
            _get_nova_client()
        assert exc.value.status_code == 500

    with patch("routes.chat.settings.NOVA_API_KEY", "key"), \
         patch("routes.chat.settings.NOVA_API_BASE_URL", None), \
         patch("routes.chat._nova_client", None):
        with pytest.raises(HTTPException) as exc:
            _get_nova_client()
        assert exc.value.status_code == 500


def test_get_nova_client_success():
    with patch("routes.chat.settings.NOVA_API_KEY", "key"), \
         patch("routes.chat.settings.NOVA_API_BASE_URL", "https://nova.api"), \
         patch("routes.chat.settings.NOVA_REQUEST_TIMEOUT_SECONDS", 30), \
         patch("routes.chat._nova_client", None):
        c = _get_nova_client()
        assert c is not None


# ---------------------------------------------------------------------------
# POST /api/chat/configurator/{product}
# ---------------------------------------------------------------------------

def test_chat_configurator_requires_authentication():
    # Use the real get_current_user: no cookie and no Bearer token.
    del app.dependency_overrides[get_current_user]
    res = client.post("/api/chat/configurator/ip8527", json={"messages": [{"role": "user", "content": "hi"}]})
    assert res.status_code == 401


@pytest.mark.parametrize("product", ["M8500", "ip2401", "ip3878", "S8200"])
def test_chat_configurator_without_ip_access_returns_404(product):
    """No access looks the same as an unknown product, so IP names are not revealed."""
    res = client.post(f"/api/chat/configurator/{product}", json={"messages": [{"role": "user", "content": "hi"}]})
    assert res.status_code == 404


@pytest.mark.parametrize("product", ["nope", "ip0000", "  "])
def test_chat_configurator_unknown_product(product):
    res = client.post(f"/api/chat/configurator/{product}", json={"messages": [{"role": "user", "content": "hi"}]})
    assert res.status_code == 404


def _chat_and_capture(product: str):
    """POST a chat for ``product``; return (status, KB name looked up, system prompt)."""
    mock_client = MagicMock()
    mock_client.chat.completions.create = AsyncMock(side_effect=OpenAIError("stop here"))
    with patch("routes.chat._knowledge_base_exists", new_callable=AsyncMock, return_value=True) as lookup, \
         patch("routes.chat._get_nova_client", return_value=mock_client):
        res = client.post(
            f"/api/chat/configurator/{product}",
            json={"messages": [{"role": "user", "content": "hi"}]},
        )
    kb = lookup.await_args.args[0] if lookup.await_args else None
    create = mock_client.chat.completions.create.await_args
    prompt = create.kwargs["messages"][0]["content"] if create else None
    return res.status_code, kb, prompt


@pytest.mark.parametrize("product", ["ip8527", "IP8527", "I8500", "i8500", " I8500 "])
def test_chat_configurator_accepts_ip_id_or_display_name(product):
    """IP id is the primary form; display name still works for older frontends."""
    status, kb, prompt = _chat_and_capture(product)
    assert status == 502  # reached Nova (mocked to fail) after the access check
    assert kb == "product-i8500"
    assert "I8500 processor configurations" in prompt
    assert "ip8527" not in prompt.lower()


def test_chat_configurator_ip_id_uses_db_display_name_for_knowledge_base():
    """An IP whose id and display name differ (ip3878 / S8200) uses the display name for Nova."""
    app.dependency_overrides[get_current_user] = lambda: _user(frozenset({"ip3878"}))
    status, kb, prompt = _chat_and_capture("ip3878")
    assert status == 502
    assert kb == "product-s8200"
    assert "S8200 processor configurations" in prompt


def test_chat_configurator_invalid_json():
    res = client.post(
        "/api/chat/configurator/I8500",
        content="invalid-json",
        headers={"Content-Type": "application/json"}
    )
    assert res.status_code == 400


def test_chat_configurator_invalid_messages_structure():
    with patch("routes.chat._get_nova_client"), \
         patch("routes.chat._knowledge_base_exists", new_callable=AsyncMock, return_value=False):

        # Empty messages
        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": []}
        )
        assert res.status_code == 400

        # Non-dict message item
        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": ["string-instead-of-dict"]}
        )
        assert res.status_code == 400

        # Invalid role
        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": [{"role": "system", "content": "not allowed"}]}
        )
        assert res.status_code == 400

        # Empty content
        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": [{"role": "user", "content": "   "}]}
        )
        assert res.status_code == 400


def test_chat_configurator_upstream_error():
    mock_client = MagicMock()
    mock_client.chat.completions.create = AsyncMock(side_effect=OpenAIError("Upstream timeout"))

    with patch("routes.chat._knowledge_base_exists", new_callable=AsyncMock, return_value=False), \
         patch("routes.chat._get_nova_client", return_value=mock_client):

        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": [{"role": "user", "content": "hello"}]}
        )
        assert res.status_code == 502


@pytest.mark.parametrize("knowledge_base_exists", [True, False])
def test_chat_configurator_with_rich_form_context_streaming_success(knowledge_base_exists):
    async def mock_stream_gen():
        chunk1 = MagicMock()
        chunk1.model_dump_json.return_value = '{"id":"1","choices":[{"delta":{"content":"Hello"}}]}'
        chunk2 = MagicMock()
        chunk2.model_dump_json.return_value = '{"id":"2","choices":[{"delta":{"content":" world"}}]}'
        yield chunk1
        yield chunk2

    mock_client = MagicMock()
    mock_client.chat.completions.create = AsyncMock(return_value=mock_stream_gen())

    form_context = {
        "formName": "I8500 Processor Configuration",
        "sections": [
            {
                "title": "Core Settings",
                "description": "General settings",
                "questions": [
                    {
                        "id": "q_hidden",
                        "label": "Hidden Secret",
                        "visibilityMode": "hidden"
                    },
                    {
                        "id": "q_cores",
                        "label": "Core Count",
                        "type": "select",
                        "infoText": "Select number of cores",
                        "helpText": "1-8 cores",
                        "options": ["1", "2", "4"],
                        "showIf": [{"field": "q_enable", "condition": "==", "value": "yes"}]
                    },
                    {
                        "id": "q_calc",
                        "label": "L1 Cache Size",
                        "type": "calculated",
                        "dependsOn": ["q_cores"]
                    },
                    {
                        "id": "q_dynamic",
                        "label": "Memory Bus",
                        "type": "select",
                        "isDynamic": True,
                        "dynamicDependsOn": ["q_cores"],
                        "options": ["64bit", "128bit"],
                        "allDynamicOptions": {
                            "1": ["64bit"],
                            "4": ["128bit"]
                        }
                    },
                    {
                        "id": "q_disabled",
                        "label": "Legacy Mode",
                        "visibilityMode": "disabled",
                        "type": "text"
                    }
                ]
            }
        ]
    }

    form_data = {
        "q_cores": "4",
        "q_calc": "32KB",
        "q_dynamic": "128bit",
        "q_disabled": "off"
    }

    with patch("routes.chat._knowledge_base_exists", new_callable=AsyncMock, return_value=knowledge_base_exists) as lookup, \
         patch("routes.chat._get_nova_client", return_value=mock_client):

        res = client.post(
            "/api/chat/configurator/I8500",
            json={
                "messages": [{"role": "user", "content": "What is the cache size?"}],
                "formContext": form_context,
                "formData": form_data
            }
        )
        assert res.status_code == 200
        assert "text/event-stream" in res.headers.get("content-type", "")
        body_text = res.text
        assert "Hello" in body_text
        assert "[DONE]" in body_text
        lookup.assert_awaited_once_with("product-i8500")
        create_args = mock_client.chat.completions.create.await_args.kwargs
        prompt = create_args["messages"][0]["content"]
        assert "Core Count" in prompt
        assert ">>> CURRENT VALUE: 4 <<<" in prompt
        assert "Hidden Secret" not in prompt
        assert "L1 Cache Size [id: q_calc] (auto-calculated, read-only)" in prompt
        assert "Legacy Mode [id: q_disabled] (read-only / disabled)" in prompt
        if knowledge_base_exists:
            assert create_args["extra_headers"] == {"X-Nova-Knowledge-Bases": "product-i8500"}
            assert KNOWLEDGE_BASE_NOTICE in prompt
            assert NO_KNOWLEDGE_BASE_NOTICE not in prompt
        else:
            assert "extra_headers" not in create_args
            assert NO_KNOWLEDGE_BASE_NOTICE in prompt
            assert KNOWLEDGE_BASE_NOTICE not in prompt

