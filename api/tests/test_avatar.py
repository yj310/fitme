"""내 아바타 and 입어 보기 with a fake image model (2026-12-11)."""

import asyncio

import pytest

from app.services import imagegen
from tests.conftest import USER_A

run = asyncio.run
FAKE_KEY = "fake" * 4  # not a real key; the fake adapter accepts anything


@pytest.fixture
def fake_images(monkeypatch):
    calls = []

    async def generate(http, provider, model, key, prompt, images):
        calls.append({"provider": provider, "model": model, "prompt": prompt, "n_images": len(images)})
        return b"png"

    monkeypatch.setattr(imagegen, "generate", generate)
    monkeypatch.setattr(imagegen, "shrink", lambda data: (b"jpg", "image/jpeg"))
    monkeypatch.setattr(imagegen, "to_webp", lambda data: b"webp")
    return calls


def test_needs_gemini_or_openai_key(h, fake_images):
    run(h.seed())
    r = h.client.post("/api/v1/avatar", json={"mode": "body"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "NO_IMAGE_KEY"
    h.client.post("/api/v1/ai/connections/anthropic", json={"api_key": "sk-ant-test-dummy-1234567890"})
    assert h.client.post("/api/v1/avatar", json={"mode": "body"}).status_code == 400  # Claude can't draw


def test_avatar_versions_and_tryon(h, fake_images):
    from tests.fakes import WARDROBE
    run(h.seed(wardrobe=[{**w, "image_path": f"{USER_A}/w{n}.webp"} for n, w in enumerate(WARDROBE)]))
    h.client.post("/api/v1/ai/connections/gemini", json={"api_key": FAKE_KEY})
    assert h.client.get("/api/v1/avatar").json()["engine"]["provider"] == "gemini"
    # body-only avatar
    r = h.client.post("/api/v1/avatar", json={"mode": "body", "note": "단발머리"})
    assert r.status_code == 200, r.text
    first = r.json()
    assert first["is_current"] and first["image_url"] and fake_images[-1]["n_images"] == 0
    assert "<request>단발머리</request>" in fake_images[-1]["prompt"]
    # edit by chat → new current version that points at the first
    r = h.client.post("/api/v1/avatar/edit", json={"from_id": first["id"], "message": "허리 더 잘록하게"})
    second = r.json()
    assert second["parent_id"] == first["id"] and second["is_current"] and fake_images[-1]["n_images"] == 1
    versions = h.client.get("/api/v1/avatar").json()["versions"]
    assert [v["is_current"] for v in versions].count(True) == 1 and len(versions) == 2
    # pick the first again
    assert h.client.post(f"/api/v1/avatar/{first['id']}/current").status_code == 204
    # photo mode needs the user's own photo
    assert h.client.post("/api/v1/avatar", json={"mode": "photo"}).status_code == 400
    assert h.client.post("/api/v1/avatar", json={"mode": "photo", "photo_path": "someone-else/x.jpg"}).status_code == 403
    assert h.client.post("/api/v1/avatar", json={"mode": "photo", "photo_path": f"{USER_A}/me.jpg"}).status_code == 200
    # try on a saved outfit: avatar + one photo per item
    outfit = h.client.post("/api/v1/outfits/generate", json={}).json()["outfits"][0]
    r = h.client.post(f"/api/v1/outfits/{outfit['id']}/tryon")
    assert r.status_code == 200, r.text
    assert fake_images[-1]["n_images"] == 1 + len([i for i in outfit["items"] if i["image_url"]])
    assert len(h.client.get(f"/api/v1/outfits/{outfit['id']}/tryon").json()["tryons"]) == 1
    assert "both shoes must be completely inside the picture" in fake_images[-1]["prompt"]
    # the chat cards ask for the newest try-on of several outfits at once
    other = "00000000-0000-4000-8000-000000000000"
    latest = h.client.get("/api/v1/tryons/latest", params={"outfit_ids": f"{outfit['id']},{other}"}).json()["tryons"]
    assert list(latest) == [outfit["id"]] and latest[outfit["id"]]["image_url"]
    assert h.client.get("/api/v1/tryons/latest", params={"outfit_ids": "x)"}).status_code == 422
    # usage is logged on the user's key
    rows = h.client.get("/api/v1/ai/usage").json()
    assert "gemini" in str(rows)


def test_tryon_needs_an_avatar(h, fake_images):
    run(h.seed())
    h.client.post("/api/v1/ai/connections/gemini", json={"api_key": FAKE_KEY})
    outfit = h.client.post("/api/v1/outfits/generate", json={}).json()["outfits"][0]
    r = h.client.post(f"/api/v1/outfits/{outfit['id']}/tryon")
    assert r.status_code == 400 and r.json()["error"]["code"] == "NO_AVATAR"


def test_tryon_without_item_photos_is_refused(h, fake_images):
    run(h.seed())  # the fake wardrobe has no photos
    h.client.post("/api/v1/ai/connections/gemini", json={"api_key": FAKE_KEY})
    h.client.post("/api/v1/avatar", json={"mode": "body"})
    outfit = h.client.post("/api/v1/outfits/generate", json={}).json()["outfits"][0]
    r = h.client.post(f"/api/v1/outfits/{outfit['id']}/tryon")
    assert r.status_code == 400 and r.json()["error"]["code"] == "NO_ITEM_PHOTOS"


def test_empty_account_says_no_credits(h, monkeypatch):
    from app.llm.base import LLMError

    async def generate(http, provider, model, key, prompt, images):
        raise LLMError("quota", "429", "You have no credits remaining.")

    monkeypatch.setattr(imagegen, "generate", generate)
    run(h.seed())
    h.client.post("/api/v1/ai/connections/openai", json={"api_key": FAKE_KEY})
    r = h.client.post("/api/v1/avatar", json={"mode": "body"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "KEY_NO_CREDIT"
    assert "크레딧" in r.json()["error"]["message"]
