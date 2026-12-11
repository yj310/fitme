"""Read a shopping product page: name, brand, photos and options (feedback #20).

Sources, best first: JSON-LD Product/ProductGroup (schema.org, incl. hasVariant), Open Graph /
product meta tags, <select> option lists whose name looks like 색상/사이즈/옵션, and option data that
shops embed for their own page script: Next.js `__NEXT_DATA__` objects with `name` + `optionValues`
(무신사) and `"optionItemName":…,"optionItemValue":…` pairs in the streamed page data (29CM).
Everything returned is plain text or absolute http(s) image URLs, trimmed and capped — the web
renders it as text, never as HTML.
"""

from __future__ import annotations

import json
import re
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

MAX_IMAGES = 16
MAX_GROUPS = 4
MAX_VALUES = 40

_OPTION_HINT = re.compile(r"opt|colou?r|size|색|컬러|사이즈|옵션", re.I)
_SIZE_HINT = re.compile(r"size|사이즈", re.I)
_COLOR_HINT = re.compile(r"colou?r|색|컬러", re.I)
_PLACEHOLDER = re.compile(r"^(-+|=+|\*+|선택.*|.*선택(하세요|해\s*주세요|해주세요)?\W*|select.*|choose.*|옵션|사이즈|색상)$", re.I)
_CHALLENGE = re.compile(r"just a moment|attention required|access denied|are you a robot|보안 문자|접근이 차단", re.I)


def _clip(s, n: int) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip()[:n]


class _Collector(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, list[str]] = {}
        self.ld: list[str] = []
        self.title = ""
        self.selects: list[dict] = []
        self._in_ld = self._in_title = False
        self._buf: list[str] = []
        self._select: dict | None = None
        self._option: list[str] | None = None
        self.tables: list[list[list[str]]] = []
        self._cell: list[str] | None = None

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            key = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
            if key and a.get("content"):
                self.meta.setdefault(key, []).append(a["content"])
        elif tag == "script" and a.get("type", "").lower() == "application/ld+json":
            self._in_ld, self._buf = True, []
        elif tag == "title":
            self._in_title, self._buf = True, []
        elif tag == "select":
            hint = " ".join(a.get(k, "") for k in ("name", "id", "aria-label", "title", "class"))
            self._select = {"hint": hint, "values": []}
        elif tag == "option" and self._select is not None:
            self._option = []
        elif tag == "table" and len(self.tables) < 30:
            self.tables.append([])
        elif tag == "tr" and self.tables:
            self.tables[-1].append([])
        elif tag in ("td", "th") and self.tables and self.tables[-1]:
            self._cell = []

    def handle_endtag(self, tag):
        if tag == "script" and self._in_ld:
            self._in_ld = False
            self.ld.append("".join(self._buf))
        elif tag == "title" and self._in_title:
            self._in_title = False
            self.title = self.title or "".join(self._buf)
        elif tag == "option" and self._option is not None and self._select is not None:
            self._select["values"].append("".join(self._option))
            self._option = None
        elif tag == "select" and self._select is not None:
            self.selects.append(self._select)
            self._select = None
        elif tag in ("td", "th") and self._cell is not None:
            self.tables[-1][-1].append(_clip("".join(self._cell), 40))
            self._cell = None

    def handle_data(self, data):
        if self._in_ld or self._in_title:
            self._buf.append(data)
        elif self._option is not None:
            self._option.append(data)
        if self._cell is not None:
            self._cell.append(" " + data)


_MEASURE = re.compile(r"총장|기장|어깨|가슴|소매|허리|엉덩이|힙|허벅지|밑위|밑단|단면|암홀|둘레|길이|너비|발볼|굽")
_NUM = re.compile(r"-?\d+(?:\.\d+)?")
MAX_SIZE_COLS = 12
MAX_SIZE_ROWS = 15


def _num(cell: str) -> float | None:
    m = _NUM.search(cell.replace(",", "."))
    if not m or cell.strip() in ("-", "—"):
        return None
    v = float(m.group())
    return v if 0 < v <= 500 else None


def parse_size_table(rows: list[list[str]], labels: list[str] | None = None) -> dict | None:
    """A shop's 실측 사이즈 table → {"unit": "cm", "columns": [...], "rows": [{"size", "values"}]}.

    The header row names at least two measurements (총장, 가슴단면 …; a leading "1 " index is dropped).
    Each size row starts with its label, or the labels come from beside the table (무신사 keeps
    "S / M / L" in a separate column next to the table)."""
    for i, head in enumerate(rows):
        names = [re.sub(r"^\d+\s*", "", c).strip() for c in head]
        if sum(bool(_MEASURE.search(n)) for n in names) < 2:
            continue
        has_label_col = bool(names) and not _MEASURE.search(names[0])
        cols = (names[1:] if has_label_col else names)[:MAX_SIZE_COLS]
        out_rows: list[dict] = []
        spare = list(labels or [])
        data = [r for r in rows[i + 1:] if r]
        value_rows = [r for r in data if sum(_num(c) is not None for c in r) >= 1 and len(r) >= len(cols)]
        if not has_label_col and spare:
            spare = spare[-len(value_rows):] if len(spare) >= len(value_rows) else []
        for k, r in enumerate(value_rows[:MAX_SIZE_ROWS]):
            if has_label_col:
                size, cells = r[0], r[1:]
            else:
                size, cells = (spare[k] if k < len(spare) else ""), r
            size = _clip(size, 20)
            if not size or _num(size) is not None and len(cells) < len(cols):
                continue
            out_rows.append({"size": size, "values": [_num(c) for c in cells[:len(cols)]]})
        if cols and out_rows:
            return {"unit": "cm", "columns": [_clip(c, 20) for c in cols], "rows": out_rows}
    return None


def _types(node: dict) -> set[str]:
    t = node.get("@type")
    return {str(x).lower() for x in (t if isinstance(t, list) else [t]) if x}


def _walk(data):
    if isinstance(data, list):
        for x in data:
            yield from _walk(x)
    elif isinstance(data, dict):
        yield data
        if "@graph" in data:
            yield from _walk(data["@graph"])


def _image_urls(v) -> list[str]:
    if isinstance(v, str):
        return [v]
    if isinstance(v, dict):
        return _image_urls(v.get("url") or v.get("contentUrl"))
    if isinstance(v, list):
        return [u for x in v for u in _image_urls(x)]
    return []


def _brand(v) -> str:
    if isinstance(v, dict):
        return v.get("name") or ""
    if isinstance(v, list) and v:
        return _brand(v[0])
    return v if isinstance(v, str) else ""


_NEXT_DATA = re.compile(r'<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)</script>', re.S)
_ITEM_PAIR = re.compile(r'"optionItemName":"([^"\\]{1,30})","optionItemValue":"([^"\\]{1,40})"')


def split_option(name: str, value: str) -> list[tuple[str, str]]:
    """'COLOR:SIZE' + '블랙:S' → [('색상', '블랙'), ('사이즈', 'S')]; a plain pair stays one."""
    for sep in (":", "/"):
        names, values = name.split(sep), value.split(sep)
        if len(names) > 1 and len(names) == len(values):
            return [(_group_name(n), v.strip()) for n, v in zip(names, values, strict=True) if v.strip()]
    return [(_group_name(name), value)]


_SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL"]


def sort_sizes(values: list[str]) -> list[str]:
    """Shops list sizes in stock order (230, 240, 220 …); show them small to large when we can tell."""
    if values and all(re.fullmatch(r"\d+(\.\d+)?", v) for v in values):
        return sorted(values, key=float)
    upper = [v.upper() for v in values]
    if values and all(u in _SIZE_ORDER for u in upper):
        return [v for _, v in sorted(zip(upper, values, strict=True), key=lambda x: _SIZE_ORDER.index(x[0]))]
    return values


def _group_name(raw: str) -> str:
    return "사이즈" if _SIZE_HINT.search(raw) else "색상" if _COLOR_HINT.search(raw) else "옵션"


def _embedded_options(html: str, page_url: str) -> tuple[list[tuple[str, str]], list[dict], list[str]]:
    """(group, value) pairs, photo variants and extra photos from data the shop embeds for its own scripts."""
    pairs: list[tuple[str, str]] = []
    variants: list[dict] = []
    photos: list[str] = []
    m = _NEXT_DATA.search(html)
    if m:
        try:
            data = json.loads(m.group(1))
        except ValueError:
            data = None
        stack, seen = [data], 0
        while stack and seen < 200_000:
            node = stack.pop()
            seen += 1
            if isinstance(node, dict):
                vals = node.get("optionValues")
                if isinstance(node.get("name"), str) and isinstance(vals, list) and "optionNo" not in node:
                    group = _group_name(node["name"])
                    for v in vals:
                        if isinstance(v, dict) and isinstance(v.get("name"), str) and not v.get("isDeleted"):
                            pairs.append((group, v["name"]))
                            if isinstance(v.get("imageUrl"), str) and v["imageUrl"]:
                                variants.append({"label": v["name"], "color": "", "size": "",
                                                 "image": _shop_image(v["imageUrl"], page_url)})
                for g in node.get("goodsImages") or [] if isinstance(node.get("goodsImages"), list) else []:
                    if isinstance(g, dict) and isinstance(g.get("imageUrl"), str):
                        photos.append(_shop_image(g["imageUrl"], page_url))
                stack.extend(node.values())
            elif isinstance(node, list):
                stack.extend(node)
    for name, value in _ITEM_PAIR.findall(html.replace('\\"', '"')):
        pairs += split_option(name, value)
    return pairs, variants, photos


def _shop_image(url: str, page_url: str) -> str:
    # 무신사 keeps photos on its image host and embeds them as "/images/…" paths.
    host = urlsplit(page_url).hostname or ""
    if url.startswith("/images/") and (host == "musinsa.com" or host.endswith(".musinsa.com")):
        return "https://image.msscdn.net" + url
    return url


def looks_blocked(status: int, html: str) -> bool:
    if status in (401, 403, 429, 503):
        return True
    m = re.search(r"<title[^>]*>(.*?)</title>", html[:20000], re.I | re.S)
    return bool(m and _CHALLENGE.search(m.group(1)))


def decode_html(body: bytes, charset: str | None) -> str:
    if not charset:
        m = re.search(rb"<meta[^>]+charset=[\"']?([\w-]+)", body[:4096], re.I)
        charset = m.group(1).decode("ascii", "ignore").lower() if m else "utf-8"
    if charset in ("euc-kr", "ks_c_5601-1987", "ksc5601"):
        charset = "cp949"
    try:
        return body.decode(charset, errors="replace")
    except LookupError:
        return body.decode("utf-8", errors="replace")


def parse_product_page(html: str, page_url: str) -> dict:
    c = _Collector()
    try:
        c.feed(html)
        c.close()
    except Exception:  # noqa: BLE001 — a broken page still gives us whatever was read so far
        pass

    def meta(*keys: str) -> str:
        for k in keys:
            for v in c.meta.get(k, []):
                if v.strip():
                    return v
        return ""

    images: list[str] = []
    variants: list[dict] = []
    title = brand = ""

    for raw in c.ld:
        try:
            data = json.loads(raw.strip())
        except (ValueError, TypeError):
            continue
        for node in _walk(data):
            types = _types(node)
            if not types & {"product", "productgroup"}:
                continue
            title = title or node.get("name") or ""
            brand = brand or _brand(node.get("brand"))
            images += _image_urls(node.get("image"))
            for v in node.get("hasVariant") or []:
                if not isinstance(v, dict):
                    continue
                label = " / ".join(str(x) for x in (v.get("color"), v.get("size")) if x) or v.get("name") or ""
                imgs = _image_urls(v.get("image"))
                variants.append({"label": label, "color": v.get("color") or "", "size": v.get("size") or "",
                                 "image": imgs[0] if imgs else ""})

    title = title or meta("og:title", "twitter:title") or c.title
    brand = brand or meta("product:brand", "og:brand", "brand")
    images += [*c.meta.get("og:image", []), *c.meta.get("og:image:url", []), *c.meta.get("og:image:secure_url", []),
               *c.meta.get("twitter:image", [])]

    groups: dict[str, list[str]] = {}
    for s in c.selects:
        if not _OPTION_HINT.search(s["hint"]):
            continue
        name = "사이즈" if _SIZE_HINT.search(s["hint"]) else "색상" if _COLOR_HINT.search(s["hint"]) else "옵션"
        vals = [_clip(v, 40) for v in s["values"]]
        vals = [v for v in vals if v and not _PLACEHOLDER.match(v)]
        if vals:
            groups.setdefault(name, [])
            groups[name] += [v for v in vals if v not in groups[name]]
    embedded_pairs, embedded_variants, embedded_photos = _embedded_options(html, page_url)
    variants += embedded_variants
    images += embedded_photos
    for name, value in embedded_pairs:
        value = _clip(value, 40)
        if value:
            groups.setdefault(name, [])
            if value not in groups[name]:
                groups[name].append(value)
    # Variants from JSON-LD also give the colour and size choices.
    for key, name in (("color", "색상"), ("size", "사이즈")):
        vals = [_clip(v[key], 40) for v in variants if v[key]]
        if vals:
            groups.setdefault(name, [])
            groups[name] += [v for v in dict.fromkeys(vals) if v not in groups[name]]

    size_table = next((t for t in (parse_size_table(tb) for tb in c.tables) if t), None)
    return {
        "size_table": size_table,
        "url": page_url,
        "host": urlsplit(page_url).hostname or "",
        "title": _clip(title, 200),
        "brand": _clip(brand, 40),
        "images": _clean_images(images, page_url),
        "variants": [
            {"label": _clip(v["label"], 60), "image": (_clean_images([v["image"]], page_url) or [""])[0]}
            for v in variants[:MAX_VALUES] if v["label"]
        ],
        "option_groups": [{"name": n, "values": (sort_sizes(v) if n == "사이즈" else v)[:MAX_VALUES]}
                          for n, v in list(groups.items())[:MAX_GROUPS]],
    }


def _clean_images(urls: list[str], base: str) -> list[str]:
    out: list[str] = []
    for u in urls:
        if not isinstance(u, str) or not u.strip():
            continue
        absu = urljoin(base, u.strip())
        if absu.startswith("//"):
            absu = "https:" + absu
        if urlsplit(absu).scheme in ("http", "https") and len(absu) <= 2048 and absu not in out:
            out.append(absu)
    return out[:MAX_IMAGES]
