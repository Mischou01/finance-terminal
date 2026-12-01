from fastapi import APIRouter, HTTPException, Query

from ..models import TickerDetail
from ..providers import tickers

router = APIRouter(prefix="/api/tickers", tags=["tickers"])


@router.get("/spans")
def spans() -> dict[str, list[str]]:
    return {"spans": list(tickers.SPANS.keys())}


@router.get("/{symbol}", response_model=TickerDetail)
def detail(symbol: str) -> TickerDetail:
    try:
        return tickers.detail(symbol.upper())
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc


@router.get("/{symbol}/candles")
def candles(symbol: str, span: str = Query("1M")) -> dict:
    if span.upper() not in tickers.SPANS:
        raise HTTPException(400, f"span must be one of {', '.join(tickers.SPANS)}")
    return tickers.candles(symbol.upper(), span)


@router.get("/{symbol}/news")
def news(symbol: str, count: int = Query(12, ge=1, le=30)) -> list[dict]:
    return tickers.news(symbol.upper(), count)
