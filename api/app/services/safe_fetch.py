"""Fetch a page or a picture from a URL a user typed — without letting it reach our own network (SSRF).

Used only by the shopping-link import (feedback #20). The guards:
- the URL: http/https on port 80/443, a host name (no IP literal, no user:pass@, no localhost/.local/.internal);
- the connection: the host is resolved when the socket opens and EVERY address must be public
  (`is_global`), and we connect to that checked address — so DNS rebinding and redirects to an
  internal host are refused at the same point. TLS still verifies the certificate for the host name;
- redirects are followed by hand, at most 4, each re-checked;
- time and size limits, and no proxies from the environment (httpcore is used directly).
We never try to get past a site's bot protection: a 403/429 or a challenge page is reported as
IMPORT_BLOCKED and the user is pointed to the 'FITME에 담기' button instead.
"""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import socket
import ssl
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpcore

from app.errors import ApiError

log = logging.getLogger("fitme.import")

ALLOWED_PORTS = {80, 443}
MAX_REDIRECTS = 4
MAX_URL_LEN = 2048
# An honest name: we behave like a link preview, one page per user request.
USER_AGENT = "Mozilla/5.0 (compatible; FITME-link-preview/1.0)"
_BLOCKED_SUFFIXES = (".localhost", ".local", ".internal", ".lan", ".home", ".corp", ".intranet")


class BlockedAddress(Exception):
    """The host resolves to a non-public address (or none)."""


def invalid_url(msg: str = "쇼핑몰 상품 페이지 주소(https://…)를 넣어 주세요.") -> ApiError:
    return ApiError("INVALID_URL", msg, 400)


def is_public_ip(ip: str) -> bool:
    try:
        a = ipaddress.ip_address(ip.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped:
        a = a.ipv4_mapped
    return a.is_global and not a.is_multicast


def check_url(raw: str) -> str:
    """Return a normalised http(s) URL, or raise INVALID_URL. Does no network I/O."""
    raw = (raw or "").strip()
    if not raw or len(raw) > MAX_URL_LEN or any(c in raw for c in "\r\n\t\\"):
        raise invalid_url()
    try:
        parts = urlsplit(raw)
        port = parts.port
    except ValueError as e:
        raise invalid_url() from e
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise invalid_url()
    if parts.username is not None or parts.password is not None:
        raise invalid_url()
    host = parts.hostname.rstrip(".").lower()
    try:
        ipaddress.ip_address(host)
        raise invalid_url("IP 주소가 아닌 쇼핑몰 주소를 넣어 주세요.")
    except ValueError:
        pass
    if host == "localhost" or host.endswith(_BLOCKED_SUFFIXES) or "." not in host:
        raise invalid_url()
    try:
        ascii_host = host.encode("idna").decode("ascii")
    except UnicodeError as e:
        raise invalid_url() from e
    if port is not None and port not in ALLOWED_PORTS:
        raise invalid_url("이 주소는 열 수 없어요.")
    netloc = ascii_host if port is None else f"{ascii_host}:{port}"
    return urlunsplit((parts.scheme, netloc, parts.path or "/", parts.query, ""))


class PublicOnlyBackend(httpcore.AsyncNetworkBackend):
    """Resolves the host itself and connects only to a public address."""

    def __init__(self, resolver=None):
        self._inner = httpcore.AnyIOBackend()
        self._resolve = resolver or _resolve

    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        if port not in ALLOWED_PORTS:
            raise BlockedAddress(host)
        addrs = await self._resolve(host, port)
        if not addrs or not all(is_public_ip(a) for a in addrs):
            raise BlockedAddress(host)
        return await self._inner.connect_tcp(addrs[0], port, timeout=timeout, local_address=local_address,
                                             socket_options=socket_options)

    async def connect_unix_socket(self, path, timeout=None, socket_options=None):  # pragma: no cover
        raise BlockedAddress(path)

    async def sleep(self, seconds):  # pragma: no cover
        await self._inner.sleep(seconds)


async def _resolve(host: str, port: int) -> list[str]:
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError:
        return []
    return list(dict.fromkeys(i[4][0] for i in infos))


@dataclass
class Fetched:
    url: str
    status: int
    content_type: str
    body: bytes

    @property
    def mime(self) -> str:
        return self.content_type.split(";", 1)[0].strip().lower()

    @property
    def charset(self) -> str | None:
        for part in self.content_type.split(";")[1:]:
            k, _, v = part.partition("=")
            if k.strip().lower() == "charset" and v.strip():
                return v.strip().strip('"').lower()
        return None


async def fetch(url: str, *, accept: str, max_bytes: int, referer: str | None = None, timeout: float = 12.0,
                backend: httpcore.AsyncNetworkBackend | None = None) -> Fetched:
    """GET `url` with the guards above. Raises ApiError with a user-facing message."""
    url = check_url(url)
    try:
        return await asyncio.wait_for(_fetch(url, accept, max_bytes, referer, backend), timeout)
    except TimeoutError as e:
        raise ApiError("IMPORT_UNREACHABLE", "쇼핑몰이 제때 응답하지 않았어요. 잠시 후 다시 해 주세요.", 502) from e


async def _fetch(url, accept, max_bytes, referer, backend) -> Fetched:
    headers = [(b"User-Agent", USER_AGENT.encode()), (b"Accept", accept.encode()),
               (b"Accept-Language", b"ko-KR,ko;q=0.9,en;q=0.5"), (b"Accept-Encoding", b"identity")]
    if referer:
        try:
            headers.append((b"Referer", check_url(referer).encode()))
        except ApiError:
            pass
    timeouts = {"connect": 5.0, "read": 8.0, "write": 5.0, "pool": 5.0}
    async with httpcore.AsyncConnectionPool(network_backend=backend or PublicOnlyBackend(), retries=0,
                                            max_connections=2) as pool:
        for _ in range(MAX_REDIRECTS + 1):
            try:
                async with pool.stream("GET", url, headers=headers, extensions={"timeout": timeouts}) as r:
                    resp_headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in r.headers}
                    if r.status in (301, 302, 303, 307, 308) and resp_headers.get("location"):
                        url = check_url(urljoin(url, resp_headers["location"]))
                        continue
                    body = bytearray()
                    async for chunk in r.aiter_stream():
                        body += chunk
                        if len(body) > max_bytes:
                            raise ApiError("IMPORT_TOO_LARGE", "페이지나 사진이 너무 커서 가져오지 못했어요.", 413)
                    return Fetched(url, r.status, resp_headers.get("content-type", ""), bytes(body))
            except BlockedAddress as e:
                log.warning("import refused a non-public address")
                raise invalid_url("이 주소는 열 수 없어요.") from e
            except httpcore.TimeoutException as e:
                raise ApiError("IMPORT_UNREACHABLE", "쇼핑몰이 제때 응답하지 않았어요. 잠시 후 다시 해 주세요.", 502) from e
            except (httpcore.NetworkError, httpcore.ProtocolError, httpcore.UnsupportedProtocol, ssl.SSLError) as e:
                raise ApiError("IMPORT_UNREACHABLE", "쇼핑몰에 연결하지 못했어요. 주소를 확인해 주세요.", 502) from e
    raise ApiError("IMPORT_UNREACHABLE", "다른 주소로 너무 여러 번 넘어가서 멈췄어요.", 502)
