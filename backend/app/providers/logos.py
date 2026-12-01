"""Company logos, keyed by ticker.

Deliberately not a Yahoo path: logos come from a separate CDN over a separate client,
so a symbol the CDN has never heard of can never spend a Yahoo token or trip its retry
ladder. Everything is proxied rather than linked from the page -- one origin keeps the
marks rendering under a Tauri ``file://`` origin, and a symbol costs the network one
request ever rather than one per table that mentions it.

Anything the source does not have falls back to a monogram drawn here, so callers
always get an image and there is no broken-image state in the UI.
"""

import base64
import hashlib
import html
import logging
from typing import Any

import httpx

from .. import cache
from ..config import settings

log = logging.getLogger(__name__)

LOGO_TTL = 30 * 24 * 3600
# A miss is cached too -- an unknown ticker should cost one request, not one per render
# -- but on a shorter clock, so a name the source adds later appears within a day.
MISS_TTL = 24 * 3600


def _monogram(symbol: str) -> dict[str, Any]:
    """A ticker's initials on a colour derived from the ticker itself.

    Deterministic, so the same name keeps the same tile between sessions, and drawn on
    the same 60x60 square as the real logos so a mixed table stays on one grid.
    """
    hue = int(hashlib.sha1(symbol.encode()).hexdigest()[:8], 16) % 360
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60" width="60" height="60">'
        f'<rect width="60" height="60" fill="hsl({hue} 34% 32%)"/>'
        '<text x="30" y="31" fill="#e6edf5" font-family="IBM Plex Sans, Helvetica, sans-serif"'
        ' font-size="27" font-weight="600" text-anchor="middle" dominant-baseline="central">'
        f"{html.escape(symbol[:2])}</text></svg>"
    )
    return {"type": "image/svg+xml", "b64": base64.b64encode(svg.encode()).decode(), "miss": True}


def _fetch(symbol: str) -> dict[str, Any]:
    if not settings.logo_url:
        return _monogram(symbol)
    try:
        resp = httpx.get(settings.logo_url.format(symbol=symbol), timeout=8, follow_redirects=True)
    except Exception as exc:
        log.info("logo lookup failed for %s: %s", symbol, exc)
        return _monogram(symbol)

    media = (resp.headers.get("content-type") or "").split(";")[0].strip()
    if resp.status_code != 200 or not media.startswith("image/") or not resp.content:
        return _monogram(symbol)
    return {"type": media, "b64": base64.b64encode(resp.content).decode()}


def logo(symbol: str) -> tuple[bytes, str]:
    """The mark for a symbol as ``(bytes, media type)``. Never raises."""
    key = f"logo:{symbol}"
    entry = cache.get(key, LOGO_TTL)
    if entry is not None and entry.get("miss") and cache.get(key, MISS_TTL) is None:
        entry = None
    if entry is None:
        entry = _fetch(symbol)
        cache.set(key, entry)
    return base64.b64decode(entry["b64"]), entry["type"]
