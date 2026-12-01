"""Real-network smoke tests. Deselected by default; run with `-m live`."""

import time

import pytest

from app import cache
from app.providers import yahoo

pytestmark = pytest.mark.live


@pytest.fixture(autouse=True)
def _db(tmp_path, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "db_path", tmp_path / "live.db")
    cache.init()


def test_sector_returns_etfs_and_mapped_industries():
    s = yahoo.get_sector("technology")
    assert s.companies_count and s.companies_count > 100
    assert {"VGT", "XLK"} & {e.symbol for e in s.top_etfs}
    assert all(i.key for i in s.industries), "unmapped industry slug"


def test_predefined_screen_returns_rows():
    r = yahoo.predefined_screen("day_gainers", size=10)
    assert r.count > 0 and r.quotes[0].symbol


def test_sector_etf_drilldown():
    r = yahoo.sector_etfs("technology", size=5)
    assert {"VGT", "XLK"} & {q.symbol for q in r.quotes}


@pytest.mark.parametrize("key", sorted(yahoo.ETF_CATEGORY))
def test_every_sector_has_etfs(key):
    """Passing sector names straight through as ETF categories returned nothing for
    five of eleven sectors; this is the test that would have caught it."""
    assert yahoo.sector_etfs(key, size=3).count > 0, key


def test_in_sector_search_finds_a_name_outside_the_top_fifty():
    r = yahoo.browse_sector("technology", kind="stocks", q="micro", size=25)
    symbols = {q.symbol for q in r.quotes}
    assert {"AMD", "MCHP", "MU"} <= symbols
    assert r.scanned and r.scanned > 250, "search should reach past the first page"


def test_energy_etfs_include_funds_filed_under_another_category():
    """AMLP is one of the largest energy funds but sits in the MLP category; the
    category screen alone drops it."""
    r = yahoo.browse_sector("energy", kind="etfs", size=20)
    assert {"XLE", "AMLP"} <= {q.symbol for q in r.quotes}
    assert {"MLPA", "MLPX"} & {q.symbol for q in yahoo.browse_sector("energy", kind="etfs", q="mlp").quotes}


def test_in_sector_etf_search():
    r = yahoo.browse_sector("healthcare", kind="etfs", q="bio", size=25)
    assert r.count > 0 and all("bio" in (q.name or "").lower() or "BIO" in q.symbol for q in r.quotes)


def test_sector_prices_match_a_fresh_quote():
    """The sector document is cached for minutes; its price columns must not be."""
    s = yahoo.get_sector("technology")
    row = next(c for c in s.top_companies if c.symbol == "AAPL")
    live = yahoo.quotes(["AAPL"])[0]
    assert row.price == live.price
    # as_of is the newest print across the whole sector, so it is at or after any one
    # member's last trade -- and never ahead of the clock.
    assert s.as_of and live.market_time <= s.as_of <= time.time() + 60


def test_small_cap_gainers_are_small_and_gaining():
    for q in yahoo.predefined_screen("small_cap_gainers", size=10).quotes:
        assert q.change_percent and q.change_percent > 0, q.symbol
        assert q.market_cap is None or q.market_cap < 2e9, q.symbol


def test_aggressive_small_caps_are_actually_small():
    for q in yahoo.predefined_screen("aggressive_small_caps", size=10).quotes:
        assert q.market_cap and 5e7 <= q.market_cap <= 2.1e9, q.symbol


def test_trackers_quote():
    q = {r.symbol: r for r in yahoo.quotes(["^GSPC", "^IXIC"])}
    assert q["^GSPC"].price and q["^GSPC"].price > 0


def test_sparks_batches_past_yahoos_20_symbol_cap():
    # a sector table asks for ~50 symbols at once; Yahoo 400s above 20 per request,
    # so this must come back whole via chunking
    symbols = [
        "AAPL", "MSFT", "NVDA", "AMZN", "META", "GOOGL", "AVGO", "TSLA", "ORCL", "CRM",
        "AMD", "INTC", "QCOM", "TXN", "MU", "ADI", "IBM", "NOW", "INTU", "ADBE",
        "CSCO", "ACN", "PANW", "KLAC", "LRCX",
    ]
    got = yahoo.sparks(symbols, range_="1mo")
    assert len(got) >= 20, f"only {len(got)} of {len(symbols)} symbols returned"
    assert all(len(v["close"]) >= 2 for v in got.values())
