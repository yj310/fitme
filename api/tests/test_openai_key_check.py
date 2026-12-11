"""The OpenAI key check lists models instead of calling one, so a retired model name can't fail it."""

import httpx
import pytest

from app.llm.base import LLMError
from app.llm.openai_compat import OpenAICompatAdapter


def _adapter(status: int, seen: list) -> OpenAICompatAdapter:
    def handle(req: httpx.Request) -> httpx.Response:
        seen.append((req.method, req.url.path))
        return httpx.Response(status, json={"data": []} if status == 200 else {"error": {"message": "no"}})
    return OpenAICompatAdapter("openai", httpx.AsyncClient(transport=httpx.MockTransport(handle)), "k" * 8)


async def test_key_check_lists_models():
    seen: list = []
    await _adapter(200, seen).ping("any-model")
    assert seen == [("GET", "/v1/models")]


async def test_bad_key_is_auth_error():
    with pytest.raises(LLMError) as e:
        await _adapter(401, []).ping("any-model")
    assert e.value.kind == "auth"
