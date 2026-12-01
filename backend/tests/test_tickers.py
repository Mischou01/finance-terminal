import pytest

from app.providers.tickers import SPANS, _first, _fmt, _parse

PAYLOAD = {
    "assetProfile": {
        "sector": "Technology",
        "industry": "Semiconductors",
        "fullTimeEmployees": 36000,
        "longBusinessSummary": "Designs GPUs.",
        "website": "https://nvidia.com",
    },
    "price": {
        "longName": "NVIDIA Corporation",
        "exchangeName": "NasdaqGS",
        "currency": "USD",
        "quoteType": "EQUITY",
        "regularMarketPrice": {"raw": 223.71},
        "regularMarketChange": {"raw": -1.94},
        # the price module reports a ratio here, unlike v7/quote
        "regularMarketChangePercent": {"raw": -0.0086},
        "regularMarketPreviousClose": {"raw": 225.73},
        "marketCap": {"raw": 5.4e12},
        "marketState": "POST",
        "postMarketPrice": {"raw": 224.5},
        "postMarketChange": {"raw": 0.79},
        "postMarketChangePercent": {"raw": 0.0035},
        "postMarketTime": {"raw": 1795816777},
        "preMarketPrice": {},
    },
    "summaryDetail": {
        "fiftyTwoWeekLow": {"raw": 164.27},
        "fiftyTwoWeekHigh": {"raw": 236.54},
        "trailingPE": {"raw": 28.3},
        "dividendYield": {"raw": 0.0044},
    },
    "defaultKeyStatistics": {"trailingEps": {"raw": 7.9}},
    "financialData": {
        "targetMeanPrice": {"raw": 327.65},
        "targetLowPrice": {"raw": 180.0},
        "targetHighPrice": {"raw": 515.0},
        "recommendationKey": "strong_buy",
        "numberOfAnalystOpinions": {"raw": 57},
        "profitMargins": {"raw": 0.637},
    },
    "recommendationTrend": {
        "trend": [
            {"period": "0m", "strongBuy": 6, "buy": 20, "hold": 13, "sell": 3, "strongSell": 3},
            {"period": "-1m", "strongBuy": 6, "buy": 18, "hold": 13, "sell": 3, "strongSell": 3},
            {"period": "-3m", "strongBuy": 6, "buy": 19, "hold": 14, "sell": 3, "strongSell": 2},
        ]
    },
    "earningsHistory": {
        "history": [
            {"quarter": {"fmt": "2026-07-31"}, "period": "-1q",
             "epsActual": {"raw": 2.22}, "epsEstimate": {"raw": 2.09},
             "epsDifference": {"raw": 0.13}, "surprisePercent": {"raw": 0.062}},
            {"quarter": {"fmt": "2025-10-31"}, "period": "-4q",
             "epsActual": {"raw": 1.30}, "epsEstimate": {"raw": 1.26},
             "epsDifference": {"raw": 0.04}, "surprisePercent": {"raw": 0.035}},
        ]
    },
    "earningsTrend": {
        "trend": [
            {"period": "0q", "endDate": "2026-10-31",
             "earningsEstimate": {"avg": {"raw": 2.47}, "low": {"raw": 2.34},
                                  "high": {"raw": 2.70}, "numberOfAnalysts": {"raw": 40}},
             "revenueEstimate": {"avg": {"raw": 1.089e11}, "growth": {"raw": 0.5}},
             "growth": {"raw": 0.6}}
        ]
    },
    "calendarEvents": {
        "earnings": {
            "earningsDate": [{"raw": 1795000000, "fmt": "2026-11-17"}],
            "isEarningsDateEstimate": True,
            "earningsAverage": {"raw": 2.47},
            "earningsLow": {"raw": 2.34},
            "earningsHigh": {"raw": 2.70},
            "revenueAverage": {"raw": 1.089e11},
        }
    },
}


def test_profile_and_stats():
    d = _parse("NVDA", PAYLOAD)
    assert d.profile.name == "NVIDIA Corporation"
    assert d.profile.industry == "Semiconductors"
    assert d.stats.price == 223.71
    assert d.stats.trailing_pe == 28.3
    assert d.stats.recommendation == "strong_buy"


def test_price_module_change_is_converted_to_points():
    # the price module gives a ratio; the API must agree with v7/quote's points
    assert _parse("NVDA", PAYLOAD).stats.change_percent == pytest.approx(-0.86)


def test_earnings_history_is_chronological():
    quarters = [q.quarter for q in _parse("NVDA", PAYLOAD).earnings_history]
    assert quarters == ["2025-10-31", "2026-07-31"]


def test_surprise_stays_a_ratio():
    latest = _parse("NVDA", PAYLOAD).earnings_history[-1]
    assert latest.surprise == pytest.approx(0.062)
    assert latest.eps_actual == 2.22 and latest.eps_estimate == 2.09


def test_next_earnings_unwraps_the_date_list():
    nxt = _parse("NVDA", PAYLOAD).next_earnings
    assert nxt is not None
    assert nxt.date == "2026-11-17"
    assert nxt.is_estimate is True


def test_estimates_parsed():
    est = _parse("NVDA", PAYLOAD).estimates
    assert len(est) == 1
    assert est[0].eps_avg == 2.47 and est[0].analysts == 40


def test_missing_modules_do_not_raise():
    d = _parse("XXX", {})
    assert d.profile.symbol == "XXX"
    assert d.stats.price is None
    assert d.earnings_history == [] and d.next_earnings is None


def test_helpers():
    assert _fmt({"raw": 1, "fmt": "2026-11-17"}) == "2026-11-17"
    assert _fmt(None) is None
    assert _first([1, 2]) == 1 and _first([]) is None and _first(3) == 3


def test_every_span_maps_to_a_range_and_interval():
    assert set(SPANS) == {"1D", "5D", "1M", "6M", "YTD", "1Y", "5Y", "MAX"}
    assert all(len(v) == 2 and all(v) for v in SPANS.values())


def test_after_hours_print_is_separate_from_the_regular_price():
    d = _parse("NVDA", PAYLOAD)
    assert d.stats.price == 223.71
    assert d.extended is not None and d.extended.session == "post"
    assert d.extended.price == 224.5
    assert d.extended.change_percent == pytest.approx(0.35)


def test_regular_session_has_no_extended_print():
    # Yahoo keeps serving yesterday's post-market fields while the market is open
    payload = {"price": {**PAYLOAD["price"], "marketState": "REGULAR"}}
    assert _parse("NVDA", payload).extended is None


def test_premarket_uses_the_pre_fields():
    payload = {"price": {"marketState": "PRE", "preMarketPrice": {"raw": 1.5},
                         "postMarketPrice": {"raw": 9.9}}}
    ext = _parse("X", payload).extended
    assert ext is not None and ext.session == "pre" and ext.price == 1.5


def test_ratings_now_and_three_months_ago():
    d = _parse("NVDA", PAYLOAD)
    assert d.ratings is not None and d.ratings_prior is not None
    assert (d.ratings.strong_buy, d.ratings.buy, d.ratings.hold) == (6, 20, 13)
    assert d.ratings_prior.hold == 14 and d.ratings_prior.strong_sell == 2
    assert _parse("XXX", {}).ratings is None


def test_one_day_candles_carry_the_regular_session(monkeypatch):
    from app import cache
    from app.providers import tickers

    sent = {}

    def fake_get(url, params=None, **kw):
        sent.update(params)
        return {"chart": {"result": [{
            "meta": {"symbol": "X", "chartPreviousClose": 10,
                     "currentTradingPeriod": {"regular": {"start": 100, "end": 200}}},
            "timestamp": [90, 150, 250],
            "indicators": {"quote": [{"open": [1, 2, 3], "high": [1, 2, 3], "low": [1, 2, 3],
                                      "close": [1, 2, 3], "volume": [1, 1, 1]}]},
        }]}}

    monkeypatch.setattr(tickers.yahoo, "get", fake_get)
    monkeypatch.setattr(cache, "fetch", lambda key, ttl, fn: fn())
    out = tickers.candles("X", "1D")
    assert sent["includePrePost"] == "true"
    assert out["session"] == {"start": 100, "end": 200}
    assert len(out["points"]) == 3

    out = tickers.candles("X", "1M")
    assert sent["includePrePost"] == "false" and out["session"] is None
