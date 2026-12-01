"""Each dated purchase against the same money put into a benchmark on the same day.

Everything is valued in the base currency at the rate of the day it applies to, so a
USD benchmark is not flattered or penalised by the euro moving in between. Closes are
used throughout: the price actually paid intraday is unknown, the day's close is the
honest stand-in. Purchases without a date cannot be compared and are counted instead.
"""

from bisect import bisect_right
from datetime import date, datetime, timezone
from typing import Optional

from . import portfolio, store
from .providers import yahoo

Series = list[tuple[str, float]]  # (ISO date, close), ascending


def _day(ts: float) -> str:
    # Daily bars are stamped at the session open; in UTC that is still the trading day
    # for Europe, the US, Tokyo (00:00 UTC) and crypto alike.
    return datetime.fromtimestamp(ts, timezone.utc).date().isoformat()


def as_of(series: Series, day: str) -> Optional[float]:
    """Last close on or before ``day``; a purchase on a holiday took the prior close.
    Before the series starts, its first close is the nearest thing known."""
    if not series:
        return None
    i = bisect_right(series, (day, float("inf")))
    return series[i - 1][1] if i else series[0][1]


def _range_for(earliest: str) -> str:
    days = (date.today() - date.fromisoformat(earliest)).days
    for limit, name in ((360, "1y"), (720, "2y"), (1800, "5y"), (3600, "10y")):
        if days < limit:
            return name
    return "max"


def _closes(symbol: str, range_: str) -> tuple[Series, Optional[str]]:
    h = yahoo.history(symbol, range_=range_, interval="1d")
    by_day = {_day(p["t"]): p["c"] for p in h["points"]}  # last bar of a day wins
    return sorted(by_day.items()), h.get("currency")


def _fx_series(currency: Optional[str], base: str, range_: str) -> Optional[Series]:
    """Daily multiplier from a quoted price into ``base``; None if no rate exists."""
    major, factor = portfolio.split_currency(currency)
    if major is None:
        return None
    if major == base:
        return [("0000-01-01", factor)]
    closes, _ = _closes(f"{major}{base}=X", range_)
    return [(d, c * factor) for d, c in closes] or None


def compare(
    lots: list[dict],
    prices: dict[str, Series],
    fx: dict[str, Optional[Series]],
    bench: str,
) -> dict:
    """Pure core: per-symbol benchmark units bought, and the daily value of both."""
    dated = [l for l in lots if l.get("bought_on") and prices.get(l["symbol"]) and fx.get(l["symbol"])]
    rows: dict[str, dict] = {}
    units_by_lot: list[tuple[dict, float]] = []
    for lot in dated:
        day = lot["bought_on"]
        cost_of_unit = as_of(prices[bench], day) * as_of(fx[bench], day)
        units = lot["cost"] / cost_of_unit
        units_by_lot.append((lot, units))
        r = rows.setdefault(lot["symbol"], {"symbol": lot["symbol"], "shares": 0.0, "cost": 0.0, "bench_units": 0.0})
        r["shares"] += lot["shares"]
        r["cost"] += lot["cost"]
        r["bench_units"] += units

    series = []
    if dated:
        start = min(l["bought_on"] for l in dated)
        for day, _ in (p for p in prices[bench] if p[0] >= start):
            live = [(l, u) for l, u in units_by_lot if l["bought_on"] <= day]
            mine = sum(l["shares"] * as_of(prices[l["symbol"]], day) * as_of(fx[l["symbol"]], day) for l, _ in live)
            other = sum(u for _, u in live) * as_of(prices[bench], day) * as_of(fx[bench], day)
            series.append({"day": day, "invested": sum(l["cost"] for l, _ in live), "mine": mine, "bench": other})

    return {
        "holdings": list(rows.values()),
        "series": series,
        "undated": sorted({l["symbol"] for l in lots if not l.get("bought_on")}),
        "unpriced": sorted({l["symbol"] for l in lots if l.get("bought_on") and l not in dated}),
    }


def snapshot(bench: str) -> dict:
    base = portfolio.base_currency()
    lots = store.list_lots()
    quote = yahoo.quote_map([bench]).get(bench)
    if quote is None:
        raise LookupError(bench)

    dates = [l["bought_on"] for l in lots if l.get("bought_on")]
    range_ = _range_for(min(dates)) if dates else "1mo"
    symbols = sorted({l["symbol"] for l in lots if l.get("bought_on")} | {bench})
    quotes = yahoo.quote_map(symbols)

    def load(symbol: str) -> tuple[Series, Optional[Series]]:
        closes, currency = _closes(symbol, range_)
        currency = quotes[symbol].currency if symbol in quotes else currency
        return closes, _fx_series(currency, base, range_)

    loaded = dict(zip(symbols, yahoo._fan_out(load, symbols)))
    if not loaded[bench][0] or not loaded[bench][1]:
        raise LookupError(bench)  # no history or no exchange rate: nothing to compare to
    result = compare(
        lots,
        {s: c for s, (c, _) in loaded.items()},
        {s: f for s, (_, f) in loaded.items()},
        bench,
    )
    # Today's multiplier comes from the live rate, as the portfolio's own does, so both
    # sides of the comparison are priced at the same moment.
    major, factor = portfolio.split_currency(quote.currency)
    pair = portfolio.fx_symbol(major, base) if major else None
    rate = yahoo.quote_map([pair]).get(pair) if pair else None
    live_fx = factor if major == base else (rate.price * factor if rate and rate.price else loaded[bench][1][-1][1])
    return {
        "base": base,
        "benchmark": {
            "symbol": bench,
            "name": quote.name,
            "currency": quote.currency,
            "price": quote.price,
            # Today's multiplier into base, so the frontend can re-price the benchmark
            # from streamed ticks the same way it re-prices holdings.
            "fx": live_fx,
        },
        **result,
    }
