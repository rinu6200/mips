import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi.testclient import TestClient
from fastapi import HTTPException
from openai import OpenAIError
from application import app
from routes.chat import (
    _get_nova_client,
    _get_knowledge_base_name,
    KNOWLEDGE_BASE_NOTICE,
    NO_KNOWLEDGE_BASE_NOTICE,
)

client = TestClient(app, raise_server_exceptions=False)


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

def test_chat_configurator_missing_group_config():
    with patch("routes.chat.settings.EXTERNAL_GROUP_MIPS_COM", None):
        res = client.post("/api/chat/configurator/I8500", json={"messages": [{"role": "user", "content": "hi"}]})
        assert res.status_code == 500


def test_chat_configurator_session_invalid():
    with patch("routes.chat.settings.EXTERNAL_GROUP_MIPS_COM", "grp-mips"):
        with patch("routes.chat.validate_user_session", side_effect=HTTPException(status_code=401, detail="Invalid session")):
            res = client.post(
                "/api/chat/configurator/I8500",
                json={"messages": [{"role": "user", "content": "hi"}]},
                cookies={"user_session": "bad"}
            )
            assert res.status_code == 401


def test_chat_configurator_invalid_json():
    with patch("routes.chat.settings.EXTERNAL_GROUP_MIPS_COM", "grp-mips"), \
         patch("routes.chat.validate_user_session", return_value={"mail": "user@mips.com"}):
        res = client.post(
            "/api/chat/configurator/I8500",
            content="invalid-json",
            headers={"Content-Type": "application/json"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 400


def test_chat_configurator_invalid_messages_structure():
    with patch("routes.chat.settings.EXTERNAL_GROUP_MIPS_COM", "grp-mips"), \
         patch("routes.chat.validate_user_session", return_value={"mail": "user@mips.com"}), \
         patch("routes.chat._get_nova_client"), \
         patch("routes.chat._knowledge_base_exists", new_callable=AsyncMock, return_value=False):

        # Empty messages
        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": []},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 400

        # Non-dict message item
        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": ["string-instead-of-dict"]},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 400

        # Invalid role
        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": [{"role": "system", "content": "not allowed"}]},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 400

        # Empty content
        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": [{"role": "user", "content": "   "}]},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 400


def test_chat_configurator_upstream_error():
    mock_client = MagicMock()
    mock_client.chat.completions.create = AsyncMock(side_effect=OpenAIError("Upstream timeout"))

    with patch("routes.chat.settings.EXTERNAL_GROUP_MIPS_COM", "grp-mips"), \
         patch("routes.chat.validate_user_session", return_value={"mail": "user@mips.com"}), \
         patch("routes.chat._knowledge_base_exists", new_callable=AsyncMock, return_value=False), \
         patch("routes.chat._get_nova_client", return_value=mock_client):

        res = client.post(
            "/api/chat/configurator/I8500",
            json={"messages": [{"role": "user", "content": "hello"}]},
            cookies={"user_session": "valid"}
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

    with patch("routes.chat.settings.EXTERNAL_GROUP_MIPS_COM", "grp-mips"), \
         patch("routes.chat.validate_user_session", return_value={"mail": "user@mips.com"}), \
         patch("routes.chat._knowledge_base_exists", new_callable=AsyncMock, return_value=knowledge_base_exists) as lookup, \
         patch("routes.chat._get_nova_client", return_value=mock_client):

        res = client.post(
            "/api/chat/configurator/I8500",
            json={
                "messages": [{"role": "user", "content": "What is the cache size?"}],
                "formContext": form_context,
                "formData": form_data
            },
            cookies={"user_session": "valid"}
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

