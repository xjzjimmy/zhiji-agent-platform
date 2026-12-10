"""Restrict Console file imports to approved origins over the SSRF proxy."""

import ipaddress
import re
from contextlib import closing
from typing import Literal

import httpx

from configs import dify_config
from core.helper import ssrf_proxy

_DNS_NAME = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*")
_MAX_REDIRECTS = 5


class UnapprovedImportDestinationError(ValueError):
    """The import destination is unapproved or resolves to a protected address."""


def normalize_origin(value: str) -> str:
    """Return the exact origin for an HTTP(S) origin setting, or raise ValueError."""
    value = value.strip()
    if len(value) > 350 or any(character in value for character in "\\?#@"):
        raise ValueError("Enter an HTTP(S) origin without a path, query, or fragment.")
    try:
        url = httpx.URL(value)
    except httpx.InvalidURL as error:
        raise ValueError("Enter a valid HTTP(S) origin.") from error
    if url.raw_path != b"/":
        raise ValueError("Enter an HTTP(S) origin without a path.")
    return _origin(url)


def _origin(url: httpx.URL) -> str:
    """Validate the authority and return its canonical scheme, host, and port."""
    host = url.raw_host.decode("ascii")
    if url.scheme not in {"http", "https"} or not host or "%" in host or url.userinfo or url.port == 0:
        raise ValueError("Enter an HTTP(S) origin without credentials.")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        if not _DNS_NAME.fullmatch(host) or host == "localhost" or host.endswith(".localhost"):
            raise ValueError("Enter a hostname or a routable IP address.") from None
    else:
        if _blocked_address(address):
            raise ValueError("Enter a routable IP address.")
        url = url.copy_with(host=str(address))
    return f"{url.scheme}://{url.netloc.decode('ascii')}"


def _blocked_address(address: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """Block local control and metadata addresses even when their origin is listed."""
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    return (
        address.is_loopback
        or address.is_link_local
        or address.is_unspecified
        or address.is_multicast
        or address.is_reserved
        or address == ipaddress.IPv4Address("168.63.129.16")
    )


def matches_origin(value: str, origins: frozenset[str]) -> bool:
    """Return whether a file URL has an exact approved origin."""
    if not origins or "\\" in value:
        return False
    try:
        return _origin(httpx.URL(value)) in origins
    except (ValueError, httpx.InvalidURL):
        return False


def fetch(
    method: Literal["GET", "HEAD"],
    value: str,
    *,
    origins: frozenset[str],
    max_response_bytes: int,
    timeout: float,
) -> httpx.Response:
    """Return a bounded read through the configured proxy, checking every redirect against the allowlist.

    With no SSRF proxy configured, fail before sending a request.
    """
    if not (dify_config.SSRF_PROXY_ALL_URL or (dify_config.SSRF_PROXY_HTTP_URL and dify_config.SSRF_PROXY_HTTPS_URL)):
        raise httpx.ConnectError("URL import allowlist requires the SSRF proxy to be configured.")
    url = httpx.URL(value)
    for _ in range(_MAX_REDIRECTS + 1):
        if not matches_origin(str(url), origins):
            raise UnapprovedImportDestinationError("The file or its redirect points to an unapproved origin.")
        with closing(
            ssrf_proxy.make_request(
                method,
                str(url),
                max_retries=0,
                stream_response=True,
                timeout=timeout,
                follow_redirects=False,
                headers={"Accept-Encoding": "identity"},
            )
        ) as response:
            if response.has_redirect_location:
                url = url.join(response.headers["Location"])
            elif method == "HEAD" or response.status_code != httpx.codes.OK:
                return httpx.Response(response.status_code, headers=response.headers, request=response.request)
            else:
                return ssrf_proxy.buffer_response(response, max_response_bytes=max_response_bytes)
    raise UnapprovedImportDestinationError("The file URL exceeded the permitted redirects.")
