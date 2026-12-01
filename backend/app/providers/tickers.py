"""Per-symbol detail: profile, stats, earnings, price history.

Everything comes from Yahoo's ``quoteSummary`` and ``chart`` endpoints via the shared
session, so it obeys the same rate limit as the rest of the app.
"""

from typing import Any, Optional

from .. import cache
from ..models import (
    EarningsEstimate,
    EarningsQuarter,
    Extended,
    NextEarnings,
    Ratings,
    TickerDetail,
    TickerProfile,
    TickerStats,
    as_points,
    num,
)
from .session import QUERY1, yahoo

DETAIL_TTL = 15 * 60
HISTORY_TTL = 5 * 60

_MODULES = ",".join(
    [
        "assetProfile",
        "summaryDetail",
        "price",
        "defaultKeyStatistics",
        "financialData",
        "earningsHistory",
        "earningsTrend",
        "calendarEvents",
        "recommendationTrend",
    ]
)

# range/interval pairs Yahoo accepts. Yahoo serves 1m bars for ranges up to 7 days,
# 2m-30m up to 60 days and 1h up to two years. Each span takes the finest interval
# that still leaves a candle wider than a pixel or two, not the finest Yahoo allows.
SPANS: dict[str, tuple[str, str]] = {
    "1D": ("1d", "1m"),
    "5D": ("5d", "5m"),
    "1M": ("1mo", "30m"),
    "6M": ("6mo", "1d"),
    "YTD": ("ytd", "1d"),
    "1Y": ("1y", "1d"),
    "5Y": ("5y", "1wk"),
    "MAX": ("max", "1mo"),
}


def _fmt(value: Any) -> Optional[str]:
    """Yahoo dates arrive as {raw: epoch, fmt: 'YYYY-MM-DD'}; keep the readable half."""
    if isinstance(value, dict):
        return value.get("fmt")
    return value if isinstance(value, str) else None


def _first(value: Any) -> Any:
    if isinstance(value, list):
        return value[0] if value else None
    return value


def _extended(price_m: dict) -> Optional[Extended]:
    """The pre/post print that applies right now. During the regular session Yahoo
    still serves yesterday's post-market fields, so those are not an extended print."""
    state = price_m.get("marketState") or ""
    if state == "REGULAR":
        return None
    session = "pre" if state.startswith("PRE") else "post"
    p = num(price_m.get(f"{session}MarketPrice"))
    if p is None:
        return None
    return Extended(
        session=session,
        price=p,
        change=num(price_m.get(f"{session}MarketChange")),
        change_percent=as_points(price_m.get(f"{session}MarketChangePercent")),
        time=num(price_m.get(f"{session}MarketTime")),
    )


def _ratings(trend: list[dict], period: str) -> Optional[Ratings]:
    row = next((t for t in trend if t.get("period") == period), None)
    if row is None:
        return None
    return Ratings(
        strong_buy=row.get("strongBuy") or 0,
        buy=row.get("buy") or 0,
        hold=row.get("hold") or 0,
        sell=row.get("sell") or 0,
        strong_sell=row.get("strongSell") or 0,
    )


def _parse(symbol: str, res: dict) -> TickerDetail:
    profile_m = res.get("assetProfile") or {}
    price_m = res.get("price") or {}
    summary_m = res.get("summaryDetail") or {}
    keystats_m = res.get("defaultKeyStatistics") or {}
    fin_m = res.get("financialData") or {}
    cal_m = (res.get("calendarEvents") or {}).get("earnings") or {}

    profile = TickerProfile(
        symbol=symbol,
        name=price_m.get("longName") or price_m.get("shortName"),
        exchange=price_m.get("exchangeName"),
        currency=price_m.get("currency"),
        sector=profile_m.get("sector"),
        industry=profile_m.get("industry"),
        website=profile_m.get("website"),
        employees=num(profile_m.get("fullTimeEmployees")),
        summary=profile_m.get("longBusinessSummary"),
        quote_type=price_m.get("quoteType"),
    )

    stats = TickerStats(
        price=num(price_m.get("regularMarketPrice")),
        change=num(price_m.get("regularMarketChange")),
        # price module reports this as a ratio, unlike v7/quote
        change_percent=as_points(price_m.get("regularMarketChangePercent")),
        previous_close=num(price_m.get("regularMarketPreviousClose")),
        open=num(price_m.get("regularMarketOpen")),
        day_low=num(price_m.get("regularMarketDayLow")),
        day_high=num(price_m.get("regularMarketDayHigh")),
        week52_low=num(summary_m.get("fiftyTwoWeekLow")),
        week52_high=num(summary_m.get("fiftyTwoWeekHigh")),
        volume=num(price_m.get("regularMarketVolume")),
        avg_volume=num(summary_m.get("averageVolume")),
        market_cap=num(price_m.get("marketCap")),
        trailing_pe=num(summary_m.get("trailingPE")),
        forward_pe=num(summary_m.get("forwardPE")),
        eps=num(keystats_m.get("trailingEps")),
        beta=num(summary_m.get("beta")),
        dividend_yield=num(summary_m.get("dividendYield")),
        profit_margin=num(fin_m.get("profitMargins")),
        revenue_growth=num(fin_m.get("revenueGrowth")),
        target_mean=num(fin_m.get("targetMeanPrice")),
        target_low=num(fin_m.get("targetLowPrice")),
        target_high=num(fin_m.get("targetHighPrice")),
        recommendation=fin_m.get("recommendationKey"),
        analyst_count=num(fin_m.get("numberOfAnalystOpinions")),
        market_state=price_m.get("marketState"),
    )

    trend = (res.get("recommendationTrend") or {}).get("trend") or []

    history = [
        EarningsQuarter(
            quarter=_fmt(h.get("quarter")),
            period=h.get("period"),
            eps_actual=num(h.get("epsActual")),
            eps_estimate=num(h.get("epsEstimate")),
            eps_difference=num(h.get("epsDifference")),
            surprise=num(h.get("surprisePercent")),
        )
        for h in (res.get("earningsHistory") or {}).get("history") or []
    ]
    history.sort(key=lambda q: q.quarter or "")

    estimates = []
    for t in (res.get("earningsTrend") or {}).get("trend") or []:
        eps = t.get("earningsEstimate") or {}
        rev = t.get("revenueEstimate") or {}
        estimates.append(
            EarningsEstimate(
                period=t.get("period"),
                end_date=t.get("endDate"),
                eps_avg=num(eps.get("avg")),
                eps_low=num(eps.get("low")),
                eps_high=num(eps.get("high")),
                eps_year_ago=num(eps.get("yearAgoEps")),
                analysts=num(eps.get("numberOfAnalysts")),
                revenue_avg=num(rev.get("avg")),
                revenue_growth=num(rev.get("growth")),
                growth=num(t.get("growth")),
            )
        )

    next_earnings = None
    if cal_m:
        next_earnings = NextEarnings(
            date=_fmt(_first(cal_m.get("earningsDate"))),
            is_estimate=cal_m.get("isEarningsDateEstimate"),
            eps_avg=num(cal_m.get("earningsAverage")),
            eps_low=num(cal_m.get("earningsLow")),
            eps_high=num(cal_m.get("earningsHigh")),
            revenue_avg=num(cal_m.get("revenueAverage")),
        )

    return TickerDetail(
        profile=profile,
        stats=stats,
        next_earnings=next_earnings,
        earnings_history=history,
        estimates=estimates,
        extended=_extended(price_m),
        ratings=_ratings(trend, "0m"),
        ratings_prior=_ratings(trend, "-3m"),
    )


def detail(symbol: str) -> TickerDetail:
    def produce() -> dict:
        payload = yahoo.get(
            f"{QUERY1}/v10/finance/quoteSummary/{symbol}", {"modules": _MODULES}
        )
        results = payload.get("quoteSummary", {}).get("result") or []
        if not results:
            raise LookupError(f"no data for {symbol}")
        return _parse(symbol, results[0]).model_dump()

    # Bump the version when TickerDetail gains fields: entries are persistent and
    # also serve as the stale fallback, so old-shaped ones would hide the new data.
    return TickerDetail(**cache.fetch(f"detail2:{symbol}", DETAIL_TTL, produce))


def candles(symbol: str, span: str = "1M") -> dict[str, Any]:
    """OHLC series for one of the preset spans."""
    range_, interval = SPANS.get(span.upper(), SPANS["1M"])
    # Only the one-day view shows extended hours: a longer span would need a session
    # boundary per day, and meta only describes the latest one.
    day = span.upper() == "1D"

    def produce() -> dict:
        payload = yahoo.get(
            f"{QUERY1}/v8/finance/chart/{symbol}",
            {"range": range_, "interval": interval, "includePrePost": str(day).lower()},
            with_crumb=False,
        )
        result = payload["chart"]["result"][0]
        meta = result.get("meta", {})
        stamps = result.get("timestamp") or []
        q = (result.get("indicators", {}).get("quote") or [{}])[0]
        opens, highs, lows, closes, vols = (
            q.get("open") or [],
            q.get("high") or [],
            q.get("low") or [],
            q.get("close") or [],
            q.get("volume") or [],
        )
        points = []
        for i, t in enumerate(stamps):
            close = closes[i] if i < len(closes) else None
            if close is None:
                continue  # gaps are real in intraday series; drop rather than interpolate
            points.append(
                {
                    "t": t,
                    "o": opens[i] if i < len(opens) else None,
                    "h": highs[i] if i < len(highs) else None,
                    "l": lows[i] if i < len(lows) else None,
                    "c": close,
                    "v": vols[i] if i < len(vols) else None,
                }
            )
        regular = (meta.get("currentTradingPeriod") or {}).get("regular") or {}
        return {
            "symbol": meta.get("symbol", symbol),
            "span": span.upper(),
            "session": (
                {"start": regular["start"], "end": regular["end"]}
                if day and "start" in regular and "end" in regular
                else None
            ),
            "interval": interval,
            "currency": meta.get("currency"),
            "previous_close": meta.get("chartPreviousClose"),
            "points": points,
        }

    return cache.fetch(f"candles:{symbol}:{span.upper()}", HISTORY_TTL, produce)


def news(symbol: str, count: int = 12) -> list[dict[str, Any]]:
    def produce() -> list[dict]:
        payload = yahoo.get(
            f"{QUERY1}/v1/finance/search",
            {"q": symbol, "quotesCount": 0, "newsCount": count, "listsCount": 0},
            with_crumb=False,
        )
        return [
            {
                "title": n.get("title"),
                "publisher": n.get("publisher"),
                "link": n.get("link"),
                "published": n.get("providerPublishTime"),
            }
            for n in payload.get("news", [])
        ]

    return cache.fetch(f"news:{symbol}:{count}", 15 * 60, produce)
