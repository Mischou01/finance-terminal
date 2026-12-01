"""Holdings priced in the base currency.

Prices, exchange rates and sectors are attached here; the arithmetic on them (value,
P&L, weights) is the frontend's, so streamed ticks can re-price a holding without a
round trip.
"""

import logging
from typing import Optional

from . import store
from .models import QuoteRow
from .providers import tickers, yahoo

log = logging.getLogger(__name__)

BASE_PREF = "base_currency"
DEFAULT_BASE = "EUR"

# Some exchanges quote in a minor unit: London in pence, Johannesburg in cents, Tel
# Aviv in agorot. Pricing those as whole units overstates a holding a hundredfold.
MINOR_UNITS: dict[str, tuple[str, float]] = {
    "GBp": ("GBP", 0.01),
    "GBX": ("GBP", 0.01),
    "ZAc": ("ZAR", 0.01),
    "ILA": ("ILS", 0.01),
}

# Funds and coins have no sector in Yahoo's profile; they get a bucket of their own
# rather than vanishing from the allocation.
TYPE_BUCKET = {"ETF": "Funds", "MUTUALFUND": "Funds", "CRYPTOCURRENCY": "Crypto"}


HOLDABLE = {"EQUITY", "ETF", "MUTUALFUND", "CRYPTOCURRENCY"}


def suggest(symbol: str, limit: int = 3) -> list[dict]:
    """Closest holdable symbols for one Yahoo does not know.

    Yahoo's search corrects most typos itself (APPL -> AAPL) but returns nothing for
    some (NVIDA, MSFTT); trimming the tail until it answers recovers those. Futures and
    options are dropped: nobody means a futures contract when they mistype a stock.
    """
    query = symbol.strip()
    while len(query) >= 2:
        found = [r for r in yahoo.search(query, 10) if r.get("type") in HOLDABLE]
        if found:
            return [{k: r.get(k) for k in ("symbol", "name", "exchange")} for r in found[:limit]]
        query = query[:-1]
    return []


def base_currency() -> str:
    return store.get_pref(BASE_PREF) or DEFAULT_BASE


def split_currency(currency: Optional[str]) -> tuple[Optional[str], float]:
    """Major currency and the factor from a quoted price into it."""
    if currency is None:
        return None, 1.0
    return MINOR_UNITS.get(currency, (currency.upper(), 1.0))


def fx_symbol(major: str, base: str) -> Optional[str]:
    return None if major == base else f"{major}{base}=X"


def aggregate(lots: list[dict]) -> dict[str, dict]:
    """Shares and cost summed per symbol, in first-seen order."""
    out: dict[str, dict] = {}
    for lot in lots:
        h = out.setdefault(lot["symbol"], {"symbol": lot["symbol"], "shares": 0.0, "cost": 0.0})
        h["shares"] += lot["shares"]
        h["cost"] += lot["cost"]
    return out


def _sector(q: QuoteRow) -> Optional[str]:
    if q.quote_type in TYPE_BUCKET:
        return TYPE_BUCKET[q.quote_type]
    try:
        return tickers.detail(q.symbol).profile.sector
    except Exception as exc:
        log.info("no sector for %s: %s", q.symbol, exc)
        return None


def snapshot() -> dict:
    base = base_currency()
    lots = store.list_lots()
    holdings = aggregate(lots)
    quotes = yahoo.quote_map(list(holdings))

    majors = {s: split_currency(q.currency) for s, q in quotes.items()}
    pairs = {m: fx_symbol(m, base) for m, _ in majors.values() if m}
    rates = yahoo.quote_map([p for p in pairs.values() if p])
    sectors = dict(zip(quotes, yahoo._fan_out(_sector, list(quotes.values()))))

    rows = []
    for symbol, h in holdings.items():
        q = quotes.get(symbol)
        fx: Optional[float] = None
        if q is not None:
            major, factor = majors[symbol]
            pair = pairs.get(major) if major else None
            rate = 1.0 if major == base else (rates[pair].price if pair in rates else None)
            fx = rate * factor if rate is not None else None
        rows.append(
            {
                **h,
                "name": q.name if q else None,
                "currency": q.currency if q else None,
                "quote_type": q.quote_type if q else None,
                "sector": sectors.get(symbol),
                "price": q.price if q else None,
                "change": q.change if q else None,
                "change_percent": q.change_percent if q else None,
                # Multiply a quoted price by this to get the base currency.
                "fx": fx,
                "market_time": q.market_time if q else None,
            }
        )
    return {"base": base, "lots": lots, "holdings": rows}
