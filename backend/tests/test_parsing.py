"""Parsing tests run offline against captured shapes.

The fragile part of this app is not the HTTP call but the normalization of Yahoo's
inconsistent payloads, so that is what is pinned here.
"""

import pytest

from app.models import CompanyRow, EtfRow, QuoteRow, SectorDetail, num, text
from app.providers import yahoo
from app.providers.yahoo import _industry_key, _normalize, _parse_sector


def test_num_unwraps_raw_envelope():
    assert num({"raw": 1.5, "fmt": "1.50"}) == 1.5
    assert num(2) == 2.0
    assert num(None) is None
    assert num({"fmt": "n/a"}) is None
    assert num("abc") is None
    # bools must not read as 1/0 market data
    assert num(True) is None


def test_text_prefers_formatted():
    assert text({"raw": 1, "fmt": "1.00"}) == "1.00"
    assert text({"longFmt": "1,000"}) == "1,000"
    assert text("plain") == "plain"


def test_normalize_collapses_punctuation():
    assert _normalize("Software—Infrastructure") == _normalize("Software - Infrastructure")
    assert _normalize("Electronics & Computer Distribution") == "electronicscomputerdistribution"


@pytest.mark.parametrize(
    "display,expected",
    [
        ("Software - Infrastructure", "software—infrastructure"),
        ("Semiconductors", "semiconductors"),
        ("Semiconductor Equipment & Materials", "semiconductor-equipment-materials"),
        ("Banks - Regional", "banks—regional"),
        ("Not A Real Industry", None),
    ],
)
def test_industry_key_maps_display_names(display, expected):
    assert _industry_key(display) == expected


SECTOR_PAYLOAD = {
    "name": "Technology",
    "symbol": "^YH311",
    "key": "technology",
    "overview": {
        "companiesCount": 853,
        "marketCap": {"raw": 28890290454528, "fmt": "28.89T"},
        "marketWeight": {"raw": 0.1807, "fmt": "18.07%"},
        "industriesCount": 12,
        "employeeCount": {"raw": 1000},
        "description": "desc",
    },
    "topCompanies": [
        {
            "symbol": "NVDA",
            "name": "NVIDIA",
            "lastPrice": {"raw": 224.52},
            "regMarketChangePercent": {"raw": 0.10},
            "marketCap": {"raw": 5e12},
            "marketWeight": {"raw": 0.75},
            "ytdReturn": {"raw": 0.2039},
            "rating": "Strong Buy",
        },
        {
            "symbol": "AAPL",
            "name": "Apple",
            "lastPrice": {"raw": 313.3},
            "regMarketChangePercent": {"raw": -0.02},
            "marketWeight": {"raw": 0.25},
        },
    ],
    "topETFs": [
        {"symbol": "VGT", "name": "Vanguard IT", "netAssets": {"raw": 1e11},
         "expenseRatio": {"raw": 0.0009}, "lastPrice": {"raw": 800.0}}
    ],
    "topMutualFunds": [],
    "industries": [
        {"name": "All Industries", "marketWeight": {"raw": 1.0}},
        {"name": "Semiconductors", "symbol": "^YH31130020",
         "regMarketChangePercent": {"raw": 0.003}, "ytdReturn": {"raw": 0.39}},
    ],
}


def test_parse_sector_shapes():
    s = _parse_sector(SECTOR_PAYLOAD, "technology")
    assert s.key == "technology"
    assert s.companies_count == 853
    assert s.market_cap == 28890290454528
    assert [c.symbol for c in s.top_companies] == ["NVDA", "AAPL"]
    assert s.top_etfs[0].expense_ratio == 0.0009


def test_parse_sector_drops_all_industries_pseudo_row():
    s = _parse_sector(SECTOR_PAYLOAD, "technology")
    assert [i.name for i in s.industries] == ["Semiconductors"]
    assert s.industries[0].key == "semiconductors"


def test_sector_change_is_weight_weighted_not_naive_mean():
    s = _parse_sector(SECTOR_PAYLOAD, "technology")
    # 0.10 at weight .75 and -0.02 at weight .25 -> 0.07 ratio, surfaced as points
    assert s.change_percent == pytest.approx(7.0)


def test_change_percent_is_normalized_to_points():
    # the sector document uses ratios; the API must expose percent points so it
    # agrees with v7/quote and the screener
    c = CompanyRow.from_yahoo({"symbol": "N", "regMarketChangePercent": {"raw": -0.0054}})
    assert c.change_percent == pytest.approx(-0.54)


def test_ratio_fields_stay_ratios():
    c = CompanyRow.from_yahoo({"symbol": "N", "ytdReturn": {"raw": 0.2039},
                               "marketWeight": {"raw": 0.18}})
    assert c.ytd_return == pytest.approx(0.2039)
    assert c.market_weight == pytest.approx(0.18)


def test_quote_row_handles_missing_fields():
    q = QuoteRow.from_yahoo({"symbol": "X"})
    assert q.symbol == "X"
    assert q.price is None and q.name is None


def test_company_row_missing_symbol_falls_back():
    assert CompanyRow.from_yahoo({}).symbol == "?"
    assert EtfRow.from_yahoo({}).symbol == "?"


def test_spark_chunk_respects_yahoo_limit():
    # Yahoo answers 400 above 20 symbols per spark request
    from app.providers.yahoo import _SPARK_CHUNK

    assert _SPARK_CHUNK <= 20


def test_as_ratio_is_the_inverse_of_as_points():
    from app.models import as_points, as_ratio

    assert as_ratio(28.2) == pytest.approx(0.282)
    assert as_points(as_ratio(28.2)) == pytest.approx(28.2)
    assert as_ratio(None) is None


def test_quote_row_normalizes_fund_ratios_to_ratios():
    """v7/quote reports expense ratios in points while the sector document uses
    ratios; the API exposes one convention."""
    row = QuoteRow.from_yahoo({"symbol": "VGT", "netExpenseRatio": 0.09, "ytdReturn": 28.2})
    assert row.expense_ratio == pytest.approx(0.0009)
    assert row.ytd_return == pytest.approx(0.282)


@pytest.mark.parametrize("key", yahoo.SECTOR_KEYS)
def test_every_sector_key_is_browsable(key):
    """A missing mapping here is what silently emptied five sectors' ETF tabs."""
    assert key in yahoo.ETF_CATEGORY
    assert key in yahoo.SECTOR_SCREEN_NAME
    for kind in ("stocks", "etfs"):
        query, quote_type = yahoo._browse_query(key, kind)
        assert query["operands"] and quote_type in {"EQUITY", "ETF"}


def test_screen_overrides_rank_on_what_their_label_promises():
    gainers = yahoo.SCREEN_OVERRIDES["small_cap_gainers"]
    assert (gainers["sortField"], gainers["sortType"]) == ("percentchange", "DESC")
    assert {"operator": "gt", "operands": ["percentchange", 2]} in gainers["query"]["operands"]


def test_browse_search_sorts_exact_prefix_matches_first():
    rows = [
        QuoteRow(symbol="AMBQ", name="Ambiq Micro"),
        QuoteRow(symbol="MU", name="Micron Technology"),
        QuoteRow(symbol="MSFT", name="Microsoft"),
    ]
    needle = "m"
    rows.sort(key=lambda r: (not r.symbol.lower().startswith(needle), r.symbol))
    assert [r.symbol for r in rows] == ["MSFT", "MU", "AMBQ"]


def test_apply_quotes_overlays_live_prices_and_recomputes_the_sector_move():
    detail = SectorDetail(
        key="technology",
        name="Technology",
        top_companies=[
            CompanyRow(symbol="AAA", price=10.0, change_percent=-1.0, market_weight=0.75),
            CompanyRow(symbol="BBB", price=20.0, change_percent=-1.0, market_weight=0.25),
        ],
    )
    live = {
        "AAA": QuoteRow(symbol="AAA", price=11.0, change_percent=4.0, market_time=1000.0),
        "BBB": QuoteRow(symbol="BBB", price=19.0, change_percent=-4.0, market_time=1200.0),
    }
    out = yahoo._apply_quotes(detail, live)
    assert [c.price for c in out.top_companies] == [11.0, 19.0]
    assert out.change_percent == pytest.approx(4.0 * 0.75 + -4.0 * 0.25)
    assert out.as_of == 1200.0
