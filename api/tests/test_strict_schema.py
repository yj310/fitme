"""Claude's structured outputs: every schema we send must avoid what it rejects."""

from app.agent import llm_tasks
from app.domain import taxonomy as tx
from app.llm.base import strict_schema

SCHEMAS = {"parse": llm_tasks.PARSE_SCHEMA, "generate": llm_tasks.GEN_SCHEMA, "answer": llm_tasks.ANSWER_SCHEMA,
           "style": llm_tasks.STYLE_SCHEMA, "tagging": tx.tagging_json_schema()}
UNSUPPORTED = {"minimum", "maximum", "multipleOf", "minLength", "maxLength", "minItems", "maxItems", "pattern"}


def _problems(node, path="$"):
    out = []
    if isinstance(node, dict):
        out += [f"{path}.{k}" for k in node if k in UNSUPPORTED]
        t = node.get("type")
        if "enum" in node and isinstance(t, list):
            out.append(f"{path}: enum under a type list")
        if "enum" in node and isinstance(t, str):
            out += [f"{path}: {v!r} is not {t}" for v in node["enum"]
                    if not isinstance(v, {"string": str, "integer": int, "number": (int, float),
                                          "boolean": bool}.get(t, object))]
        if t == "object" or "properties" in node:
            if node.get("additionalProperties") is not False:
                out.append(f"{path}: object without additionalProperties false")
            if sorted(node.get("required", [])) != sorted(node.get("properties", {})):
                out.append(f"{path}: not every property required")
        for k, v in node.items():
            if k == "properties":  # keys here are field names (e.g. a garment's "pattern"), not keywords
                for name, sub in v.items():
                    out += _problems(sub, f"{path}.properties.{name}")
            else:
                out += _problems(v, f"{path}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            out += _problems(v, f"{path}[{i}]")
    return out


def test_every_task_schema_is_claude_safe():
    for name, schema in SCHEMAS.items():
        assert _problems(strict_schema(schema)) == [], name


def test_nullable_enum_becomes_any_of():
    s = strict_schema({"type": "object", "properties": {"t": {"type": ["string", "null"], "enum": ["a", None]}},
                       "required": ["t"]})
    assert s["properties"]["t"] == {"anyOf": [{"type": "string", "enum": ["a"]}, {"type": "null"}]}
