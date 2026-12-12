"""End-to-end agent scenarios (acceptance tests 3–8, 10, 11) with a fake LLM and in-memory DB."""

import asyncio

from app.db.memory import MemoryStore
from tests.conftest import USER_A, USER_B
from tests.fakes import FakeAdapter


def run(coro):
    return asyncio.get_event_loop().run_until_complete(coro) if False else asyncio.run(coro)


def events_of(evs, name):
    return [d for e, d in evs if e == name]


def outfit_items(evs):
    ev = events_of(evs, "outfits")[-1]
    return ev, [i for o in ev["outfits"] for i in o["items"]]


def test_scenario_date_feedback_remember(h):
    run(h.seed())
    owned = {i["id"]: i for i in h.mdb.t["clothing_items"] if i["user_id"] == USER_A}

    # 3. 코디 요청 → 실행 단계(날씨 포함) → 코디 3개
    evs = h.chat("내일 소개팅인데 미니멀하고 너무 꾸민 느낌은 싫어")
    steps = [d["tool"] for d in events_of(evs, "step") if d["status"] == "done"]
    assert "get_weather" in steps and "search_wardrobe" in steps and "validate_outfit" in steps
    assert evs[0][0] == "meta" and evs[1][0] == "step"          # first step streamed right away
    ev, items = outfit_items(evs)
    assert len(ev["outfits"]) == 3 and ev["version"] == 1
    assert all(i["id"] in owned for i in items)                  # 보유 의류 ID 100%
    tops = [next(i["id"] for i in o["items"] if i["role"] == "top") for o in ev["outfits"]]
    assert len(set(tops)) == 3                                   # no shared top
    assert all(any(i["role"] == "shoes" for i in o["items"]) for o in ev["outfits"])
    assert all(any(i["role"] == "outer" for i in o["items"]) for o in ev["outfits"])  # 14° → outer required
    done = events_of(evs, "done")[0]
    conv = done["conversation_id"]

    # 4. 피드백 → v2, 슬랙스 0건 → 기억 질문
    evs = h.chat("슬랙스는 불편해. 청바지로 바꿔줘", conv)
    ev, items = outfit_items(evs)
    assert ev["version"] == 2 and ev["label"] == "슬랙스 제외"
    assert not [i for i in items if i["subcategory"] == "slacks"]
    assert any(i["subcategory"] == "denim" for i in items)
    ask = events_of(evs, "ask")[0]
    assert ask["kind"] == "remember" and "소개팅" in ask["question"]
    evs = h.chat("네, 기억해줘", conv, answer={"ask_id": ask["ask_id"], "value": "persist"})
    assert "빼둘게요" in events_of(evs, "message")[0]["delta"]

    me = h.client.get("/api/v1/me").json()
    assert me["persistent_exclusions"][0]["target"] == "slacks"
    assert me["persistent_exclusions"][0]["scope"] == ["소개팅"]
    log = h.client.get("/api/v1/me/learning-log").json()
    assert any("슬랙스 제외" in e["text"] for e in log["events"])

    # same conversation, new request: still no slacks
    evs = h.chat("내일 출근룩도 짜줘", conv)
    _, items = outfit_items(evs)
    assert not [i for i in items if i["subcategory"] == "slacks"]

    # 5 (adjusted, decision #3). 새 대화 소개팅 → 슬랙스 0건
    evs = h.chat("내일 소개팅 코디 다시 짜줘")
    _, items = outfit_items(evs)
    assert not [i for i in items if i["subcategory"] == "slacks"]
    assert events_of(evs, "done")[0]["conversation_id"] != conv


def test_validation_filters_hallucinated_and_duplicate(h):
    run(h.seed())
    evs = h.chat("내일 소개팅 코디")
    v = next(d for d in events_of(evs, "step") if d["tool"] == "validate_outfit" and d["status"] == "done")
    assert v["summary"].startswith("통과 4")  # 6 generated: 1 made-up id + 1 double top rejected


def test_llm_failure_falls_back_to_rules(h):
    run(h.seed())
    h.adapters["nvidia"] = FakeAdapter("nvidia", fail="unavailable", calls=h.calls)
    h.adapters["gemini"] = FakeAdapter("gemini", fail="unavailable", calls=h.calls)
    r = h.client.post("/api/v1/outfits/generate", json={"moods": ["neat"]})
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["outfits"]) == 3


def test_dev_nvidia_failure_uses_gemini(h):
    run(h.seed())
    h.adapters["nvidia"] = FakeAdapter("nvidia", fail="bad_request", calls=h.calls)
    evs = h.chat("내일 소개팅 코디")
    assert len(outfit_items(evs)[0]["outfits"]) == 3
    assert any(c[0] == "gemini" for c in h.calls)


def test_today_weather_unavailable_uses_band(h):
    run(h.seed())
    h.weather.available = False
    r = h.client.post("/api/v1/outfits/generate", json={"temp_band": "t5"}).json()
    assert r["weather"]["available"] is False and len(r["outfits"]) == 3
    r2 = h.client.post("/api/v1/outfits/generate", json={}).json()
    assert "17°" in r2["message"]


def test_today_chip_feedback_new_version(h):
    run(h.seed())
    r = h.client.post("/api/v1/outfits/generate", json={"moods": ["comfy"]}).json()
    main = r["outfits"][0]
    top = next(i for i in main["items"] if i["role"] == "top")
    r2 = h.client.post(f"/api/v1/outfits/{main['id']}/feedback", json={"chip": "change_top"}).json()
    assert r2["version"] == 2
    assert top["id"] not in [i["id"] for o in r2["outfits"] for i in o["items"]]
    r3 = h.client.post(f"/api/v1/outfits/{r2['outfits'][0]['id']}/feedback", json={"chip": "reroll"}).json()
    assert r3["version"] == 3


def test_favorite_persists_and_lists(h):
    run(h.seed())
    r = h.client.post("/api/v1/outfits/generate", json={}).json()
    oid = r["outfits"][0]["id"]
    assert h.client.post(f"/api/v1/outfits/{oid}/favorite").json()["is_favorite"] is True
    saved = h.client.get("/api/v1/outfits?favorite=true").json()["outfits"]
    assert [o["id"] for o in saved] == [oid]
    h.client.delete(f"/api/v1/outfits/{oid}/favorite")
    assert h.client.get("/api/v1/outfits?favorite=true").json()["outfits"] == []


def test_other_user_cannot_touch_data(h):
    run(h.seed(USER_A))
    run(h.seed(USER_B, wardrobe=[]))
    r = h.client.post("/api/v1/outfits/generate", json={}).json()
    oid = r["outfits"][0]["id"]
    item_id = r["outfits"][0]["items"][0]["id"]
    h.as_user(USER_B)
    assert h.client.patch(f"/api/v1/items/{item_id}", json={"is_active": False}).status_code == 404
    assert h.client.delete(f"/api/v1/items/{item_id}").status_code == 404
    assert h.client.post(f"/api/v1/outfits/{oid}/favorite").status_code == 404
    assert h.client.post(f"/api/v1/outfits/{oid}/feedback", json={"chip": "reroll"}).status_code == 404
    assert h.client.get("/api/v1/items?active=all").json()["items"] == []
    path = f"{USER_A}/x.webp"
    assert h.client.post("/api/v1/items/tag", json={"image_path": path}).status_code == 403
    assert h.client.post("/api/v1/items", json={"image_path": path, "subcategory": "knit",
                                                "color": "ivory"}).status_code == 403


def test_free_quota(h):
    run(h.seed())
    store = MemoryStore(USER_A, h.mdb)
    for _ in range(20):
        run(store.insert_run({"is_free_tier": True, "status": "ok"}))
    evs = h.chat("내일 소개팅 코디")
    err = events_of(evs, "error")[0]
    assert err["code"] == "FREE_QUOTA_EXCEEDED" and "내 AI 키" in err["message"]
    assert h.client.post("/api/v1/outfits/generate", json={}).status_code == 429


def test_byok_failure_falls_back_with_notice(h):
    run(h.seed())
    r = h.client.post("/api/v1/ai/connections/anthropic", json={"api_key": "sk-ant-test-dummy-1234567890"})
    assert r.status_code == 200 and r.json()["key_last4"] == "7890"
    assert "sk-ant" not in r.text.replace("sk-ant-", "") or "dummy" not in r.text
    r = h.client.put("/api/v1/ai/task-settings", json={"tasks": [{"task": "chat", "provider": "anthropic",
                                                                     "model": "claude-sonnet-5-5"}]})
    assert r.status_code == 200
    h.adapters["anthropic"] = FakeAdapter("anthropic", fail="auth", calls=h.calls)
    evs = h.chat("내일 소개팅 코디")
    assert events_of(evs, "notice")[0]["code"] == "BYOK_FALLBACK"
    assert len(outfit_items(evs)[0]["outfits"]) == 3
    conns = h.client.get("/api/v1/ai/connections").json()["connections"]
    assert conns[0]["status"] == "invalid"
    # disconnect → next request uses the free default
    assert h.client.delete("/api/v1/ai/connections/anthropic").status_code == 204
    assert h.client.get("/api/v1/ai/task-settings").json()["tasks"][0]["source"] == "free"


def test_connecting_a_key_switches_free_tasks_to_it(h):
    run(h.seed())
    r = h.client.post("/api/v1/ai/connections/anthropic", json={"api_key": "sk-ant-test-dummy-1234567890"})
    assert r.status_code == 200 and sorted(r.json()["switched_tasks"]) == ["chat", "style", "tagging"]
    tasks = {t["task"]: t for t in h.client.get("/api/v1/ai/task-settings").json()["tasks"]}
    assert all(t["source"] == "byok" and t["provider"] == "anthropic" for t in tasks.values())
    # a second key leaves tasks that already use a working key alone
    r = h.client.post("/api/v1/ai/connections/openai", json={"api_key": "sk-test-dummy-0987654321"})
    assert r.json()["switched_tasks"] == []
    assert h.client.get("/api/v1/ai/task-settings").json()["tasks"][0]["provider"] == "anthropic"


def test_task_model_test_call(h):
    run(h.seed())
    h.client.post("/api/v1/ai/connections/anthropic", json={"api_key": "sk-ant-test-dummy-1234567890"})
    r = h.client.post("/api/v1/ai/task-settings/test",
                      json={"task": "chat", "provider": "anthropic", "model": "claude-sonnet-5-5"})
    assert r.status_code == 200 and r.json()["ok"] is True and r.json()["ms"] >= 0
    # a failing model reports the reason instead of raising
    from app.llm.base import LLMError

    class Broken(FakeAdapter):
        async def generate_json(self, **kw):
            raise LLMError("unavailable", "404", "model: claude-sonnet-5-5")
    h.adapters["anthropic"] = Broken("anthropic")
    r = h.client.post("/api/v1/ai/task-settings/test",
                      json={"task": "chat", "provider": "anthropic", "model": "claude-sonnet-5-5"})
    assert r.json()["ok"] is False and "model: claude-sonnet-5-5" in r.json()["message"]
    # a model the key can't use is refused
    r = h.client.post("/api/v1/ai/task-settings/test", json={"task": "chat", "provider": "openai", "model": "x"})
    assert r.status_code == 400


def test_byok_key_never_returned(h):
    run(h.seed())
    key = "sk-test-dummyKEYVALUE123456"
    r = h.client.post("/api/v1/ai/connections/openai", json={"api_key": key})
    assert key not in r.text
    for path in ("/api/v1/ai/connections", "/api/v1/ai/usage", "/api/v1/ai/task-settings", "/api/v1/me"):
        assert key not in h.client.get(path).text


def test_delete_account_removes_everything(h):
    run(h.seed())
    store = MemoryStore(USER_A, h.mdb)
    run(store.update_item(h.mdb.t["clothing_items"][0]["id"], {"image_path": f"{USER_A}/a.webp"}))
    h.client.post("/api/v1/outfits/generate", json={})
    assert h.client.delete("/api/v1/me").status_code == 204
    assert all(r.get("user_id", r.get("id")) != USER_A for rows in h.mdb.t.values() for r in rows)
    assert h.storages[USER_A].removed == [f"{USER_A}/a.webp"]


def test_tagging_and_items(h):
    run(h.seed(wardrobe=[]))
    r = h.client.post("/api/v1/items/tag", json={"image_path": f"{USER_A}/new.webp"}).json()
    assert r["tags"]["subcategory"] == "knit" and r["confidence"]["fit"] < 0.6 and r["name"] == "아이보리 니트"
    body = {**r["tags"], "image_path": f"{USER_A}/new.webp", "tag_source": "user_edited", "color": "navy"}
    item = h.client.post("/api/v1/items", json=body).json()
    assert item["name"] == "네이비 니트" and item["image_url"].startswith("https://storage.test/")
    assert h.client.post("/api/v1/items", json={**body, "color": "neon"}).status_code == 400
    h.client.patch(f"/api/v1/items/{item['id']}", json={"is_active": False})
    lst = h.client.get("/api/v1/items").json()
    assert lst["items"] == [] and lst["counts"]["archived"] == 1


def test_style_profiles_create_and_analyze(h):
    run(h.seed())
    before = len(h.calls)
    attrs = {"style_tags": ["minimal", "casual"], "silhouette": {"top": ["regular"], "bottom": ["straight"]},
             "preferred_colors": ["navy", "neon"], "avoid": {"subcategories": ["hoodie"], "colors": []}}
    p = h.client.post("/api/v1/style-profiles", json={"attributes": attrs}).json()
    # first one is the default, unnamed → named from its style tags, unknown codes dropped, no LLM call
    assert p["is_default"] and p["style_name"] == "미니멀 · 캐주얼" and p["attributes"]["preferred_colors"] == ["navy"]
    assert len(h.calls) == before
    a = h.client.post("/api/v1/style-profiles/analyze", json={"text": "꾸안꾸 느낌의 편한 캐주얼"}).json()
    assert a["style_name"] == "꾸안꾸 캐주얼" and "style_tags" in a["attributes"]
    assert len(h.client.get("/api/v1/style-profiles").json()["profiles"]) == 1  # analyze doesn't save
    q = h.client.post("/api/v1/style-profiles", json={"style_name": "출근룩", "attributes": attrs, "is_default": True}).json()
    profiles = h.client.get("/api/v1/style-profiles").json()["profiles"]
    assert q["is_default"] and [x["is_default"] for x in profiles] == [False, True]


def test_style_avoid_list_applies(h):
    run(h.seed())
    attrs = {"style_tags": ["minimal"], "avoid": {"subcategories": ["denim"], "colors": []}}
    h.client.post("/api/v1/style-profiles", json={"attributes": attrs})
    outfits = events_of(h.chat("내일 출근 코디 추천해줘"), "outfits")[0]["outfits"]
    subs = {i["subcategory"] for o in outfits for i in o["items"]}
    assert outfits and "denim" not in subs


def test_ask_when_included_item_missing(h):
    run(h.seed(wardrobe=[w for w in __import__("tests.fakes", fromlist=["WARDROBE"]).WARDROBE
                         if w["subcategory"] != "denim"]))
    evs = h.chat("내일 소개팅인데 청바지로 해줘")
    ask = events_of(evs, "ask")[0]
    assert ask["kind"] == "clarify" and "데님" in ask["question"]
    assert not events_of(evs, "outfits")


def test_question_after_ask_retries_the_request(h):
    # 2026-12-11: after "신발이 없어서…어떻게 할까요?", "뭐가 부족한데?" got a generic help line.
    run(h.seed(wardrobe=[w for w in __import__("tests.fakes", fromlist=["WARDROBE"]).WARDROBE
                         if w["subcategory"] != "denim"]))
    evs = h.chat("내일 소개팅인데 청바지로 해줘")
    assert events_of(evs, "ask") and not events_of(evs, "outfits")
    cid = events_of(evs, "meta")[0]["conversation_id"]
    evs = h.chat("뭐가 부족한데? 옷 많잖아", conversation_id=cid)
    outs = events_of(evs, "outfits")
    assert outs and outs[0]["outfits"]
    # the retried request kept the first message's occasion
    assert "소개팅" in str(outs[0])


def test_latest_chat(h):
    run(h.seed())
    h.chat("내일 소개팅 코디")
    h.client.post("/api/v1/outfits/generate", json={})  # today convs must not hijack "latest chat"
    r = h.client.get("/api/v1/chat/latest").json()
    assert [m["role"] for m in r["messages"]] == ["user", "assistant"]
    assert len(r["current"]["outfits"]) == 3
    assert r["messages"][1]["payload"]["steps"]


def test_exclude_pants_group_end_to_end(h):
    from app.domain import taxonomy as tx
    from tests.fakes import WARDROBE, item
    skirts = [item("블랙 미디스커트", "bottom", "midi_skirt", "black"), item("베이지 롱스커트", "bottom", "long_skirt", "beige")]
    run(h.seed(wardrobe=WARDROBE + skirts))
    pants = set(tx.GROUPS["pants"])
    evs = h.chat("내일 학교 코디 짜줘")
    conv = events_of(evs, "done")[0]["conversation_id"]

    # the fake model doesn't know "바지"; the rule net still removes every kind of pants
    evs = h.chat("바지 빼줘", conv)
    ev, items = outfit_items(evs)
    assert ev["label"] == "바지 전체 제외"
    assert items and not [i for i in items if i["subcategory"] in pants]
    ask = events_of(evs, "ask")[0]
    assert ask["kind"] == "remember" and "바지" in ask["question"]
    h.chat("네, 기억해줘", conv, answer={"ask_id": ask["ask_id"], "value": "persist"})
    me = h.client.get("/api/v1/me").json()
    assert me["persistent_exclusions"][0]["target"] == "pants"
    assert me["persistent_exclusions"][0]["target_label"] == "바지"

    # new conversation, same occasion: still no pants
    evs = h.chat("내일 학교 코디 다시 짜줘")
    _, items = outfit_items(evs)
    assert items and not [i for i in items if i["subcategory"] in pants]


def test_unclear_exclusion_asks_instead_of_guessing(h):
    from tests.fakes import FakeAdapter

    class Unsure(FakeAdapter):
        def _parse(self, user):
            out = super()._parse(user)
            if "레깅스" in user:
                out["intent"] = "feedback"
                out["feedback"] = {"type": "exclude_subcategory", "target": "leggings"}
            return out

    run(h.seed())
    h.adapters["nvidia"] = Unsure("nvidia", calls=h.calls)
    evs = h.chat("내일 학교 코디 짜줘")
    conv = events_of(evs, "done")[0]["conversation_id"]
    evs = h.chat("레깅스 빼줘", conv)
    ask = events_of(evs, "ask")[0]
    assert ask["kind"] == "clarify" and "어떤 옷을 뺄까요" in ask["question"]
    assert not events_of(evs, "outfits")


def test_remember_twice_keeps_one_rule(h):
    run(h.seed())
    for _ in range(2):
        evs = h.chat("내일 소개팅 코디")
        conv = events_of(evs, "done")[0]["conversation_id"]
        evs = h.chat("슬랙스는 빼줘", conv)
        ask = events_of(evs, "ask")[0]
        h.chat("네, 기억해줘", conv, answer={"ask_id": ask["ask_id"], "value": "persist"})
    me = h.client.get("/api/v1/me").json()
    assert len(me["persistent_exclusions"]) == 1


def _first_turn(h, msg="내일 출근룩 짜줘"):
    run(h.seed())
    evs = h.chat(msg)
    return events_of(evs, "done")[0]["conversation_id"], events_of(evs, "outfits")[-1]


def test_swap_one_part_keeps_the_rest(h):
    conv, before = _first_turn(h)
    card = before["outfits"][1]
    keep = {i["id"] for i in card["items"] if i["role"] != "shoes"}
    old_shoes = next(i["id"] for i in card["items"] if i["role"] == "shoes")
    calls = len(h.calls)
    evs = h.chat("2번 좋은데 신발만 바꿔줘", conv)
    ev = events_of(evs, "outfits")[-1]
    assert len(h.calls) == calls + 1                      # parse only, no outfit generation call
    assert ev["label"] == "2번 신발만 교체"
    for o in ev["outfits"]:
        assert {i["id"] for i in o["items"] if i["role"] != "shoes"} == keep
        assert next(i["id"] for i in o["items"] if i["role"] == "shoes") != old_shoes
    assert "신발만 바꿔 봤어요" in events_of(evs, "message")[0]["delta"]
    assert not events_of(evs, "ask")                       # not an exclusion: nothing to remember


def test_like_saves_favorite_without_regenerating(h):
    conv, before = _first_turn(h)
    evs = h.chat("1번이 제일 마음에 들어", conv)
    assert not events_of(evs, "outfits")
    assert "즐겨찾기" in events_of(evs, "message")[0]["delta"]
    favs = h.client.get("/api/v1/outfits", params={"favorite": "true"}).json()
    assert [o["id"] for o in favs["outfits"]] == [before["outfits"][0]["id"]]


def test_question_about_cards_is_answered_not_regenerated(h):
    conv, _ = _first_turn(h)
    evs = h.chat("왜 이렇게 골랐어?", conv)
    assert not events_of(evs, "outfits")
    assert events_of(evs, "message")[0]["delta"] == "1번은 니트로 포근하게 골랐어요."


def test_reroll_shows_new_looks(h):
    conv, before = _first_turn(h)
    seen = {frozenset(i["id"] for i in o["items"] if i["role"] in ("top", "bottom", "dress")) for o in before["outfits"]}
    evs = h.chat("다른 거 보여줘", conv)
    after = events_of(evs, "outfits")[-1]
    now = {frozenset(i["id"] for i in o["items"] if i["role"] in ("top", "bottom", "dress")) for o in after["outfits"]}
    assert now and not (now & seen)
    assert after["label"] == "다른 조합"


def test_include_main_piece_still_gives_three_cards(h):
    conv, _ = _first_turn(h)
    evs = h.chat("니트 넣어줘", conv)
    ev = events_of(evs, "outfits")[-1]
    assert len(ev["outfits"]) == 3
    assert all(any(i["subcategory"] == "knit" for i in o["items"]) for o in ev["outfits"])
    assert ev["label"] == "니트 포함"
    assert events_of(evs, "message")[0]["delta"].startswith("니트를 넣어서 다시 짰어요.")


def test_small_talk_replies(h):
    run(h.seed())
    assert events_of(h.chat("안녕"), "message")[0]["delta"].startswith("안녕하세요!")
    assert events_of(h.chat("고마워"), "message")[0]["delta"].startswith("천만에요!")


def test_gender_saved_and_validated(h):
    run(h.seed())
    r = h.client.patch("/api/v1/me", json={"gender": "female", "height_cm": 158})
    assert r.status_code == 200 and r.json()["gender"] == "female" and r.json()["height_cm"] == 158
    assert h.client.patch("/api/v1/me", json={"gender": "other"}).status_code == 422
    assert h.client.get("/api/v1/me").json()["gender"] == "female"


def test_few_clothes_with_off_season_tags_still_make_an_outfit(h):
    """Feedback #14: a summer-only tee, a cardigan and jeans at 10° used to stop with 'no top/bottom'."""
    from app.domain import rules
    from tests.fakes import item
    small = [item("화이트 반팔 티셔츠", "top", "tshirt_short", "white", 1, 1, seasons=["summer"]),
             item("차콜 가디건", "outer", "cardigan", "charcoal", 2, seasons=["spring", "fall"]),
             item("진청 데님", "bottom", "denim", "navy", 2, seasons=["spring", "fall"]),
             item("화이트 스니커즈", "shoes", "sneakers", "white", 2, 1)]
    run(h.seed(wardrobe=small))
    h.weather.temp = 10
    r = h.client.post("/api/v1/outfits/generate", json={"nx": 59, "ny": 127}).json()
    assert r["outfits"], r.get("ask")
    subs = {i["subcategory"] for i in r["outfits"][0]["items"]}
    assert {"tshirt_short", "cardigan", "denim"} <= subs  # the tee only with the cardigan over it
    if rules.season_for(__import__("app.agent.core", fromlist=["today_kst"]).today_kst()) != "summer":
        assert "기온에 맞춰" in r["message"]


def test_no_top_says_cardigan_is_outer(h):
    """Feedback #14: '가디건 있고 청바지 있는데' — say what is missing instead of a generic stop."""
    from tests.fakes import item
    run(h.seed(wardrobe=[item("차콜 가디건", "outer", "cardigan", "charcoal", 2),
                         item("진청 데님", "bottom", "denim", "navy", 2),
                         item("화이트 스니커즈", "shoes", "sneakers", "white", 2, 1)]))
    ask = events_of(h.chat("내일 뭐 입을지 추천해줘"), "ask")[0]
    assert "상의가 없어서" in ask["question"] and "가디건은 아우터" in ask["question"]
    assert ask["options"] == []  # relaxing conditions can't help: nothing to offer


def test_relax_exclusions_button_works(h):
    """Feedback #16: '제외 조건 풀어줘' used to change nothing and repeat the same answer."""
    run(h.seed())  # no skirts: without pants there is no bottom
    conv = events_of(h.chat("내일 학교 코디 짜줘"), "done")[0]["conversation_id"]
    ask = events_of(h.chat("바지 빼줘", conv), "ask")[0]
    assert "하의가 없어요" in ask["question"]
    assert [o["value"] for o in ask["options"]] == ["제외 조건 풀어줘"]
    evs = h.chat("제외 조건 풀어줘", conv)
    ev, items = outfit_items(evs)
    from app.domain import taxonomy as tx
    assert items and any(i["subcategory"] in tx.GROUPS["pants"] for i in items)
    assert ev["label"] == "제외 조건 해제"


def test_ignore_weather_button_works(h):
    from tests.fakes import item
    run(h.seed(wardrobe=[item("두꺼운 니트", "top", "knit", "ivory", 3, seasons=["spring", "summer", "fall", "winter"]),
                         item("진청 데님", "bottom", "denim", "navy", 2, seasons=["spring", "summer", "fall", "winter"]),
                         item("화이트 스니커즈", "shoes", "sneakers", "white", 2, 1)]))
    h.weather.temp = 31
    conv_evs = h.chat("내일 학교 코디 짜줘")
    ask = events_of(conv_evs, "ask")[0]
    assert "기온에 맞는" in ask["question"] and [o["value"] for o in ask["options"]] == ["날씨는 신경 쓰지 마"]
    conv = events_of(conv_evs, "done")[0]["conversation_id"]
    _, items = outfit_items(h.chat("날씨는 신경 쓰지 마", conv))
    assert {"knit", "denim"} <= {i["subcategory"] for i in items}


def test_today_stop_message_has_no_picked_note(h):
    from tests.fakes import item
    run(h.seed(wardrobe=[item("진청 데님", "bottom", "denim", "navy", 2)]))
    h.weather.available = False
    r = h.client.post("/api/v1/outfits/generate", json={}).json()
    assert not r["outfits"] and "상의가 없어서" in r["message"]
    assert "골랐어요" not in r["message"]


def test_today_relax_exclusions(h):
    """Today page: when saved exclusions leave no top, the page can answer '제외 조건 풀어줘' (relax)."""
    run(h.seed())
    from app.domain import taxonomy as tx
    tops = sorted({s for s, c in tx.SUBCATEGORY_TO_CATEGORY.items() if c == "top"})
    attrs = {"style_tags": ["minimal"], "avoid": {"subcategories": tops, "colors": []}}
    h.client.post("/api/v1/style-profiles", json={"attributes": attrs})
    r = h.client.post("/api/v1/outfits/generate", json={}).json()
    assert r["outfits"] == [] and r["ask"]["options"][0]["value"] == "제외 조건 풀어줘"
    r2 = h.client.post("/api/v1/outfits/generate", json={"relax": ["exclusions"]}).json()
    assert r2["outfits"] and r2["message"].startswith("빼기로 한 조건을 이번에만 풀고")
    assert h.client.post("/api/v1/outfits/generate", json={"relax": ["anything"]}).status_code == 422


def test_past_chats_list_and_open(h):
    """Feedback #15: after '새 대화' the old chat can be listed and opened again."""
    from tests.conftest import USER_B
    run(h.seed())
    first = events_of(h.chat("내일 소개팅 코디"), "done")[0]["conversation_id"]
    second = events_of(h.chat("주말 등산 코디"), "done")[0]["conversation_id"]
    h.client.post("/api/v1/outfits/generate", json={})  # today runs are not chats
    convs = h.client.get("/api/v1/chat/conversations").json()["conversations"]
    assert [c["id"] for c in convs] == [second, first]
    assert "소개팅" in convs[1]["title"]
    r = h.client.get(f"/api/v1/chat/conversations/{first}").json()
    assert r["conversation"]["id"] == first
    assert [m["content"] for m in r["messages"]][0] == "내일 소개팅 코디"
    assert len(r["current"]["outfits"]) == 3
    # keep talking in the old chat: it moves to the top
    h.chat("좀 더 따뜻하게", first)
    assert h.client.get("/api/v1/chat/conversations").json()["conversations"][0]["id"] == first
    # someone else's chat or a bad id
    h.as_user(USER_B)
    assert h.client.get(f"/api/v1/chat/conversations/{first}").status_code == 404
    assert h.client.get("/api/v1/chat/conversations").json()["conversations"] == []
    assert h.client.get("/api/v1/chat/conversations/not-a-uuid").status_code == 422


def _all_seasons(it):
    return {**it, "seasons": ["spring", "summer", "fall", "winter"]}


def test_bag_and_accessory_are_added_when_owned(h):
    """Bags / accessories: an optional finishing touch, at most one of each per outfit."""
    from tests.fakes import WARDROBE, item
    extras = [_all_seasons(item("블랙 숄더백", "bag", "shoulder_bag", "black")),
              _all_seasons(item("실버 시계", "accessory", "watch", "gray")),
              item("그레이 목도리", "accessory", "scarf", "gray", seasons=["winter"])]
    run(h.seed(wardrobe=WARDROBE + extras))
    h.weather.temp = 4
    outfits = events_of(h.chat("내일 출근 코디 추천해줘"), "outfits")[0]["outfits"]
    for o in outfits:
        roles = [i["role"] for i in o["items"]]
        assert roles.count("bag") == 1 and roles.count("accessory") <= 1
        assert roles[-2:] in (["bag", "accessory"], ["shoes", "bag"])  # shown after the clothes
    assert any(i["subcategory"] == "scarf" for o in outfits for i in o["items"])  # 4°: a scarf first


def test_no_scarf_on_a_warm_day_and_exclusions_hold(h):
    from tests.fakes import WARDROBE, item
    extras = [_all_seasons(item("그레이 목도리", "accessory", "scarf", "gray")),
              _all_seasons(item("블랙 숄더백", "bag", "shoulder_bag", "black"))]
    run(h.seed(wardrobe=WARDROBE + extras))
    h.weather.temp = 24
    attrs = {"style_tags": ["minimal"], "avoid": {"subcategories": ["shoulder_bag"], "colors": []}}
    h.client.post("/api/v1/style-profiles", json={"attributes": attrs})
    outfits = events_of(h.chat("주말 나들이 코디"), "outfits")[0]["outfits"]
    subs = {i["subcategory"] for o in outfits for i in o["items"]}
    assert "scarf" not in subs and "shoulder_bag" not in subs


def test_closet_without_bags_is_not_short_of_anything(h):
    run(h.seed())
    ev = events_of(h.chat("내일 출근 코디 추천해줘"), "outfits")[0]
    assert all(i["role"] not in ("bag", "accessory") for o in ev["outfits"] for i in o["items"])
    assert all(m["category"] not in ("bag", "accessory") for m in ev.get("missing") or [])


def test_bag_tags_are_valid(h):
    r = h.client.post("/api/v1/items", json={"category": "bag", "subcategory": "tote_bag", "color": "beige"})
    assert r.status_code == 200, r.text
    assert r.json()["fit"] == "none" and r.json()["name"] == "베이지 토트백"
    counts = h.client.get("/api/v1/items").json()["counts"]
    assert counts["bag"] == 1 and counts["accessory"] == 0


def test_reopened_chat_shows_current_saves_and_photos(h):
    """Older results in a reopened chat: saved state as it is now, photo URLs signed again (2026-12-12)."""
    from tests.fakes import WARDROBE
    run(h.seed(wardrobe=[{**w, "image_path": f"{USER_A}/w{n}.webp"} for n, w in enumerate(WARDROBE)]))
    evs = h.chat("내일 출근룩 짜줘")
    conv = events_of(evs, "done")[0]["conversation_id"]
    first = events_of(evs, "outfits")[-1]["outfits"][0]
    assert h.client.post(f"/api/v1/outfits/{first['id']}/favorite").json()["is_favorite"] is True
    h.chat("다른 거 보여줘", conv)
    msgs = h.client.get(f"/api/v1/chat/conversations/{conv}").json()["messages"]
    old = next(o for m in msgs for o in ((m.get("payload") or {}).get("outfits") or {}).get("outfits", [])
               if o["id"] == first["id"])
    assert old["is_favorite"] is True
    assert all(i["image_url"] for i in old["items"])


def test_refinement_does_not_repeat_a_shown_card(h):
    """'좀 더 캐주얼하게' must not hand back the exact outfit already on screen (2026-12-12)."""
    conv, before = _first_turn(h)
    shown = {frozenset(i["id"] for i in o["items"]) for o in before["outfits"]}
    after = events_of(h.chat("좀 더 캐주얼하게", conv), "outfits")[-1]
    assert after["outfits"]
    assert not shown & {frozenset(i["id"] for i in o["items"]) for o in after["outfits"]}


def test_short_result_names_the_real_reason(h):
    """Feedback: one card plus "옷장이 부족해요" with 19 clothes. Nothing was short in the closet; the 추구미's
    avoid list left one top. The message must say so and `missing` must stay empty (no closet banner)."""
    run(h.seed())
    tops = {i["subcategory"] for i in h.mdb.t["clothing_items"] if i["user_id"] == USER_A and i["category"] == "top"}
    keep = "shirt"
    attrs = {"style_tags": ["minimal"], "avoid": {"subcategories": sorted(tops - {keep}), "colors": []}}
    h.client.post("/api/v1/style-profiles", json={"attributes": attrs})
    r = h.client.post("/api/v1/outfits/generate", json={"temp_band": "t12"}).json()
    assert 0 < len(r["outfits"]) < 3
    assert r["missing"] == []
    assert "추구미에서 피하는 옷" in r["message"] and "빼기로 한" not in r["message"]
