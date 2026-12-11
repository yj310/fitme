"""The OpenAI key check lists models instead of calling one, so a retired model name can't fail it."""

import httpx
import pytest

from app.llm.base import LLMError
from app.llm.openai_compat import OpenAICompatAdapter


def _adapter(status: int, seen: list, chat: httpx.Response | None = None) -> OpenAICompatAdapter:
    def handle(req: httpx.Request) -> httpx.Response:
        seen.append((req.method, req.url.path))
        if req.url.path.endswith("/chat/completions") and chat is not None:
            return chat
        return httpx.Response(status, json={"data": []} if status == 200 else {"error": {"message": "no"}})
    return OpenAICompatAdapter("openai", httpx.AsyncClient(transport=httpx.MockTransport(handle)), "k" * 8)


async def test_key_check_lists_models():
    seen: list = []
    await _adapter(200, seen).ping("any-model")
    assert seen[0] == ("GET", "/v1/models")


async def test_unknown_model_does_not_fail_the_key():
    gone = httpx.Response(404, json={"error": {"message": "model not found", "code": "model_not_found"}})
    await _adapter(200, [], chat=gone).ping("retired-model")


async def test_no_credits_is_caught_at_connect():
    empty = httpx.Response(429, json={"error": {"message": "You have no credits remaining.",
                                                "code": "insufficient_quota"}})
    with pytest.raises(LLMError) as e:
        await _adapter(200, [], chat=empty).ping("any-model")
    assert e.value.kind == "quota"
    assert "no credits" in e.value.reason


async def test_bad_key_is_auth_error():
    with pytest.raises(LLMError) as e:
        await _adapter(401, []).ping("any-model")
    assert e.value.kind == "auth"
