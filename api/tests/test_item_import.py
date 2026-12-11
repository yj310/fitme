"""Shopping-link import (feedback #20): SSRF guards, page parsing, routes."""

import asyncio
import json

import httpcore
import pytest

from app.errors import ApiError
from app.routers import item_import
from app.routers.item_import import sniff_image
from app.services import safe_fetch
from app.services.product_page import decode_html, looks_blocked, parse_product_page
from app.services.safe_fetch import BlockedAddress, Fetched, PublicOnlyBackend, check_url, is_public_ip

# ───────────────────────── URL and address checks ─────────────────────────


@pytest.mark.parametrize("url", [
    "", "www.29cm.co.kr/products/1", "ftp://shop.example.com/a", "file:///etc/passwd", "javascript:alert(1)",
    "http://127.0.0.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.5/",
    "http://localhost:8000/", "http://api.localhost/", "http://printer.local/", "http://metadata.google.internal/",
    "http://intranet/", "http://user:pw@shop.example.com/", "http://shop.example.com:8080/",
    "http://shop.example.com:22/", "https://shop.example.com/\r\nHost: x", "https://" + "a" * 2100 + ".com/",
])
def test_check_url_refuses(url):
    with pytest.raises(ApiError) as e:
        check_url(url)
    assert e.value.code == "INVALID_URL"


def test_check_url_normalises():
    assert check_url(" https://www.29cm.co.kr/products/123?x=1#reviews ") == "https://www.29cm.co.kr/products/123?x=1"
    assert check_url("http://shop.example.com:443") == "http://shop.example.com:443/"
    assert check_url("https://무신사.kr/a").startswith("https://xn--")


@pytest.mark.parametrize("ip,ok", [
    ("8.8.8.8", True), ("2606:4700::1111", True), ("10.1.2.3", False), ("172.16.0.1", False),
    ("192.168.0.1", False), ("127.0.0.1", False), ("169.254.169.254", False), ("100.64.0.1", False),
    ("0.0.0.0", False), ("::1", False), ("fe80::1%eth0", False), ("fc00::1", False), ("::ffff:127.0.0.1", False),
    ("::ffff:10.0.0.1", False), ("224.0.0.1", False), ("not-an-ip", False),
])
def test_is_public_ip(ip, ok):
    assert is_public_ip(ip) is ok


def _resolver(table):
    async def resolve(host, port):
        return table.get(host, [])
    return resolve


@pytest.mark.parametrize("addrs", [["127.0.0.1"], ["8.8.8.8", "10.0.0.1"], [], ["::1"]])
def test_backend_refuses_non_public_addresses(addrs):
    backend = PublicOnlyBackend(resolver=_resolver({"shop.example.com": addrs}))
    with pytest.raises(BlockedAddress):
        asyncio.run(backend.connect_tcp("shop.example.com", 443))


def test_backend_refuses_other_ports():
    backend = PublicOnlyBackend(resolver=_resolver({"shop.example.com": ["8.8.8.8"]}))
    with pytest.raises(BlockedAddress):
        asyncio.run(backend.connect_tcp("shop.example.com", 6379))


class _MockPublic(PublicOnlyBackend):
    """Checks addresses like the real backend, then serves canned bytes instead of the network."""

    def __init__(self, table, responses):
        super().__init__(resolver=_resolver(table))
        self.connected: list[str] = []
        self._responses = list(responses)

    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        addrs = await self._resolve(host, port)
        if not addrs or not all(is_public_ip(a) for a in addrs):
            raise BlockedAddress(host)
        self.connected.append(host)
        return await httpcore.AsyncMockBackend([self._responses.pop(0)]).connect_tcp(host, port)


def _http(status: str, headers: dict, body: bytes = b"") -> bytes:
    head = "".join(f"{k}: {v}\r\n" for k, v in {**headers, "Content-Length": len(body)}.items())
    return f"HTTP/1.1 {status}\r\n{head}\r\n".encode() + body


def test_redirect_to_internal_host_is_refused():
    backend = _MockPublic({"shop.example.com": ["8.8.8.8"], "evil.example.com": ["10.0.0.5"]},
                          [_http("302 Found", {"Location": "http://evil.example.com/admin"})])
    with pytest.raises(ApiError) as e:
        asyncio.run(safe_fetch.fetch("http://shop.example.com/p/1", accept="text/html", max_bytes=1000,
                                     backend=backend))
    assert e.value.code == "INVALID_URL"
    assert backend.connected == ["shop.example.com"]


def test_redirect_to_ip_literal_is_refused():
    backend = _MockPublic({"shop.example.com": ["8.8.8.8"]},
                          [_http("301 Moved", {"Location": "http://169.254.169.254/latest/"})])
    with pytest.raises(ApiError) as e:
        asyncio.run(safe_fetch.fetch("http://shop.example.com/", accept="text/html", max_bytes=1000, backend=backend))
    assert e.value.code == "INVALID_URL"


def test_public_redirect_is_followed_and_body_read():
    backend = _MockPublic({"shop.example.com": ["8.8.8.8"], "m.shop.example.com": ["8.8.4.4"]},
                          [_http("302 Found", {"Location": "http://m.shop.example.com/p/1"}),
                           _http("200 OK", {"Content-Type": "text/html; charset=utf-8"}, "<title>상품</title>".encode())])
    r = asyncio.run(safe_fetch.fetch("http://shop.example.com/p/1", accept="text/html", max_bytes=1000,
                                     backend=backend))
    assert r.url == "http://m.shop.example.com/p/1" and r.status == 200 and r.charset == "utf-8"
    assert "상품" in r.body.decode()


def test_too_large_is_refused():
    backend = _MockPublic({"shop.example.com": ["8.8.8.8"]},
                          [_http("200 OK", {"Content-Type": "text/html"}, b"x" * 5000)])
    with pytest.raises(ApiError) as e:
        asyncio.run(safe_fetch.fetch("http://shop.example.com/", accept="text/html", max_bytes=1000, backend=backend))
    assert e.value.code == "IMPORT_TOO_LARGE"


# ───────────────────────── page parsing ─────────────────────────

PAGE = """<!doctype html><html><head><meta charset="utf-8">
<title>오버핏 셔츠 - 샵</title>
<meta property="og:title" content="og 제목">
<meta property="og:image" content="//img.shop.example.com/main.jpg">
<meta property="product:brand" content="메타브랜드">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},
 {"@type":"ProductGroup","name":"오버핏   옥스포드 셔츠","brand":{"@type":"Brand","name":"FITME LAB"},
  "image":["/img/a.jpg",{"url":"https://img.shop.example.com/b.jpg"}],
  "hasVariant":[{"@type":"Product","color":"블루","size":"M","image":"/img/blue.jpg"},
                {"@type":"Product","color":"화이트","size":"L","image":"/img/white.jpg"}]}]}</script>
<script type="application/ld+json">{broken json</script>
</head><body>
<select name="sort"><option>인기순</option><option>최신순</option></select>
<select id="option-size"><option value="">사이즈 선택</option><option>S</option><option>M</option><option>XL</option></select>
<img src="javascript:alert(1)">
</body></html>"""


def test_parse_reads_json_ld_meta_and_selects():
    p = parse_product_page(PAGE, "https://shop.example.com/p/1")
    assert p["title"] == "오버핏 옥스포드 셔츠"
    assert p["brand"] == "FITME LAB"
    assert p["host"] == "shop.example.com"
    assert p["images"] == ["https://shop.example.com/img/a.jpg", "https://img.shop.example.com/b.jpg",
                           "https://img.shop.example.com/main.jpg"]
    assert p["variants"] == [{"label": "블루 / M", "image": "https://shop.example.com/img/blue.jpg"},
                             {"label": "화이트 / L", "image": "https://shop.example.com/img/white.jpg"}]
    groups = {g["name"]: g["values"] for g in p["option_groups"]}
    assert groups["사이즈"] == ["S", "M", "L", "XL"]  # select + variant sizes, small to large
    assert groups["색상"] == ["블루", "화이트"]
    assert "인기순" not in json.dumps(p, ensure_ascii=False)


def test_parse_falls_back_to_og_and_drops_bad_urls():
    html = ('<meta property="og:title" content="니트"><meta property="og:image" content="javascript:alert(1)">'
            '<meta property="og:image" content="https://cdn.example.com/k.webp">')
    p = parse_product_page(html, "https://shop.example.com/k")
    assert p["title"] == "니트" and p["images"] == ["https://cdn.example.com/k.webp"]
    assert p["variants"] == [] and p["option_groups"] == []


def test_decode_euc_kr_page():
    body = '<meta charset="euc-kr"><title>반팔 티셔츠</title>'.encode("cp949")
    assert "반팔 티셔츠" in decode_html(body, None)
    assert "반팔" in decode_html("반팔".encode("cp949"), "ks_c_5601-1987")


@pytest.mark.parametrize("status,html,blocked", [
    (403, "", True), (429, "", True), (200, "<title>Just a moment...</title>", True),
    (200, "<title>Attention Required! | Cloudflare</title>", True), (200, "<title>셔츠</title>", False),
    (404, "", False),
])
def test_looks_blocked(status, html, blocked):
    assert looks_blocked(status, html) is blocked


def test_sniff_image():
    assert sniff_image(b"\xff\xd8\xff\xe0rest") == "image/jpeg"
    assert sniff_image(b"\x89PNG\r\n\x1a\n...") == "image/png"
    assert sniff_image(b"RIFF\x00\x00\x00\x00WEBPVP8 ") == "image/webp"
    assert sniff_image(b"\x00\x00\x00\x1cftypavif") == "image/avif"
    assert sniff_image(b"<svg onload=alert(1)>") is None
    assert sniff_image(b"<html>") is None


# ───────────────────────── routes ─────────────────────────


def _fake_fetch(result):
    async def fake(url, **kw):
        safe_fetch.check_url(url)
        if isinstance(result, Exception):
            raise result
        return result
    return fake


def test_page_route_refuses_internal_url(h):
    r = h.client.post("/api/v1/items/import/page", json={"url": "http://169.254.169.254/latest/meta-data/"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_URL"


def test_page_route_returns_product(h, monkeypatch):
    monkeypatch.setattr(item_import.safe_fetch, "fetch", _fake_fetch(
        Fetched("https://shop.example.com/p/1", 200, "text/html; charset=utf-8", PAGE.encode())))
    r = h.client.post("/api/v1/items/import/page", json={"url": "https://shop.example.com/p/1"})
    assert r.status_code == 200, r.text
    assert r.json()["brand"] == "FITME LAB" and len(r.json()["variants"]) == 2


def test_page_route_reports_blocked_site(h, monkeypatch):
    monkeypatch.setattr(item_import.safe_fetch, "fetch", _fake_fetch(
        Fetched("https://www.musinsa.com/products/1", 403, "text/html", b"<title>Attention Required!</title>")))
    r = h.client.post("/api/v1/items/import/page", json={"url": "https://www.musinsa.com/products/1"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "IMPORT_BLOCKED"
    assert "FITME에 담기" in r.json()["error"]["message"]


def test_page_route_without_photos(h, monkeypatch):
    monkeypatch.setattr(item_import.safe_fetch, "fetch", _fake_fetch(
        Fetched("https://zigzag.kr/p/1", 200, "text/html", b"<html><div id=root></div></html>")))
    r = h.client.post("/api/v1/items/import/page", json={"url": "https://zigzag.kr/p/1"})
    assert r.json()["error"]["code"] == "IMPORT_NOTHING"


def test_image_route_checks_bytes(h, monkeypatch):
    monkeypatch.setattr(item_import.safe_fetch, "fetch", _fake_fetch(
        Fetched("https://img.example.com/a.jpg", 200, "image/jpeg", b"\xff\xd8\xff\xe0data")))
    r = h.client.post("/api/v1/items/import/image", json={"url": "https://img.example.com/a.jpg"})
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
    assert r.headers["x-content-type-options"] == "nosniff" and r.content.startswith(b"\xff\xd8")

    monkeypatch.setattr(item_import.safe_fetch, "fetch", _fake_fetch(
        Fetched("https://img.example.com/a.svg", 200, "image/jpeg", b"<svg onload=alert(1)>")))
    r = h.client.post("/api/v1/items/import/image", json={"url": "https://img.example.com/a.svg"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "IMPORT_NOT_IMAGE"


def test_parse_reads_embedded_next_data_options():
    data = {"props": {"pageProps": {"dehydratedState": {"queries": [{"state": {"data": {"data": {
        "basic": [
            {"no": 1, "type": "basic", "name": "컬러", "optionValues": [
                {"no": 11, "optionNo": 1, "name": "블랙", "imageUrl": "/images/goods_img/1/black.jpg"},
                {"no": 12, "optionNo": 1, "name": "아이보리", "imageUrl": ""},
                {"no": 13, "optionNo": 1, "name": "단종", "isDeleted": True}]},
            {"no": 2, "type": "basic", "name": "사이즈", "optionValues": [
                {"no": 21, "optionNo": 2, "name": "M"}, {"no": 22, "optionNo": 2, "name": "L"}]}],
        "optionItems": [{"no": 99, "optionValues": [{"no": 11, "optionNo": 1, "name": "블랙"}]}],
        "goodsImages": [{"imageUrl": "/images/prd_img/1/detail.jpg"}],
    }}}}]}}}}
    html = ('<meta property="og:title" content="니트"><meta property="og:image" content="https://cdn.example.com/k.jpg">'
            f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(data, ensure_ascii=False)}</script>')
    p = parse_product_page(html, "https://www.musinsa.com/products/1")
    groups = {g["name"]: g["values"] for g in p["option_groups"]}
    assert groups == {"색상": ["블랙", "아이보리"], "사이즈": ["M", "L"]}
    assert p["variants"] == [{"label": "블랙", "image": "https://image.msscdn.net/images/goods_img/1/black.jpg"}]
    assert p["images"] == ["https://cdn.example.com/k.jpg", "https://image.msscdn.net/images/prd_img/1/detail.jpg"]


def test_parse_reads_streamed_option_pairs():
    chunk = ('{\\"optionId\\":1,\\"optionName\\":\\"[COLOR]BLACK\\",\\"optionItemName\\":\\"COLOR\\",'
             '\\"optionItemValue\\":\\"BLACK\\"}\\n{\\"optionItemName\\":\\"COLOR\\",\\"optionItemValue\\":\\"CHARCOAL\\"}')
    html = ('<meta property="og:image" content="https://cdn.example.com/s.jpg">'
            f'<script>self.__next_f.push([1,"{chunk}"])</script>')
    p = parse_product_page(html, "https://www.29cm.co.kr/products/1")
    assert p["option_groups"] == [{"name": "색상", "values": ["BLACK", "CHARCOAL"]}]


def test_combined_colour_size_options_are_split_and_sizes_sorted():
    pairs = "".join(
        f'{{\\"optionItemName\\":\\"COLOR:SIZE\\",\\"optionItemValue\\":\\"{v}\\"}}'
        for v in ("블랙:M", "블랙:S", "네이비:S", "네이비:M"))
    sizes = "".join(f'{{\\"optionItemName\\":\\"SIZE\\",\\"optionItemValue\\":\\"{v}\\"}}' for v in ("240", "230", "225"))
    html = '<meta property="og:image" content="https://cdn.example.com/c.jpg"><script>' + pairs + "</script>"
    p = parse_product_page(html, "https://www.29cm.co.kr/products/1")
    groups = {g["name"]: g["values"] for g in p["option_groups"]}
    assert groups == {"색상": ["블랙", "네이비"], "사이즈": ["S", "M"]}
    html2 = '<meta property="og:image" content="https://cdn.example.com/s.jpg"><script>' + sizes + "</script>"
    assert parse_product_page(html2, "https://www.29cm.co.kr/products/2")["option_groups"] == [
        {"name": "사이즈", "values": ["225", "230", "240"]}]


def test_size_table_with_label_column():
    from app.services.product_page import parse_product_page
    html = ("<html><head><title>t</title><meta property='og:image' content='https://x/a.jpg'></head><body>"
            "<table><tr><th>상품명</th><th>가격</th></tr><tr><td>a</td><td>1</td></tr></table>"
            "<table><tr><th>cm</th><th>1 총장</th><th>2 허리단면</th></tr>"
            "<tr><td>OS</td><td>73</td><td>34</td></tr></table></body></html>")
    t = parse_product_page(html, "https://shop.example/p/1")["size_table"]
    assert t == {"unit": "cm", "columns": ["총장", "허리단면"], "rows": [{"size": "OS", "values": [73.0, 34.0]}]}


def test_size_table_with_labels_beside_it():
    from app.services.product_page import parse_size_table
    rows = [["1 총장", "2 가슴단면"], ["사이즈를 직접 입력해주세요"], ["74", "60"], ["76", "-"]]
    t = parse_size_table(rows, ["cm", "내 사이즈", "S", "M"])
    assert [r["size"] for r in t["rows"]] == ["S", "M"] and t["rows"][1]["values"] == [76.0, None]
    assert parse_size_table([["색상", "재고"], ["블랙", "3"]]) is None


def test_item_keeps_its_measurements(h):
    asyncio.run(h.seed())
    path = None
    body = {"name": "실측 니트", "category": "top", "subcategory": "knit", "color": "navy",
            "measurements": {"size": "M", "values": {"총장": 76, "가슴단면": 62.5, "이상한 값": 9999}},
            "source_url": "https://www.musinsa.com/products/3065104"}
    if path:
        body["image_path"] = path
    r = h.client.post("/api/v1/items", json=body)
    assert r.status_code == 200, r.text
    m = r.json()["measurements"]
    assert m == {"size": "M", "unit": "cm", "values": {"총장": 76.0, "가슴단면": 62.5}}
    assert r.json()["source_url"] == "https://www.musinsa.com/products/3065104"
    bad = {**body, "source_url": "javascript:alert(1)"}
    assert h.client.post("/api/v1/items", json=bad).status_code == 422
    iid = r.json()["id"]
    r = h.client.patch(f"/api/v1/items/{iid}", json={"measurements": None})
    assert r.json()["measurements"] is None
