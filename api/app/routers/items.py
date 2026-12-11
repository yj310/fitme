"""/items — upload URL, AI tagging, closet CRUD (F02, F03)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field, field_validator

from app.agent.llm_tasks import tag_clothing_image
from app.deps import Ctx, check_tagging_quota, get_ctx
from app.domain import taxonomy as tx
from app.errors import ApiError, not_found

router = APIRouter(tags=["items"])

ITEM_KEYS = ("id", "image_path", "name", "category", "subcategory", "color", "pattern", "fit", "material",
             "seasons", "style_tags", "formality", "warmth", "brand", "size_label", "memo", "tag_confidence",
             "tag_source", "is_active", "created_at", "measurements", "source_url")


def item_view(row: dict, urls: dict[str, str]) -> dict:
    out = {k: row.get(k) for k in ITEM_KEYS}
    out["image_url"] = urls.get(row.get("image_path") or "")
    out["tag_confidence"] = out["tag_confidence"] or {}
    photos = row.get("photos") or []
    # The main photo's role rides along in photos as {"path": <image_path>, "main": true, ...}.
    main = next((p for p in photos if p.get("main")), None)
    out["main_role"] = (main or {}).get("role", "product")
    out["photos"] = [{**p, "url": urls.get(p.get("path") or "")} for p in photos if not p.get("main")]
    return out


def all_paths(row: dict) -> list[str]:
    """The main photo and every extra photo of an item."""
    return [p for p in [row.get("image_path"), *((x or {}).get("path") for x in row.get("photos") or [])] if p]


def _clean_photos(ctx: Ctx, photos: list[PhotoRef], main: str | None, main_role: str | None = None) -> list[dict]:
    out: list[dict] = []
    if main and main_role and main_role != "product":
        out.append({"path": main, "role": main_role, "other_color": False, "main": True})
    seen = {main} if main else set()
    for p in photos:
        if not ctx.storage.owns(p.path):
            raise ApiError("FORBIDDEN", "접근 권한이 없어요.", 403)
        if p.path in seen:
            continue
        seen.add(p.path)
        out.append({"path": p.path, "role": p.role, "other_color": p.other_color and p.role != "worn"})
    if len(out) > MAX_PHOTOS:
        raise ApiError("TOO_MANY_PHOTOS", f"사진은 한 벌에 {MAX_PHOTOS}장까지 붙일 수 있어요.", 400)
    return out


# Extra photos (feedback: several photos per item). 'worn' = the user wearing it: the AI's first reference.
# 'model' / 'product' = shop photos; other_color marks a photo of another colour (fit reference only).
MAX_PHOTOS = 8
PhotoRole = Literal["worn", "model", "product"]


class PhotoRef(BaseModel):
    path: str = Field(..., max_length=200)
    role: PhotoRole = "product"
    other_color: bool = False


class Measurements(BaseModel):
    """The garment's own measurements for the size the user owns, read from the shop's size table
    ("실측 사이즈"), e.g. {"size": "M", "unit": "cm", "values": {"총장": 74, "가슴단면": 60}}."""
    size: str = Field("", max_length=20)
    unit: Literal["cm"] = "cm"
    values: dict[str, float] = Field(default_factory=dict)

    @field_validator("values")
    @classmethod
    def _values(cls, v: dict[str, float]) -> dict[str, float]:
        if len(v) > 15:
            raise ValueError("too many measurements")
        out = {}
        for k, x in v.items():
            name = " ".join(str(k).split())[:20]
            if name and 0 < x <= 500:
                out[name] = round(float(x), 1)
        return out


class UploadReq(BaseModel):
    content_type: Literal["image/webp", "image/jpeg"]


class TagReq(BaseModel):
    image_path: str
    main_role: PhotoRole = "product"
    photos: list[PhotoRef] = Field(default_factory=list, max_length=4)
    # The shop's product name when imported ("… 숄더백 토트백 가방"): helps tell the item from what a model wears.
    hint: str | None = Field(None, max_length=200)


class ItemBody(BaseModel):
    image_path: str | None = None
    name: str | None = Field(None, max_length=40)
    category: str | None = None
    subcategory: str | None = None
    color: str | None = None
    pattern: str | None = None
    fit: str | None = None
    material: str | None = None
    seasons: list[str] | None = None
    style_tags: list[str] | None = None
    formality: int | None = Field(None, ge=1, le=3)
    warmth: int | None = Field(None, ge=1, le=3)
    brand: str | None = Field(None, max_length=40)
    size_label: str | None = Field(None, max_length=20)
    memo: str | None = Field(None, max_length=200)
    tag_confidence: dict[str, float] | None = None
    tag_source: Literal["ai", "user_edited", "manual"] | None = None
    is_active: bool | None = None
    photos: list[PhotoRef] | None = Field(None, max_length=MAX_PHOTOS - 1)
    main_role: PhotoRole | None = None
    measurements: Measurements | None = None
    # The shop product page the item was imported from (http/https only).
    source_url: str | None = Field(None, max_length=2048, pattern=r"^https?://\S+$")


TAG_FIELDS = ("category", "subcategory", "color", "pattern", "fit", "material", "seasons", "style_tags",
              "formality", "warmth")


def _clean_tags(data: dict, base: dict | None = None) -> dict:
    merged = {**(base or {}), **{k: v for k, v in data.items() if k in TAG_FIELDS and v is not None}}
    clean, invalid = tx.normalize_tags(merged)
    # A user-submitted value that isn't in the taxonomy is a client bug — reject instead of guessing.
    submitted_bad = [f for f in invalid if data.get(f) is not None]
    if submitted_bad:
        raise ApiError("INVALID_TAGS", "태그 값이 올바르지 않아요: " + ", ".join(submitted_bad), 400)
    if data.get("material") is None and "material" in data:
        clean["material"] = None
    return clean


@router.post("/items/upload-url")
async def upload_url(body: UploadReq, ctx: Ctx = Depends(get_ctx)):
    path = ctx.storage.new_path(body.content_type)
    return {"path": path, "upload_url": await ctx.storage.signed_upload_url(path)}


@router.post("/items/tag")
async def tag(body: TagReq, ctx: Ctx = Depends(get_ctx)):
    if not ctx.storage.owns(body.image_path):
        raise ApiError("FORBIDDEN", "접근 권한이 없어요.", 403)
    route = await ctx.llm.route("tagging")
    await check_tagging_quota(ctx, route.is_free)
    data, mime = await ctx.storage.download(body.image_path)
    extras = []
    for p in body.photos:
        if not ctx.storage.owns(p.path):
            raise ApiError("FORBIDDEN", "접근 권한이 없어요.", 403)
        d, m = await ctx.storage.download(p.path)
        extras.append((d, m, p.role, p.other_color and p.role != "worn"))
    try:
        tags, conf = await tag_clothing_image(ctx.llm, data, mime, main_role=body.main_role, extras=extras,
                                              hint=body.hint)
    except ApiError as e:
        if e.code == "FREE_QUOTA_EXCEEDED":
            raise
        raise ApiError("TAGGING_FAILED", "AI가 태그를 제안하지 못했어요. 직접 입력해 주세요.", 502) from e
    return {"tags": tags, "confidence": conf, "name": tx.item_name(tags["color"], tags["subcategory"]),
            "notices": ctx.llm.notices}


@router.post("/items")
async def create_item(body: ItemBody, ctx: Ctx = Depends(get_ctx)):
    data = body.model_dump(exclude_unset=True)
    if not data.get("subcategory") or not data.get("color"):
        raise ApiError("INVALID_TAGS", "세부 카테고리와 색은 꼭 골라 주세요.", 400)
    if data.get("image_path") and not ctx.storage.owns(data["image_path"]):
        raise ApiError("FORBIDDEN", "접근 권한이 없어요.", 403)
    await ctx.store.ensure_user(ctx.user.nickname, ctx.user.avatar_url)
    clean = _clean_tags(data)
    row = {**clean, "image_path": data.get("image_path"),
           "name": (data.get("name") or "").strip() or tx.item_name(clean["color"], clean["subcategory"]),
           "brand": data.get("brand"), "size_label": data.get("size_label"), "memo": data.get("memo"),
           "tag_confidence": data.get("tag_confidence") or {}, "tag_source": data.get("tag_source") or "manual",
           "is_active": True}
    photos = _clean_photos(ctx, body.photos or [], data.get("image_path"), body.main_role)
    if photos:  # only sent when used, so the API keeps working before the photos column exists
        row["photos"] = photos
    if body.measurements and body.measurements.values:  # same: only sent when the shop had a size table
        row["measurements"] = body.measurements.model_dump()
    if body.source_url:  # only for shop imports
        row["source_url"] = body.source_url
    saved = await ctx.store.insert_item(row)
    return item_view(saved, await ctx.storage.signed_urls(all_paths(saved)))


@router.get("/items")
async def list_items(ctx: Ctx = Depends(get_ctx), category: str | None = None, color: str | None = None,
                     season: str | None = None, active: Literal["true", "false", "all"] = Query("true")):
    rows = await ctx.store.list_items(active=None)
    counts = {"all": 0, **{c: 0 for c in tx.CATEGORIES}, "archived": 0}
    for r in rows:
        if r["is_active"]:
            counts["all"] += 1
            counts[r["category"]] += 1
        else:
            counts["archived"] += 1
    cats = set(category.split(",")) if category else None
    colors = set(color.split(",")) if color else None
    seasons = set(season.split(",")) if season else None
    want_active = None if active == "all" else active == "true"
    out = [r for r in rows
           if (want_active is None or r["is_active"] == want_active)
           and (not cats or r["category"] in cats) and (not colors or r["color"] in colors)
           and (not seasons or not r.get("seasons") or set(r["seasons"]) & seasons)]
    urls = await ctx.storage.signed_urls([p for r in out for p in all_paths(r)])
    return {"items": [item_view(r, urls) for r in out], "counts": counts}


@router.patch("/items/{item_id}")
async def update_item(item_id: str, body: ItemBody, ctx: Ctx = Depends(get_ctx)):
    current = await ctx.store.get_item(item_id)
    if not current:
        raise not_found("옷")
    data = body.model_dump(exclude_unset=True)
    values: dict = {}
    # Photos: pick another main photo and/or replace the extra photos. Files no longer used are deleted.
    if "image_path" in data or "photos" in data or "main_role" in data:
        main = data.get("image_path", current.get("image_path"))
        if main and not ctx.storage.owns(main):
            raise ApiError("FORBIDDEN", "접근 권한이 없어요.", 403)
        if "photos" in data:
            photos = _clean_photos(ctx, body.photos or [], main, body.main_role)
        else:  # only the main photo or its role changed: keep the extras
            kept = [PhotoRef(**{k: p[k] for k in ("path", "role", "other_color")})
                    for p in current.get("photos") or [] if not p.get("main") and p.get("path") != main]
            role = body.main_role or next((p["role"] for p in current.get("photos") or []
                                           if p.get("main") and p.get("path") == main), None)
            photos = _clean_photos(ctx, kept, main, role)
        values["image_path"] = main
        values["photos"] = photos
    data.pop("image_path", None)
    data.pop("photos", None)
    data.pop("main_role", None)
    if any(k in data for k in TAG_FIELDS):
        values.update(_clean_tags(data, {k: current.get(k) for k in TAG_FIELDS}))
        if current.get("tag_source") == "ai":
            values["tag_source"] = "user_edited"
    for k in ("name", "brand", "size_label", "memo", "is_active"):
        if k in data:
            values[k] = data[k]
    if "measurements" in data:
        values["measurements"] = body.measurements.model_dump() if body.measurements and body.measurements.values \
            else None
    if "name" in values and not (values["name"] or "").strip():
        values["name"] = tx.item_name(values.get("color", current["color"]),
                                      values.get("subcategory", current["subcategory"]))
    row = await ctx.store.update_item(item_id, values) if values else current
    gone = set(all_paths(current)) - set(all_paths(row))
    if gone:
        await ctx.storage.remove(sorted(gone))
    return item_view(row, await ctx.storage.signed_urls(all_paths(row)))


@router.delete("/items/{item_id}", status_code=204)
async def delete_item(item_id: str, ctx: Ctx = Depends(get_ctx)):
    current = await ctx.store.get_item(item_id)
    if not current:
        raise not_found("옷")
    await ctx.store.delete_item(item_id)
    if all_paths(current):
        await ctx.storage.remove(all_paths(current))
    return Response(status_code=204)
