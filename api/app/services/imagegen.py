"""Image generation with the user's own key: 내 아바타 and 입어 보기 (2026-12-11).

Gemini (generateContent with image output) or OpenAI (images API). Inputs are the user's own photos from
the private bucket; the result is re-encoded to WebP (the bucket takes WebP/JPEG only) and stored in the
user's folder. Keys are never logged; prompts carry the user's words only as quoted data.
"""

from __future__ import annotations

import base64
import io
import logging

import httpx
from PIL import Image as PILImage

from app.llm.base import LLMError, no_credit

log = logging.getLogger("fitme.imagegen")

GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta"
OPENAI_BASE = "https://api.openai.com/v1"
TIMEOUT = 120.0
MAX_INPUT_SIDE = 1536
# Rough cost per generated image for the usage page and monthly limits (USD).
COST_PER_IMAGE = {"gemini": 0.07, "openai": 0.08}


def shrink(data: bytes) -> tuple[bytes, str]:
    """Inputs over MAX_INPUT_SIDE are scaled down and sent as JPEG (smaller requests, same result)."""
    try:
        im = PILImage.open(io.BytesIO(data))
        im.load()
    except Exception as e:  # noqa: BLE001 — an unreadable photo is a user error, not a crash
        raise LLMError("bad_request", "image", "사진을 읽지 못했어요") from e
    im = im.convert("RGB")
    im.thumbnail((MAX_INPUT_SIDE, MAX_INPUT_SIDE))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=90)
    return buf.getvalue(), "image/jpeg"


def to_webp(data: bytes) -> bytes:
    im = PILImage.open(io.BytesIO(data))
    im.load()
    im = im.convert("RGB")
    im.thumbnail((1536, 1536))
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=88)
    return buf.getvalue()


def _reason(r: httpx.Response) -> str:
    try:
        body = r.json()
        err = body.get("error") if isinstance(body, dict) else None
        msg = err.get("message", "") if isinstance(err, dict) else str(err or "")
    except ValueError:
        msg = ""
    return " ".join(msg.split())[:160]


def _raise_for(r: httpx.Response, provider: str) -> None:
    if r.status_code < 400:
        return
    why = _reason(r)
    log.warning("%s image %s: %s", provider, r.status_code, why)
    if r.status_code == 429:
        raise LLMError("quota" if no_credit(r.text) else "rate_limit", "429", why)
    if r.status_code in (401, 403):
        raise LLMError("auth", str(r.status_code), why)
    if r.status_code == 400 and "API_KEY" in r.text:
        raise LLMError("auth", "400", why)
    if r.status_code >= 500:
        raise LLMError("unavailable", str(r.status_code), why)
    raise LLMError("bad_request", str(r.status_code), why)


async def generate(http: httpx.AsyncClient, provider: str, model: str, key: str, prompt: str,
                   images: list[tuple[bytes, str]]) -> bytes:
    """One image (raw bytes as the provider returned it) from a prompt and reference images."""
    try:
        if provider == "gemini":
            return await _gemini(http, model, key, prompt, images)
        if provider == "openai":
            return await _openai(http, model, key, prompt, images)
    except httpx.TimeoutException as e:
        raise LLMError("unavailable", "timeout", "응답 시간 초과") from e
    except httpx.HTTPError as e:
        raise LLMError("unavailable", type(e).__name__, "연결 실패") from e
    raise LLMError("bad_request", "provider", "이미지를 만들 수 없는 제공사예요")


async def _gemini(http, model, key, prompt, images) -> bytes:
    parts: list[dict] = [{"inline_data": {"mime_type": m, "data": base64.b64encode(d).decode()}} for d, m in images]
    parts.append({"text": prompt})
    body = {"contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"responseModalities": ["TEXT", "IMAGE"], "imageConfig": {"aspectRatio": "3:4"}}}
    r = await http.post(f"{GEMINI_BASE}/models/{model}:generateContent", json=body,
                        headers={"x-goog-api-key": key}, timeout=TIMEOUT)
    _raise_for(r, "gemini")
    data = r.json()
    cands = data.get("candidates") or []
    for p in ((cands[0].get("content") or {}).get("parts") or []) if cands else []:
        inline = p.get("inlineData") or p.get("inline_data")
        if inline and inline.get("data"):
            return base64.b64decode(inline["data"])
    reason = (cands[0].get("finishReason") if cands else None) or (data.get("promptFeedback") or {}).get("blockReason")
    raise LLMError("bad_output", "no image", f"이미지가 만들어지지 않았어요 ({reason or '응답 없음'})")


async def _openai(http, model, key, prompt, images) -> bytes:
    headers = {"Authorization": f"Bearer {key}"}
    if images:
        files = [("image[]", (f"ref{i}.jpg", d, m)) for i, (d, m) in enumerate(images)]
        r = await http.post(f"{OPENAI_BASE}/images/edits", headers=headers, timeout=TIMEOUT, files=files,
                            data={"model": model, "prompt": prompt, "size": "1024x1536", "n": "1"})
    else:
        r = await http.post(f"{OPENAI_BASE}/images/generations", headers=headers, timeout=TIMEOUT,
                            json={"model": model, "prompt": prompt, "size": "1024x1536", "n": 1})
    _raise_for(r, "openai")
    items = (r.json().get("data") or [])
    if items and items[0].get("b64_json"):
        return base64.b64decode(items[0]["b64_json"])
    raise LLMError("bad_output", "no image", "이미지가 만들어지지 않았어요")
