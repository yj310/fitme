"""/items/import — add clothes from a shopping link (feedback #20).

POST /items/import/page   {url}            → name, brand, photos and options read from the page
POST /items/import/image  {url, referer?}  → the chosen photo's bytes, so the browser can resize it and
                                              send it through the normal upload + AI tagging flow
Both go through app.services.safe_fetch (public addresses only). Sites that block servers
(무신사, 쿠팡 …) answer IMPORT_BLOCKED; the web then offers the 'FITME에 담기' bookmarklet, which
reads the page in the user's own browser. Logs carry the host only, never the full URL.
"""

from __future__ import annotations

import logging
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field

from app.deps import Ctx, get_ctx
from app.errors import ApiError
from app.services import safe_fetch
from app.services.product_page import decode_html, looks_blocked, parse_product_page

router = APIRouter(tags=["items"])
log = logging.getLogger("fitme.import")

MAX_PAGE_BYTES = 4 * 1024 * 1024
MAX_IMAGE_BYTES = 8 * 1024 * 1024
BLOCKED_MESSAGE = ("이 쇼핑몰은 다른 서버가 페이지를 읽지 못하게 막아 두었어요. "
                   "상품 페이지에서 'FITME에 담기' 버튼을 눌러 가져와 주세요.")


class PageReq(BaseModel):
    url: str = Field(..., max_length=2048)


class ImageReq(BaseModel):
    url: str = Field(..., max_length=2048)
    referer: str | None = Field(None, max_length=2048)


def _host(url: str) -> str:
    return urlsplit(url).hostname or "?"


@router.post("/items/import/page")
async def import_page(body: PageReq, ctx: Ctx = Depends(get_ctx)):
    r = await safe_fetch.fetch(body.url, accept="text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
                               max_bytes=MAX_PAGE_BYTES)
    html = decode_html(r.body, r.charset) if r.mime in ("text/html", "application/xhtml+xml", "") else ""
    if looks_blocked(r.status, html):
        log.info("import page blocked by %s (%s)", _host(r.url), r.status)
        raise ApiError("IMPORT_BLOCKED", BLOCKED_MESSAGE, 422)
    if r.status == 404 or r.status == 410:
        raise ApiError("IMPORT_NOT_FOUND", "상품 페이지를 찾지 못했어요. 주소를 확인해 주세요.", 422)
    if r.status >= 400:
        raise ApiError("IMPORT_UNREACHABLE", "쇼핑몰이 페이지를 보여 주지 않았어요. 잠시 후 다시 해 주세요.", 502)
    if not html:
        raise ApiError("IMPORT_NOT_PRODUCT", "상품 페이지 주소가 아니에요. 쇼핑몰의 상품 페이지 주소를 넣어 주세요.", 422)
    page = parse_product_page(html, r.url)
    if not page["images"] and not any(v["image"] for v in page["variants"]):
        log.info("import page had no photos: %s", _host(r.url))
        raise ApiError("IMPORT_NOTHING", "이 페이지에서 상품 사진을 찾지 못했어요. "
                       "상품 페이지에서 'FITME에 담기' 버튼을 눌러 가져와 주세요.", 422)
    log.info("import page ok: %s (%d photos)", _host(r.url), len(page["images"]))
    return page


_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}


def sniff_image(data: bytes) -> str | None:
    """Trust the bytes, not the Content-Type header. SVG is never accepted (it can carry script)."""
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[4:8] == b"ftyp" and data[8:12] in (b"avif", b"avis"):
        return "image/avif"
    return None


@router.post("/items/import/image")
async def import_image(body: ImageReq, ctx: Ctx = Depends(get_ctx)):
    r = await safe_fetch.fetch(body.url, accept="image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8",
                               max_bytes=MAX_IMAGE_BYTES, referer=body.referer)
    if r.status in (401, 403, 429):
        log.info("import image blocked by %s (%s)", _host(r.url), r.status)
        raise ApiError("IMPORT_BLOCKED", "쇼핑몰이 사진을 내려받지 못하게 막아 두었어요. "
                       "사진을 저장해서 직접 올려 주세요.", 422)
    if r.status >= 400:
        raise ApiError("IMPORT_UNREACHABLE", "사진을 가져오지 못했어요. 다른 사진을 골라 주세요.", 502)
    kind = sniff_image(r.body)
    if kind not in _IMAGE_TYPES:
        raise ApiError("IMPORT_NOT_IMAGE", "사진 파일이 아니에요. 다른 사진을 골라 주세요.", 422)
    return Response(content=r.body, media_type=kind,
                    headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                             "Content-Disposition": "inline; filename=import"})
