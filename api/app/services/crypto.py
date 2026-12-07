"""AES-256-GCM for user AI keys (spec 10.5). Key lives only in AI_KEY_ENCRYPTION_KEY."""

from __future__ import annotations

import base64
import binascii
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.errors import ApiError

_AAD = b"fitme.ai_connections.v1"


def _decode(raw: str) -> bytes | None:
    """32 key bytes from base64 (standard or URL-safe) or hex. Dashboards often keep the quotes or
    spaces pasted from a .env line, so those are dropped first."""
    raw = (raw or "").strip().strip("\"'").strip()
    if not raw:
        return None
    for decode in (lambda s: base64.b64decode(s, validate=True), base64.urlsafe_b64decode, bytes.fromhex):
        try:
            k = decode(raw)
        except (binascii.Error, ValueError):
            continue
        if len(k) == 32:
            return k
    return None


def key_status(raw: str) -> str:
    """'ok' / 'missing' / 'invalid' for /health. Never includes the value."""
    if not (raw or "").strip():
        return "missing"
    return "ok" if _decode(raw) else "invalid"


def _key(raw: str) -> bytes:
    k = _decode(raw)
    if k is None:
        raise ApiError("SERVER_MISCONFIGURED", "AI 키 저장 기능이 아직 설정되지 않았어요.", 503)
    return k


def encrypt(plaintext: str, key_material: str) -> bytes:
    nonce = os.urandom(12)
    return nonce + AESGCM(_key(key_material)).encrypt(nonce, plaintext.encode(), _AAD)


def decrypt(blob: bytes, key_material: str) -> str:
    return AESGCM(_key(key_material)).decrypt(blob[:12], blob[12:], _AAD).decode()
