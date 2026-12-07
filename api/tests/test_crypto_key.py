import base64
import os

import pytest

from app.errors import ApiError
from app.services import crypto

RAW = os.urandom(32)


@pytest.mark.parametrize("material", [
    base64.b64encode(RAW).decode(),
    f'"{base64.b64encode(RAW).decode()}"',
    f"  '{base64.b64encode(RAW).decode()}'\n",
    base64.urlsafe_b64encode(RAW).decode(),
    RAW.hex(),
])
def test_key_formats_roundtrip(material):
    assert crypto.key_status(material) == "ok"
    blob = crypto.encrypt("sk-test", material)
    assert crypto.decrypt(blob, base64.b64encode(RAW).decode()) == "sk-test"


@pytest.mark.parametrize("material,status", [
    ("", "missing"), ("   ", "missing"),
    (base64.b64encode(os.urandom(16)).decode(), "invalid"), ("not a key", "invalid"),
])
def test_bad_keys(material, status):
    assert crypto.key_status(material) == status
    with pytest.raises(ApiError):
        crypto.encrypt("x", material)
