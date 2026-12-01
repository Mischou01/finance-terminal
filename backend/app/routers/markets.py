from fastapi import APIRouter, Path, Query, Response

from ..models import QuoteRow
from ..providers import logos, yahoo
from .. import store

router = APIRouter(prefix="/api", tags=["markets"])

TRACKER_PREF = "trackers"


@router.get("/trackers", response_model=list[QuoteRow])
def trackers() -> list[QuoteRow]:
    symbols = store.get_pref(TRACKER_PREF) or yahoo.DEFAULT_TRACKERS
    return yahoo.quotes(symbols)


@router.put("/trackers", response_model=list[str])
def set_trackers(symbols: list[str]) -> list[str]:
    cleaned = [s.strip().upper() for s in symbols if s.strip()]
    store.set_pref(TRACKER_PREF, cleaned)
    return cleaned


@router.get("/quotes", response_model=list[QuoteRow])
def quotes(symbols: str = Query(..., description="comma-separated symbols")) -> list[QuoteRow]:
    return yahoo.quotes([s.strip().upper() for s in symbols.split(",") if s.strip()])


@router.get("/history/{symbol}")
def history(
    symbol: str,
    range: str = Query("1mo", alias="range"),
    interval: str = "1d",
) -> dict:
    return yahoo.history(symbol.upper(), range_=range, interval=interval)


@router.get("/sparks")
def sparks(
    symbols: str = Query(..., description="comma-separated symbols"),
    range: str = Query("1mo", alias="range"),
    interval: str = "1d",
) -> dict:
    wanted = [s.strip().upper() for s in symbols.split(",") if s.strip()]
    return yahoo.sparks(wanted, range_=range, interval=interval)


@router.get("/logos/{symbol}", response_class=Response)
def logo(symbol: str = Path(..., pattern=r"^[A-Za-z0-9.^=\-]{1,20}$")) -> Response:
    """A company mark, proxied from the logo CDN and cached to SQLite.

    A week of browser caching on top: a mark does not change intraday, and without it
    re-sorting a fifty-row table would re-request fifty images.
    """
    body, media = logos.logo(symbol.upper())
    return Response(content=body, media_type=media, headers={"Cache-Control": "public, max-age=604800"})


@router.get("/search")
def search(q: str, count: int = Query(10, ge=1, le=25)) -> list[dict]:
    return yahoo.search(q, count=count)
