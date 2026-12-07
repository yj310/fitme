"""대화 기록 왼쪽 패널: list paging/search, rename, pin, delete, and other users' chats."""

import asyncio
from datetime import UTC, datetime, timedelta

from app.db.memory import MemoryStore
from app.db.store import SupabaseStore
from tests.conftest import USER_A, USER_B

URL = "/api/v1/chat/conversations"


def run(coro):
    return asyncio.run(coro)


def events_of(evs, name):
    return [d for e, d in evs if e == name]


def make_chats(h, titles, uid=USER_A):
    """Chats with the given titles, the first one newest, one minute apart."""
    store = MemoryStore(uid, h.mdb)
    base = datetime(2026, 12, 7, 12, 0, tzinfo=UTC)
    ids = []
    for i, t in enumerate(titles):
        c = run(store.create_conversation(t, "chat"))
        row = next(r for r in h.mdb.t["conversations"] if r["id"] == c["id"])
        row["updated_at"] = (base - timedelta(minutes=i)).isoformat()
        ids.append(c["id"])
    return ids


def test_list_pages_with_cursor_and_pinned_first(h):
    ids = make_chats(h, [f"대화 {i}" for i in range(7)])
    run(MemoryStore(USER_A, h.mdb).create_conversation("오늘의 코디", "today"))  # not a chat
    assert h.client.patch(f"{URL}/{ids[4]}", json={"pinned": True}).status_code == 200

    first = h.client.get(URL, params={"limit": 3}).json()
    assert [c["id"] for c in first["conversations"]] == [ids[4], ids[0], ids[1], ids[2]]
    assert first["conversations"][0]["pinned"] is True
    assert first["total"] == 7 and first["saved_total"] == 0
    assert first["next_before"]

    seen = [c["id"] for c in first["conversations"]]
    cursor = first["next_before"]
    while cursor:
        page = h.client.get(URL, params={"limit": 3, "before": cursor}).json()
        assert "total" not in page
        assert all(not c["pinned"] for c in page["conversations"])
        seen += [c["id"] for c in page["conversations"]]
        cursor = page["next_before"]
    assert sorted(seen) == sorted(ids) and len(seen) == 7  # every chat once, the pinned one not repeated

    assert h.client.get(URL, params={"limit": 51}).status_code == 422
    assert h.client.get(URL, params={"limit": 0}).status_code == 422
    assert h.client.get(URL, params={"before": "not-a-date"}).status_code == 422
    assert h.client.get(URL, params={"q": "x" * 61}).status_code == 422
    assert len(h.client.get(URL).json()["conversations"]) == 7  # default limit 30


def test_search_takes_wildcards_literally(h):
    make_chats(h, ["50% 할인", "50대 코디", "a_b 룩", "axb 룩", "별*표", "별표", "쉼표, 괄호(테스트)",
                   "Date 룩", "역슬래시 \\ 하나"])

    def titles(q):
        return [c["title"] for c in h.client.get(URL, params={"q": q}).json()["conversations"]]

    assert titles("%") == ["50% 할인"]
    assert titles("a_b") == ["a_b 룩"]
    assert titles("*") == ["별*표"]
    assert titles(",") == ["쉼표, 괄호(테스트)"]
    assert titles("괄호(") == ["쉼표, 괄호(테스트)"]
    assert titles("\\") == ["역슬래시 \\ 하나"]
    assert titles("date") == ["Date 룩"]  # case-insensitive
    assert titles("  룩 ") == ["a_b 룩", "axb 룩", "Date 룩"]  # trimmed
    assert titles("없는 제목") == []


def test_search_filter_sent_to_postgrest_is_escaped():
    class FakeDB:
        def __init__(self):
            self.params = None

        async def select(self, table, params=None):
            self.params = params
            return []

    db = FakeDB()
    store = SupabaseStore(USER_A, db, db)
    run(store.list_conversations("chat", 31, q="50%_x*,(y)\\", pinned=False))
    p = db.params
    assert p["title"] == "ilike.*50\\%\\_x_,(y)\\\\*"
    assert p["user_id"] == f"eq.{USER_A}" and p["state->>kind"] == "eq.chat"
    assert p["state"] == 'not.cs.{"pinned":true}' and p["limit"] == "31"


def test_rename_and_pin_keep_state_and_survive_a_new_reply(h):
    run(h.seed())
    cid = events_of(h.chat("내일 소개팅 코디"), "done")[0]["conversation_id"]
    row = h.client.get(URL).json()["conversations"][0]
    assert row["id"] == cid and row["outfit_count"] == 3 and row["has_saved"] is False
    assert row["occasion"] == "소개팅" and row["pinned"] is False

    r = h.client.patch(f"{URL}/{cid}", json={"title": "  소개팅 준비  "})
    assert r.status_code == 200
    assert r.json()["title"] == "소개팅 준비" and r.json()["outfit_count"] == 3  # state kept
    r = h.client.patch(f"{URL}/{cid}", json={"pinned": True}).json()
    assert r["pinned"] is True and r["title"] == "소개팅 준비"

    # the agent's next reply keeps the user's title and the pin
    h.chat("좀 더 따뜻하게", cid)
    conv = h.client.get(f"{URL}/{cid}").json()["conversation"]
    assert conv["title"] == "소개팅 준비" and conv["pinned"] is True and conv["outfit_count"] == 3
    state = next(c for c in h.mdb.t["conversations"] if c["id"] == cid)["state"]
    assert state["kind"] == "chat" and state["current_outfit_ids"] and state["version"] == 2

    assert h.client.patch(f"{URL}/{cid}", json={"pinned": False}).json()["pinned"] is False
    for bad in ({}, {"title": ""}, {"title": "   "}, {"title": "가" * 61}, {"pinned": "yes"},
                {"title": "a", "kind": "today"}):
        assert h.client.patch(f"{URL}/{cid}", json=bad).status_code == 422, bad
    assert h.client.patch(f"{URL}/{cid}", json={"title": "가" * 60}).status_code == 200


def test_saved_chip_and_filter(h):
    run(h.seed())
    a = events_of(h.chat("내일 소개팅 코디"), "outfits")[-1]
    b_cid = events_of(h.chat("주말 등산 코디"), "done")[0]["conversation_id"]
    a_cid = next(c["id"] for c in h.client.get(URL).json()["conversations"] if c["id"] != b_cid)
    assert h.client.post(f"/api/v1/outfits/{a['outfits'][0]['id']}/favorite").status_code == 200

    page = h.client.get(URL).json()
    assert page["total"] == 2 and page["saved_total"] == 1
    assert {c["id"]: c["has_saved"] for c in page["conversations"]} == {a_cid: True, b_cid: False}
    assert [c["id"] for c in h.client.get(URL, params={"saved": "true"}).json()["conversations"]] == [a_cid]


def test_delete_removes_messages_and_keeps_outfits(h):
    run(h.seed())
    evs = h.chat("내일 소개팅 코디")
    cid = events_of(evs, "done")[0]["conversation_id"]
    oid = events_of(evs, "outfits")[-1]["outfits"][0]["id"]
    h.client.post(f"/api/v1/outfits/{oid}/favorite")

    assert h.client.delete(f"{URL}/{cid}").status_code == 204
    assert h.client.get(f"{URL}/{cid}").status_code == 404
    assert h.client.delete(f"{URL}/{cid}").status_code == 404
    assert h.client.get(URL).json()["conversations"] == []
    assert not [m for m in h.mdb.t["chat_messages"] if m["conversation_id"] == cid]
    kept = next(o for o in h.mdb.t["outfits"] if o["id"] == oid)
    assert kept["conversation_id"] is None and kept["is_favorite"] is True
    assert oid in [o["id"] for o in h.client.get("/api/v1/outfits", params={"favorite": "true"}).json()["outfits"]]


def test_other_users_and_today_conversations_are_404(h):
    run(h.seed())
    cid = events_of(h.chat("내일 소개팅 코디"), "done")[0]["conversation_id"]
    h.client.post("/api/v1/outfits/generate", json={})
    today = next(c["id"] for c in h.mdb.t["conversations"] if c["state"].get("kind") == "today")
    assert h.client.patch(f"{URL}/{today}", json={"pinned": True}).status_code == 404
    assert h.client.delete(f"{URL}/{today}").status_code == 404

    h.as_user(USER_B)
    assert h.client.get(f"{URL}/{cid}").status_code == 404
    assert h.client.patch(f"{URL}/{cid}", json={"title": "내 것"}).status_code == 404
    assert h.client.delete(f"{URL}/{cid}").status_code == 404
    page = h.client.get(URL, params={"q": "소개팅"}).json()
    assert page["conversations"] == [] and page["total"] == 0
    assert h.client.patch(f"{URL}/not-a-uuid", json={"pinned": True}).status_code == 422

    h.as_user(USER_A)
    conv = h.client.get(f"{URL}/{cid}").json()["conversation"]
    assert conv["title"] != "내 것" and conv["pinned"] is False
