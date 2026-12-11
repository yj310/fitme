"""In-memory store with the same interface as SupabaseStore (tests, eval/run.py)."""

from __future__ import annotations

import copy
import re
import uuid
from datetime import UTC, datetime

from app.db.postgrest import ilike_contains


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _id() -> str:
    return str(uuid.uuid4())


def _ilike(value: str | None, flt: str) -> bool:
    """Evaluate a PostgREST `ilike.<pattern>` filter like Postgres would (`*`→`%`, backslash escapes)."""
    pattern = flt.removeprefix("ilike.").replace("*", "%")
    rx, i = "", 0
    while i < len(pattern):
        c = pattern[i]
        if c == "\\" and i + 1 < len(pattern):
            rx += re.escape(pattern[i + 1])
            i += 2
            continue
        rx += ".*" if c == "%" else "." if c == "_" else re.escape(c)
        i += 1
    return re.fullmatch(rx, value or "", re.S | re.I) is not None


def _list_row(r: dict) -> dict:
    """Same shape as SupabaseStore's CHAT_LIST_SELECT."""
    st = r.get("state") or {}
    return {"id": r["id"], "title": r.get("title"), "updated_at": r["updated_at"], "pinned": st.get("pinned"),
            "occasion": (st.get("request") or {}).get("occasion"), "outfit_ids": st.get("current_outfit_ids")}


class MemoryDB:
    """Shared tables for several MemoryStores (one per user), so cross-user tests are possible."""

    def __init__(self):
        self.t: dict[str, list[dict]] = {k: [] for k in (
            "users", "clothing_items", "style_profiles", "conversations", "chat_messages", "agent_runs",
            "outfits", "outfit_items", "feedback", "ai_connections", "ai_task_settings", "ai_usage",
            "board_posts", "board_comments", "avatars")}
        self.seq = 0  # bigint ids (board)
        self.secrets: dict[tuple[str, str], bytes] = {}


class MemoryStore:
    def __init__(self, user_id: str, mdb: MemoryDB | None = None):
        self.user_id = user_id
        self.m = mdb or MemoryDB()

    def _mine(self, table: str) -> list[dict]:
        key = "id" if table == "users" else "user_id"
        return [r for r in self.m.t[table] if r.get(key) == self.user_id]

    def _find(self, table: str, rid: str) -> dict | None:
        return next((r for r in self._mine(table) if r["id"] == rid), None)

    def _ins(self, table: str, row: dict) -> dict:
        r = {"id": _id(), "created_at": _now(), **row}
        if table != "users":
            r["user_id"] = self.user_id
        self.m.t[table].append(r)
        return copy.deepcopy(r)

    # users
    async def get_user(self):
        r = self._find("users", self.user_id)
        return copy.deepcopy(r) if r else None

    async def ensure_user(self, nickname, avatar_url):
        r = await self.get_user()
        if r:
            return r
        row = {"id": self.user_id, "nickname": nickname or "사용자", "avatar_url": avatar_url,
               "login_provider": "kakao", "preferred_fit": None, "style_tags": [], "avoid_colors": [],
               "avoid_subcategories": [], "personal_color": None, "home_region": None, "region_code": None,
               "grid_nx": None, "grid_ny": None, "height_cm": None, "usual_sizes": {}, "body_traits": [],
               "body_measurements": None, "onboarding_state": {}, "created_at": _now()}
        self.m.t["users"].append(row)
        return copy.deepcopy(row)

    async def update_user(self, values):
        r = self._find("users", self.user_id)
        r.update(copy.deepcopy(values))
        return copy.deepcopy(r)

    # items
    async def list_items(self, active=True):
        rows = [r for r in self._mine("clothing_items") if active is None or r["is_active"] == active]
        return copy.deepcopy(sorted(rows, key=lambda r: r["created_at"], reverse=True))

    async def get_items(self, ids):
        return copy.deepcopy([r for r in self._mine("clothing_items") if r["id"] in ids])

    async def get_item(self, item_id):
        r = self._find("clothing_items", item_id)
        return copy.deepcopy(r) if r else None

    async def insert_item(self, row):
        base = {"pattern": "solid", "fit": "none", "material": None, "seasons": [], "style_tags": [],
                "formality": 2, "warmth": 2, "brand": None, "size_label": None, "memo": None,
                "tag_confidence": {}, "tag_source": "manual", "is_active": True, "image_path": None,
                "photos": []}
        return self._ins("clothing_items", {**base, **row, "updated_at": _now()})

    async def update_item(self, item_id, values):
        r = self._find("clothing_items", item_id)
        if not r:
            return None
        r.update(copy.deepcopy(values))
        return copy.deepcopy(r)

    async def delete_item(self, item_id):
        self.m.t["clothing_items"] = [r for r in self.m.t["clothing_items"]
                                      if not (r["id"] == item_id and r["user_id"] == self.user_id)]

    # styles
    async def list_styles(self):
        return copy.deepcopy(self._mine("style_profiles"))

    async def get_style(self, sid):
        r = self._find("style_profiles", sid)
        return copy.deepcopy(r) if r else None

    async def insert_style(self, row):
        return self._ins("style_profiles", row)

    async def update_style(self, sid, values):
        r = self._find("style_profiles", sid)
        if not r:
            return None
        r.update(copy.deepcopy(values))
        return copy.deepcopy(r)

    async def clear_default_style(self):
        for r in self._mine("style_profiles"):
            r["is_default"] = False

    async def delete_style(self, sid):
        self.m.t["style_profiles"] = [r for r in self.m.t["style_profiles"]
                                      if not (r["id"] == sid and r["user_id"] == self.user_id)]

    # conversations
    async def create_conversation(self, title, kind="chat"):
        return self._ins("conversations", {"title": title, "state": {"kind": kind}, "updated_at": _now()})

    async def get_conversation(self, cid):
        r = self._find("conversations", cid)
        return copy.deepcopy(r) if r else None

    async def latest_conversation(self, kind="chat"):
        rows = sorted((r for r in self._mine("conversations") if (r.get("state") or {}).get("kind") == kind),
                      key=lambda r: r["updated_at"], reverse=True)
        return copy.deepcopy(rows[0]) if rows else None

    async def list_conversations(self, kind="chat", limit=30, *, q=None, before=None, pinned=None, ids=None):
        rows = [r for r in self._mine("conversations") if (r.get("state") or {}).get("kind") == kind]
        if q:
            rows = [r for r in rows if _ilike(r.get("title"), ilike_contains(q))]
        if before:
            rows = [r for r in rows if datetime.fromisoformat(r["updated_at"]) < before]
        if pinned is not None:
            rows = [r for r in rows if ((r.get("state") or {}).get("pinned") is True) == pinned]
        if ids is not None:
            rows = [r for r in rows if r["id"] in ids]
        rows = sorted(rows, key=lambda r: r["updated_at"], reverse=True)[:limit]
        return [copy.deepcopy(_list_row(r)) for r in rows]

    async def count_conversations(self, kind="chat"):
        return sum(1 for r in self._mine("conversations") if (r.get("state") or {}).get("kind") == kind)

    async def saved_conversation_ids(self):
        return {r["conversation_id"] for r in self._mine("outfits")
                if r.get("is_favorite") and r.get("source") == "chat" and r.get("conversation_id")}

    async def delete_conversation(self, cid):
        if not self._find("conversations", cid):
            return
        self.m.t["conversations"] = [r for r in self.m.t["conversations"] if r["id"] != cid]
        self.m.t["chat_messages"] = [r for r in self.m.t["chat_messages"] if r["conversation_id"] != cid]
        for table in ("outfits", "agent_runs"):  # on delete set null
            for r in self.m.t[table]:
                if r.get("conversation_id") == cid:
                    r["conversation_id"] = None

    async def update_conversation(self, cid, values):
        r = self._find("conversations", cid)
        if r:
            r.update(copy.deepcopy(values))
            r["updated_at"] = _now()

    async def add_message(self, cid, role, content, payload):
        return self._ins("chat_messages", {"conversation_id": cid, "role": role, "content": content,
                                           "payload": copy.deepcopy(payload)})

    async def update_message(self, mid, values):
        r = self._find("chat_messages", mid)
        if r:
            r.update(copy.deepcopy(values))

    async def list_messages(self, cid, limit=100):
        return copy.deepcopy([r for r in self._mine("chat_messages") if r["conversation_id"] == cid][:limit])

    # runs
    async def insert_run(self, row):
        return self._ins("agent_runs", row)

    async def update_run(self, rid, values):
        r = self._find("agent_runs", rid)
        if r:
            r.update(copy.deepcopy(values))

    async def count_runs_since(self, since, free_only=True):
        return sum(1 for r in self._mine("agent_runs") if r["created_at"] >= since.isoformat()
                   and (not free_only or r.get("is_free_tier", True)))

    # outfits
    def _hydrate(self, o: dict) -> dict:
        o = copy.deepcopy(o)
        items = [oi for oi in self.m.t["outfit_items"] if oi["outfit_id"] == o["id"]]
        o["outfit_items"] = [{"role": oi["role"], "clothing_item_id": oi["clothing_item_id"],
                              "clothing_items": copy.deepcopy(self._find("clothing_items", oi["clothing_item_id"]))}
                             for oi in items]
        return o

    async def insert_outfit(self, row, items):
        base = {"is_favorite": False, "favorited_at": None, "version": 1, "rank": 1, "label": None,
                "score_detail": {}, "reasons": [], "weather_snapshot": None}
        o = self._ins("outfits", {**base, **row})
        for iid, role in items:
            if not self._find("clothing_items", iid):
                raise PermissionError("outfit item not owned")  # mirrors the RLS insert policy
            self.m.t["outfit_items"].append({"outfit_id": o["id"], "clothing_item_id": iid, "role": role,
                                             "user_id": self.user_id})
        return o

    async def get_outfit(self, oid):
        r = self._find("outfits", oid)
        return self._hydrate(r) if r else None

    async def list_outfits(self, *, favorite=None, occasion=None, conversation_id=None, limit=60, since=None):
        rows = self._mine("outfits")
        if favorite is not None:
            rows = [r for r in rows if r["is_favorite"] == favorite]
        if occasion:
            rows = [r for r in rows if r.get("occasion") == occasion]
        if conversation_id:
            rows = [r for r in rows if r.get("conversation_id") == conversation_id]
        if since:
            rows = [r for r in rows if r["created_at"] >= since.isoformat()]
        rows = sorted(rows, key=lambda r: r["created_at"], reverse=True)[:limit]
        return [self._hydrate(r) for r in rows]

    async def favorite_occasions(self):
        return sorted({r["occasion"] for r in self._mine("outfits") if r["is_favorite"] and r.get("occasion")})

    async def set_favorite(self, oid, fav, at):
        r = self._find("outfits", oid)
        if not r:
            return None
        r["is_favorite"], r["favorited_at"] = fav, at
        return copy.deepcopy(r)

    # feedback
    async def insert_feedback(self, row):
        return self._ins("feedback", row)

    async def update_feedback(self, fid, values):
        r = self._find("feedback", fid)
        if not r:
            return None
        r.update(copy.deepcopy(values))
        return copy.deepcopy(r)

    async def get_feedback(self, fid):
        r = self._find("feedback", fid)
        return copy.deepcopy(r) if r else None

    async def list_feedback(self, *, persistent=None, types=None, since=None, limit=200):
        rows = self._mine("feedback")
        if persistent is not None:
            rows = [r for r in rows if r.get("is_persistent") == persistent]
        if types:
            rows = [r for r in rows if r["feedback_type"] in types]
        if since:
            rows = [r for r in rows if r["created_at"] >= since.isoformat()]
        return copy.deepcopy(sorted(rows, key=lambda r: r["created_at"], reverse=True)[:limit])

    async def delete_feedback(self, fid):
        self.m.t["feedback"] = [r for r in self.m.t["feedback"]
                                if not (r["id"] == fid and r["user_id"] == self.user_id)]

    # AI
    async def list_connections(self):
        return copy.deepcopy(self._mine("ai_connections"))

    async def get_connection_secret(self, provider):
        row = next((r for r in self._mine("ai_connections") if r["provider"] == provider), None)
        if not row:
            return None
        return copy.deepcopy(row), self.m.secrets[(self.user_id, provider)]

    async def upsert_connection(self, provider, encrypted, last4, monthly_limit, verified_at):
        self.m.t["ai_connections"] = [r for r in self.m.t["ai_connections"]
                                      if not (r["user_id"] == self.user_id and r["provider"] == provider)]
        self.m.secrets[(self.user_id, provider)] = encrypted
        return self._ins("ai_connections", {"provider": provider, "key_last4": last4, "status": "active",
                                            "monthly_limit_usd": monthly_limit, "verified_at": verified_at})

    async def update_connection(self, provider, values):
        row = next((r for r in self._mine("ai_connections") if r["provider"] == provider), None)
        if not row:
            return None
        row.update(values)
        return copy.deepcopy(row)

    async def delete_connection(self, provider):
        self.m.t["ai_connections"] = [r for r in self.m.t["ai_connections"]
                                      if not (r["user_id"] == self.user_id and r["provider"] == provider)]
        self.m.secrets.pop((self.user_id, provider), None)

    async def get_task_settings(self):
        return copy.deepcopy(self._mine("ai_task_settings"))

    async def put_task_setting(self, task, provider, model):
        await self.delete_task_setting(task)
        self.m.t["ai_task_settings"].append({"user_id": self.user_id, "task": task, "provider": provider,
                                             "model": model})

    async def delete_task_setting(self, task):
        self.m.t["ai_task_settings"] = [r for r in self.m.t["ai_task_settings"]
                                        if not (r["user_id"] == self.user_id and r["task"] == task)]

    async def list_avatars(self, kind, outfit_id=None, limit=30):
        rows = [r for r in self._mine("avatars") if r["kind"] == kind and (not outfit_id or r.get("outfit_id") == outfit_id)]
        return copy.deepcopy(sorted(rows, key=lambda r: r["created_at"], reverse=True)[:limit])

    async def latest_tryons(self, outfit_ids):
        rows = [r for r in self._mine("avatars") if r["kind"] == "tryon" and r.get("outfit_id") in outfit_ids]
        return copy.deepcopy(sorted(rows, key=lambda r: r["created_at"], reverse=True))

    async def get_avatar(self, aid):
        return copy.deepcopy(self._find("avatars", aid))

    async def current_avatar(self):
        return copy.deepcopy(next((r for r in self._mine("avatars") if r["kind"] == "avatar" and r.get("is_current")),
                                  None))

    async def insert_avatar(self, row):
        return self._ins("avatars", {"is_current": False, "parent_id": None, "outfit_id": None, "prompt": None, **row})

    async def set_current_avatar(self, aid):
        for r in self._mine("avatars"):
            r["is_current"] = r["id"] == aid

    async def delete_avatar(self, aid):
        self.m.t["avatars"] = [r for r in self.m.t["avatars"] if not (r["id"] == aid and r["user_id"] == self.user_id)]

    async def insert_usage(self, row):
        self._ins("ai_usage", row)

    async def usage_since(self, since, until=None):
        return copy.deepcopy([r for r in self._mine("ai_usage") if r["created_at"] >= since.isoformat()
                              and (until is None or r["created_at"] < until.isoformat())])

    async def count_tagging_since(self, since):
        return sum(1 for r in self._mine("ai_usage") if r["task"] == "tagging" and r.get("is_free_tier")
                   and r["created_at"] >= since.isoformat())

    # 피드백 게시판
    def _board_id(self) -> int:
        self.m.seq += 1
        return self.m.seq

    def _with_nick(self, post: dict) -> dict:
        u = next((x for x in self.m.t["users"] if x["id"] == post["user_id"]), None)
        return {**copy.deepcopy(post), "users": {"nickname": u["nickname"]} if u else None}

    async def insert_board_post(self, row):
        r = {"id": self._board_id(), "status": "new", "image_paths": [], "page": None, "device": None,
             "admin_updated_at": None, "author_seen_at": None, "created_at": _now(), "updated_at": _now(),
             **row, "user_id": self.user_id}
        self.m.t["board_posts"].append(r)
        return copy.deepcopy(r)

    async def list_my_board_posts(self):
        return [copy.deepcopy(r) for r in reversed(self._mine("board_posts"))]

    async def get_my_board_post(self, pid):
        r = next((r for r in self._mine("board_posts") if r["id"] == pid), None)
        return copy.deepcopy(r) if r else None

    async def list_board_comments(self, post_ids):
        mine = {r["id"] for r in self._mine("board_posts")}  # RLS: comments on your own posts only
        return [copy.deepcopy(c) for c in self.m.t["board_comments"] if c["post_id"] in post_ids and c["post_id"] in mine]

    def _comment(self, row, admin):
        r = {"id": self._board_id(), "kind": "comment", "body": "", "status": None, "image_paths": [],
             "created_at": _now(), **row, "user_id": self.user_id, "is_admin": admin}
        self.m.t["board_comments"].append(r)
        return copy.deepcopy(r)

    async def insert_board_comment(self, row):
        if not any(r["id"] == row["post_id"] for r in self._mine("board_posts")):
            raise PermissionError("not your post")
        return self._comment(row, False)

    async def mark_board_seen(self, at):
        for r in self._mine("board_posts"):
            r["author_seen_at"] = at

    async def admin_list_board_posts(self):
        return [self._with_nick(r) for r in reversed(self.m.t["board_posts"])]

    async def admin_get_board_post(self, pid):
        r = next((r for r in self.m.t["board_posts"] if r["id"] == pid), None)
        return self._with_nick(r) if r else None

    async def admin_update_board_post(self, pid, values):
        r = next((r for r in self.m.t["board_posts"] if r["id"] == pid), None)
        if r is None:
            return None
        r.update(values)
        return copy.deepcopy(r)

    async def admin_list_board_comments(self, post_ids):
        return [copy.deepcopy(c) for c in self.m.t["board_comments"] if c["post_id"] in post_ids]

    async def admin_insert_board_comment(self, row):
        return self._comment(row, True)

    async def board_image_paths(self):
        return [p for r in self._mine("board_posts") + self._mine("board_comments") for p in r.get("image_paths") or []]

    async def all_image_paths(self):
        return [p for r in self._mine("clothing_items")
                for p in [r.get("image_path"), *((x or {}).get("path") for x in r.get("photos") or [])] if p]

    async def delete_user_rows(self):
        for table in self.m.t:
            key = "id" if table == "users" else "user_id"
            self.m.t[table] = [r for r in self.m.t[table] if r.get(key) != self.user_id]
        self.m.secrets = {k: v for k, v in self.m.secrets.items() if k[0] != self.user_id}
        posts = {r["id"] for r in self.m.t["board_posts"]}  # ON DELETE CASCADE
        self.m.t["board_comments"] = [c for c in self.m.t["board_comments"] if c["post_id"] in posts]
