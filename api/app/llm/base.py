"""Common adapter interface for every LLM provider (spec 10.1).

Adapters expose one operation the app needs: JSON output constrained by a schema,
with optional image input. Prompts are shared across providers.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Protocol


class LLMError(Exception):
    """kind: auth | rate_limit | quota | bad_output | unavailable | bad_request"""

    def __init__(self, kind: str, detail: str = "", reason: str = ""):
        super().__init__(f"{kind}: {detail}")
        self.kind = kind
        self.detail = detail
        # The provider's own short explanation (e.g. "model not found"). Shown only to the owner of
        # a connected key; never contains the key or the prompt.
        self.reason = reason


def no_credit(text: str) -> bool:
    """A 429 that means the account is out of credits or billing, not a short burst of requests."""
    t = (text or "").lower()
    return any(m in t for m in ("insufficient_quota", "credit", "billing"))


@dataclass
class Image:
    data: bytes
    mime: str


@dataclass
class LLMResult:
    data: dict[str, Any]
    provider: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    notices: list[dict] = field(default_factory=list)


class Adapter(Protocol):
    provider: str

    async def generate_json(self, *, model: str, system: str, user: str, schema: dict,
                            images: list[Image] | None = None, max_tokens: int = 4000) -> LLMResult: ...

    async def ping(self, model: str) -> None: ...


def error_detail(r) -> str:
    """Short, key-free reason from a provider error response, for logs."""
    try:
        j = r.json()
        msg = (j.get("error") or {}).get("message") if isinstance(j.get("error"), dict) else None
        msg = msg or j.get("detail") or j.get("title") or j.get("message") or ""
    except ValueError:
        msg = r.text
    return f"{r.status_code} {str(msg)[:120]}".strip()


_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.MULTILINE)


def parse_json_text(text: str) -> dict[str, Any]:
    """Parse model text as a JSON object, tolerating code fences and leading prose."""
    t = _FENCE.sub("", (text or "").strip())
    try:
        v = json.loads(t)
    except json.JSONDecodeError:
        start, end = t.find("{"), t.rfind("}")
        if start < 0 or end <= start:
            raise LLMError("bad_output", "no JSON object in response") from None
        try:
            v = json.loads(t[start:end + 1])
        except json.JSONDecodeError as e:
            raise LLMError("bad_output", "invalid JSON") from e
    if not isinstance(v, dict):
        raise LLMError("bad_output", "JSON is not an object")
    return v


def strict_schema(schema: dict) -> dict:
    """Copy of a JSON schema with additionalProperties:false on objects and numeric/array
    bounds removed (some providers reject them). Bounds are re-checked in code."""
    drop = {"minimum", "maximum", "maxItems", "minItems", "maxLength", "minLength"}

    def walk(node: Any) -> Any:
        if isinstance(node, dict):
            out = {k: walk(v) for k, v in node.items() if k not in drop}
            t = out.get("type")
            if t == "object" or (isinstance(t, list) and "object" in t):  # nullable objects too
                out["additionalProperties"] = False
                props = out.get("properties", {})
                out["required"] = list(props)  # strict modes need every property listed
                for k, v in props.items():
                    if k not in (node.get("required") or []):
                        # optional field → allow null so "required" stays honest
                        t = v.get("type")
                        if isinstance(t, str):
                            v["type"] = [t, "null"]
            return out
        if isinstance(node, list):
            return [walk(v) for v in node]
        return node

    def nullable_enums(node: Any) -> Any:
        # Claude's structured outputs reject an enum under a type list ("Enum value 'morning' does not
        # match declared type ['string', 'null']"): spell it as "one of these, or null".
        if isinstance(node, list):
            return [nullable_enums(v) for v in node]
        if not isinstance(node, dict):
            return node
        node = {k: nullable_enums(v) for k, v in node.items()}
        t = node.get("type")
        if "enum" in node and isinstance(t, list) and "null" in t:
            rest = {k: v for k, v in node.items() if k not in ("type", "enum", "description")}
            kinds = [x for x in t if x != "null"]
            values = [v for v in node["enum"] if v is not None]
            out = {"anyOf": [{"type": kinds[0] if len(kinds) == 1 else kinds, "enum": values}, {"type": "null"}],
                   **rest}
            if "description" in node:
                out["description"] = node["description"]
            return out
        return node

    return nullable_enums(walk(schema))


def schema_hint(schema: dict) -> str:
    return "Return ONLY a JSON object matching this JSON Schema, no prose:\n" + json.dumps(
        schema, ensure_ascii=False)
