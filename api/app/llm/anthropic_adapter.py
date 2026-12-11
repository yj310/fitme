"""Anthropic Claude adapter (official SDK, structured JSON output). Used only with a user's own key."""

from __future__ import annotations

import base64
import logging

import anthropic

from app.llm.base import LLMError, LLMResult, parse_json_text, strict_schema

log = logging.getLogger("fitme.llm")


def _reason(e: Exception) -> str:
    """'model: claude-x not found' out of the SDK's error body, short and single-line."""
    body = getattr(e, "body", None)
    msg = ""
    if isinstance(body, dict):
        err = body.get("error")
        msg = err.get("message", "") if isinstance(err, dict) else ""
    msg = msg or str(getattr(e, "message", ""))
    return " ".join(msg.split())[:160]


class AnthropicAdapter:
    provider = "anthropic"

    def __init__(self, api_key: str, timeout: float = 40.0):
        # max_retries=0: the LLM service owns retry/fallback policy (spec 10.4). Claude thinks before it
        # answers and compiles a new output schema on first use, so it gets more time than the free model.
        self.client = anthropic.AsyncAnthropic(api_key=api_key, timeout=max(timeout, 90.0), max_retries=0)

    async def generate_json(self, *, model, system, user, schema, images=None, max_tokens=4000) -> LLMResult:
        content: list[dict] = []
        for img in images or []:
            content.append({"type": "image", "source": {"type": "base64", "media_type": img.mime,
                                                        "data": base64.standard_b64encode(img.data).decode()}})
        content.append({"type": "text", "text": user})
        kwargs = dict(
            model=model, max_tokens=max_tokens, system=system,
            messages=[{"role": "user", "content": content}],
            output_config={"effort": "low",
                           "format": {"type": "json_schema", "schema": strict_schema(schema)}},
        )
        try:
            resp = await self._create(model, kwargs)
        except anthropic.AuthenticationError as e:
            raise LLMError("auth", "401") from e
        except anthropic.PermissionDeniedError as e:
            raise LLMError("auth", "403") from e
        except anthropic.RateLimitError as e:
            raise LLMError("rate_limit", "429") from e
        except anthropic.BadRequestError as e:
            # Out of credit is reported as a 400 billing error.
            msg = str(getattr(e, "message", "")).lower()
            # The API's own reason (schema, parameter, model) — never the prompt or the key.
            log.warning("anthropic 400 on %s: %s", model, msg[:300])
            raise LLMError("quota" if "credit" in msg or "billing" in msg else "bad_request", "400",
                           _reason(e)) from e
        except anthropic.APIStatusError as e:
            log.warning("anthropic %s on %s: %s", e.status_code, model, str(getattr(e, "message", ""))[:200])
            raise LLMError("unavailable", str(e.status_code), _reason(e)) from e
        except anthropic.APITimeoutError as e:
            log.warning("anthropic timeout on %s", model)
            raise LLMError("unavailable", "timeout", "응답 시간 초과") from e
        except anthropic.APIConnectionError as e:
            log.warning("anthropic connection error on %s: %s", model, type(e.__cause__).__name__)
            raise LLMError("unavailable", "connection", "연결 실패") from e

        if resp.stop_reason == "refusal":
            raise LLMError("bad_output", "refusal")
        text = next((b.text for b in resp.content if b.type == "text"), "")
        usage = resp.usage
        return LLMResult(parse_json_text(text), self.provider, model,
                         getattr(usage, "input_tokens", 0) or 0, getattr(usage, "output_tokens", 0) or 0)

    async def _create(self, model: str, kwargs: dict):
        if not model.startswith("claude-sonnet-5-5"):
            return await self.client.messages.create(**kwargs)
        # Server-side refusal fallback for Sonnet 5.5. If this account or key can't use the beta, the
        # request is rejected as a whole (400): send the plain request instead of failing every chat.
        try:
            return await self.client.beta.messages.create(
                **kwargs, betas=["server-side-fallback-2026-07-01"], fallbacks="default")
        except anthropic.BadRequestError as e:
            msg = str(getattr(e, "message", "")).lower()
            if "fallback" not in msg and "beta" not in msg:
                raise
            log.warning("anthropic fallback beta refused, retrying without it: %s", msg[:200])
            return await self.client.messages.create(**kwargs)

    async def ping(self, model: str) -> None:
        await self.generate_json(model=model, system="Reply with JSON.", user='Return {"ok": true}.',
                                 schema={"type": "object", "properties": {"ok": {"type": "boolean"}},
                                         "required": ["ok"]}, max_tokens=64)

