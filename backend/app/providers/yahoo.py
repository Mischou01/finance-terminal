"""Yahoo Finance data provider.

Reuses ``yfinance``'s curated constants (sector/industry slugs, predefined screener
bodies) rather than re-deriving them, but issues requests through our own rate-limited
session so all Yahoo traffic shares one budget.
"""

import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Optional, TypeVar

from yfinance import PREDEFINED_SCREENER_QUERIES
from yfinance.const import SECTOR_INDUSTY_MAPPING_LC

from .. import cache
from ..models import (
    CompanyRow,
    EtfRow,
    IndustryRow,
    QuoteRow,
    ScreenResult,
    SectorDetail,
    SectorSummary,
    as_points,
    num,
)
from .session import QUERY1, yahoo

log = logging.getLogger(__name__)

_T = TypeVar("_T")
_R = TypeVar("_R")
# The token bucket still paces issuance, so this cannot outrun the rate limit. What
# fanning out removes is round-trip latency stacking up behind the pacer: eleven
# sector documents used to cost eleven round trips end to end instead of one.
_FANOUT = 8


def _fan_out(fn: Callable[[_T], _R], items: list[_T]) -> list[_R]:
    """Map ``fn`` over ``items`` concurrently, preserving order."""
    if len(items) < 2:
        return [fn(i) for i in items]
    with ThreadPoolExecutor(max_workers=min(len(items), _FANOUT)) as pool:
        return list(pool.map(fn, items))

# The sector document is mostly structure (description, industry list, weights), but it
# also carries prices. Cached for hours it made the whole sector table hours stale, so
# the document is refreshed often and its price columns are overlaid from live quotes.
# The market grid subdivides each sector into its own largest companies, and takes
# them from the document it was already holding -- so the nesting costs no upstream
# request at all. A dozen is as many names as the largest tile can label legibly.
MOSAIC_COMPANIES = 12

SECTOR_TTL = 10 * 60
SCREEN_TTL = 5 * 60
UNIVERSE_TTL = 5 * 60

# Yahoo's own slugs; the values are the industry slugs that belong to each sector.
SECTOR_KEYS: list[str] = sorted(SECTOR_INDUSTY_MAPPING_LC.keys())

PREDEFINED_NAMES: list[str] = list(PREDEFINED_SCREENER_QUERIES.keys())

_QUOTE_TYPE_BY_PREFIX = {"EQUITY": "EQUITY", "ETF": "ETF", "MUTUALFUND": "MUTUALFUND"}


def _title(key: str) -> str:
    return key.replace("-", " ").title()


def _normalize(value: str) -> str:
    """Collapse to alphanumerics so em-dashes, ampersands and spacing don't matter.

    Yahoo's display names and its URL slugs disagree on punctuation
    ("Software-Infrastructure" vs "software\u2014infrastructure"), so both sides get
    reduced to a common form instead of guessing at slugification rules.
    """
    return "".join(ch for ch in value.lower() if ch.isalnum())


_INDUSTRY_SLUGS: dict[str, str] = {
    _normalize(slug): slug
    for slugs in SECTOR_INDUSTY_MAPPING_LC.values()
    for slug in slugs
}


def _industry_key(name: str) -> Optional[str]:
    return _INDUSTRY_SLUGS.get(_normalize(name))


def _weighted_change(companies: list[CompanyRow]) -> Optional[float]:
    """The sector's own day move is not returned by Yahoo; the cap-weighted mean of its
    top holdings is the closest honest proxy available from this payload."""
    pairs = [
        (c.change_percent, c.market_weight)
        for c in companies
        if c.change_percent is not None and c.market_weight
    ]
    total = sum(w for _, w in pairs)
    return sum(c * w for c, w in pairs) / total if total else None


def _parse_sector(data: dict, key: str) -> SectorDetail:
    overview = data.get("overview") or {}
    industries: list[IndustryRow] = []
    for row in data.get("industries") or []:
        name = row.get("name")
        if not name or name == "All Industries":
            continue
        industries.append(
            IndustryRow(
                key=_industry_key(name),
                name=name,
                symbol=row.get("symbol"),
                change_percent=as_points(row.get("regMarketChangePercent")),
                ytd_return=num(row.get("ytdReturn")),
                market_weight=num(row.get("marketWeight")),
            )
        )

    companies = [CompanyRow.from_yahoo(c) for c in data.get("topCompanies") or []]
    change = _weighted_change(companies)

    return SectorDetail(
        key=data.get("key") or key,
        name=data.get("name") or _title(key),
        symbol=data.get("symbol"),
        description=overview.get("description"),
        market_cap=num(overview.get("marketCap")),
        market_weight=num(overview.get("marketWeight")),
        companies_count=overview.get("companiesCount"),
        industries_count=overview.get("industriesCount"),
        employee_count=num(overview.get("employeeCount")),
        change_percent=change,
        ytd_return=next((c.ytd_return for c in companies if c.ytd_return is not None), None),
        top_companies=companies,
        top_etfs=[EtfRow.from_yahoo(e) for e in data.get("topETFs") or []],
        top_mutual_funds=[EtfRow.from_yahoo(e) for e in data.get("topMutualFunds") or []],
        industries=industries,
    )


def _sector_doc(key: str, path: str) -> SectorDetail:
    def produce() -> dict:
        payload = yahoo.get(
            f"{QUERY1}/v1/finance/{path}/{key}",
            {"formatted": "false", "withReturns": "true"},
        )
        return _parse_sector(payload["data"], key).model_dump()

    return SectorDetail(**cache.fetch(f"{path}:{key}", SECTOR_TTL, produce))


def _apply_quotes(detail: SectorDetail, live: dict[str, QuoteRow]) -> SectorDetail:
    """Overlay live quotes onto a cached sector document.

    The document's own prices age with the cache entry; these columns are the ones a
    reader checks against a real quote, so they come from the 30-second quote path
    instead. ``as_of`` reports the exchange timestamp behind them.
    """
    stamps: list[float] = []
    for row in (*detail.top_companies, *detail.top_etfs, *detail.top_mutual_funds):
        q = live.get(row.symbol)
        if q is None:
            continue
        if q.price is not None:
            row.price = q.price
        if q.change_percent is not None:
            row.change_percent = q.change_percent
        if q.market_time is not None:
            stamps.append(q.market_time)
    detail.change_percent = _weighted_change(detail.top_companies)
    detail.as_of = max(stamps) if stamps else None
    return detail


def _live_symbols(detail: SectorDetail) -> list[str]:
    return [r.symbol for r in (*detail.top_companies, *detail.top_etfs)]


def get_sector(key: str) -> SectorDetail:
    detail = _sector_doc(key, "sectors")
    return _apply_quotes(detail, quote_map(_live_symbols(detail)))


def get_industry(key: str) -> SectorDetail:
    """Industries return the same document shape as sectors, one level down."""
    detail = _sector_doc(key, "industries")
    return _apply_quotes(detail, quote_map(_live_symbols(detail)))


def list_sectors() -> list[SectorSummary]:
    """All 11 GICS sectors. Each is cached individually, so a partial failure
    degrades to fewer tiles rather than an empty grid."""
    def load(key: str) -> Optional[SectorDetail]:
        try:
            return _sector_doc(key, "sectors")
        except Exception as exc:
            log.warning("sector %s unavailable: %s", key, exc)
            return None

    docs = [d for d in _fan_out(load, SECTOR_KEYS) if d is not None]

    # One batched refresh for every tile, so the grid costs a few requests rather than
    # one per sector -- and it warms the per-symbol cache each sector panel then reuses.
    live = quote_map([s for d in docs for s in _live_symbols(d)])

    def summarize(d: SectorDetail) -> SectorSummary:
        s = SectorSummary(
            **_apply_quotes(d, live).model_dump(include=set(SectorSummary.model_fields))
        )
        s.top_companies = sorted(
            s.top_companies, key=lambda c: c.market_weight or 0.0, reverse=True
        )[:MOSAIC_COMPANIES]
        return s

    return [summarize(d) for d in docs]


def _run_screen(body: dict, cache_key: str, ttl: int = SCREEN_TTL) -> ScreenResult:
    def produce() -> dict:
        payload = yahoo.post(f"{QUERY1}/v1/finance/screener", body, {"formatted": "false"})
        result = payload["finance"]["result"][0]
        quotes = [QuoteRow.from_yahoo(q) for q in result.get("quotes", [])]
        return ScreenResult(
            total=result.get("total", len(quotes)),
            count=len(quotes),
            quotes=quotes,
            as_of=_newest(quotes),
        ).model_dump()

    return ScreenResult(**cache.fetch(cache_key, ttl, produce))


def _and(*operands: dict) -> dict:
    return {"operator": "and", "operands": list(operands)}


def _op(operator: str, field: str, *values: Any) -> dict:
    return {"operator": operator, "operands": [field, *values]}


_US_EXCHANGES = {"operator": "or", "operands": [_op("eq", "exchange", "NMS"), _op("eq", "exchange", "NYQ")]}

# Four of Yahoo's canned screens do not do what their names say. Each was run live and
# the failure confirmed before being replaced; the rest are used as-is.
SCREEN_OVERRIDES: dict[str, dict] = {
    # Yahoo's version sorts small caps by volume, so the "gainers" list opened on rows
    # that were down 3-9%. Filter and sort on the day move the name promises.
    "small_cap_gainers": {
        "quoteType": "EQUITY",
        "sortField": "percentchange",
        "sortType": "DESC",
        "query": _and(
            _op("eq", "region", "us"),
            _op("btwn", "intradaymarketcap", 50_000_000, 2_000_000_000),
            _op("gt", "percentchange", 2),
            _op("gte", "intradayprice", 2),
            _op("gt", "dayvolume", 100_000),
        ),
    },
    # Yahoo's version has no market-cap filter at all and screens for EPS growth *below*
    # 15%, so it returned Intel, Tesla and Ford. Small and actually growing. Sorted by
    # volume rather than growth because Yahoo does not honour epsgrowth as a sort key --
    # asking for it returned closed-end funds in no discernible order.
    "aggressive_small_caps": {
        "quoteType": "EQUITY",
        "sortField": "dayvolume",
        "sortType": "DESC",
        "query": _and(
            _op("btwn", "intradaymarketcap", 50_000_000, 2_000_000_000),
            _op("gte", "epsgrowth.lasttwelvemonths", 25),
            _op("gt", "dayvolume", 100_000),
            _US_EXCHANGES,
        ),
    },
    # Short interest is only meaningful where there is a float to short and volume to
    # cover into; unfiltered, the list was dead micro-caps. Note this data is FINRA's
    # bi-monthly settlement figure and is roughly two weeks old by nature.
    "most_shorted_stocks": {
        "quoteType": "EQUITY",
        "sortField": "short_percentage_of_shares_outstanding.value",
        "sortType": "DESC",
        "query": _and(
            _op("eq", "region", "us"),
            _op("gt", "intradayprice", 5),
            _op("gte", "intradaymarketcap", 300_000_000),
            _op("gt", "avgdailyvol3m", 1_000_000),
        ),
    },
    # Yahoo sorts this one by expense ratio, which is a cost, not a performance.
    "top_performing_etfs": {
        "quoteType": "ETF",
        "sortField": "trailing_ytd_return",
        "sortType": "DESC",
        "query": _and(
            _op("eq", "region", "us"),
            _op("gt", "fundnetassets", 100_000_000),
            _op("gt", "intradayprice", 5),
        ),
    },
}


def predefined_screen(name: str, size: int = 25, offset: int = 0) -> ScreenResult:
    override = SCREEN_OVERRIDES.get(name)
    if override is not None:
        body = {
            "offset": offset,
            "size": size,
            "sortField": override["sortField"],
            "sortType": override["sortType"],
            "quoteType": override["quoteType"],
            "query": override["query"],
            "userId": "",
            "userIdType": "guid",
        }
        return _run_screen(body, f"predef:{name}:{size}:{offset}")

    if name not in PREDEFINED_SCREENER_QUERIES:
        raise KeyError(name)
    spec = PREDEFINED_SCREENER_QUERIES[name]
    query = spec["query"]
    quote_type = _QUOTE_TYPE_BY_PREFIX.get(type(query).__name__.replace("Query", "").upper())
    if quote_type is None:
        quote_type = {"EquityQuery": "EQUITY", "EtfQuery": "ETF", "FundQuery": "MUTUALFUND"}.get(
            type(query).__name__, "EQUITY"
        )
    body = {
        "offset": offset,
        "size": size,
        "sortField": spec.get("sortField", "percentchange"),
        "sortType": spec.get("sortType", "DESC"),
        "quoteType": quote_type,
        "query": query.to_dict(),
        "userId": "",
        "userIdType": "guid",
    }
    return _run_screen(body, f"predef:{name}:{size}:{offset}")


def custom_screen(
    query: dict,
    quote_type: str = "EQUITY",
    sort_field: str = "percentchange",
    sort_type: str = "DESC",
    size: int = 50,
    offset: int = 0,
    ttl: int = SCREEN_TTL,
) -> ScreenResult:
    body = {
        "offset": offset,
        "size": size,
        "sortField": sort_field,
        "sortType": sort_type,
        "quoteType": quote_type,
        "query": query,
        "userId": "",
        "userIdType": "guid",
    }
    import hashlib
    import json as _json

    digest = hashlib.sha1(_json.dumps(body, sort_keys=True).encode()).hexdigest()[:16]
    return _run_screen(body, f"screen:{digest}", ttl=ttl)


# Yahoo's ETF category names are Morningstar's and do not match its own sector names.
# Passing the sector name straight through returned zero ETFs for five of eleven
# sectors; each mapping below was checked against a live screener call.
ETF_CATEGORY: dict[str, str] = {
    "basic-materials": "Natural Resources",
    "communication-services": "Communications",
    "consumer-cyclical": "Consumer Cyclical",
    "consumer-defensive": "Consumer Defensive",
    "energy": "Equity Energy",
    "financial-services": "Financial",
    "healthcare": "Health",
    "industrials": "Industrials",
    "real-estate": "Real Estate",
    "technology": "Technology",
    "utilities": "Utilities",
}

# Sector names as the equity screener's `sector` field spells them.
SECTOR_SCREEN_NAME: dict[str, str] = {
    "basic-materials": "Basic Materials",
    "communication-services": "Communication Services",
    "consumer-cyclical": "Consumer Cyclical",
    "consumer-defensive": "Consumer Defensive",
    "energy": "Energy",
    "financial-services": "Financial Services",
    "healthcare": "Healthcare",
    "industrials": "Industrials",
    "real-estate": "Real Estate",
    "technology": "Technology",
    "utilities": "Utilities",
}

BROWSE_SORTS: dict[str, tuple[str, str]] = {
    "cap": ("intradaymarketcap", "DESC"),
    "assets": ("fundnetassets", "DESC"),
    "gainers": ("percentchange", "DESC"),
    "losers": ("percentchange", "ASC"),
    "volume": ("dayvolume", "DESC"),
    "expense": ("annualreportnetexpenseratio", "ASC"),
    "ytd": ("trailing_ytd_return", "DESC"),
}

_LIQUID_SORTS = {"gainers", "losers", "volume"}
_PAGE = 250
# A text search walks the universe largest-first. Four pages reaches past the point
# where market caps fall under ~$500M, which is deep enough that the cut is honest and
# shallow enough not to spend the whole rate-limit budget on one keystroke.
_SEARCH_PAGES = 4


def sector_etfs(sector_key: str, size: int = 25) -> ScreenResult:
    """ETFs whose Yahoo category matches a sector -- the sector->ETF drill-down."""
    return browse_sector(sector_key, kind="etfs", sort="assets", size=size)


def _browse_query(sector_key: str, kind: str) -> tuple[dict, str]:
    if kind == "etfs":
        category = ETF_CATEGORY.get(sector_key)
        if category is None:
            raise KeyError(sector_key)
        return (
            {
                "operator": "and",
                "operands": [
                    {"operator": "eq", "operands": ["categoryname", category]},
                    {"operator": "eq", "operands": ["region", "us"]},
                ],
            },
            "ETF",
        )
    name = SECTOR_SCREEN_NAME.get(sector_key)
    if name is None:
        raise KeyError(sector_key)
    return (
        {
            "operator": "and",
            "operands": [
                {"operator": "eq", "operands": ["sector", name]},
                {"operator": "eq", "operands": ["region", "us"]},
            ],
        },
        "EQUITY",
    )


def _universe_page(query: dict, quote_type: str, sort: tuple[str, str], offset: int) -> ScreenResult:
    return custom_screen(
        query,
        quote_type=quote_type,
        sort_field=sort[0],
        sort_type=sort[1],
        size=_PAGE,
        offset=offset,
        ttl=UNIVERSE_TTL,
    )


def browse_sector(
    sector_key: str,
    kind: str = "stocks",
    q: str = "",
    sort: str = "",
    size: int = 100,
    offset: int = 0,
) -> ScreenResult:
    """The full sector universe, not just the document's top fifty.

    Without ``q`` this is a straight page of the screener. With ``q`` it walks the
    universe largest-first and matches symbol or name, reporting how far it looked in
    ``scanned`` so the caller can say what was and was not searched.
    """
    query, quote_type = _browse_query(sector_key, kind)
    default = "assets" if kind == "etfs" else "cap"
    field = BROWSE_SORTS.get(sort or default, BROWSE_SORTS[default])

    if sort in _LIQUID_SORTS:
        # Ranking by day move over the whole universe otherwise surfaces untraded OTC
        # lines whose "gain" is one print. Searching and cap ranking stay unfiltered so
        # a name the user types by hand is still findable.
        query = _and(query, _op("gt", "intradayprice", 1), _op("gt", "dayvolume", 10_000))

    if not q.strip():
        page = custom_screen(
            query,
            quote_type=quote_type,
            sort_field=field[0],
            sort_type=field[1],
            size=min(size, _PAGE),
            offset=offset,
            ttl=UNIVERSE_TTL,
        )
        if kind == "etfs" and offset == 0 and (sort or default) == "assets":
            extra = _extra_etfs(sector_key, {r.symbol for r in page.quotes})
            page.quotes = sorted(
                page.quotes + extra, key=lambda r: r.net_assets or 0, reverse=True
            )[:size]
            page.total += len(extra)
            page.count = len(page.quotes)
            page.as_of = _newest(page.quotes)
        page.scanned = page.count
        return page

    needle = q.strip().lower()

    def page_at(offset: int) -> Optional[ScreenResult]:
        try:
            return _universe_page(query, quote_type, field, offset)
        except Exception as exc:
            log.warning("sector browse page at %d failed: %s", offset, exc)
            return None

    # The first page reports the universe size, which says how many more are worth
    # asking for -- a 61-ETF category should not cost four requests. The rest go out
    # together so a search waits on one round trip rather than four.
    first = page_at(0)
    if first is None:
        return ScreenResult(total=0, count=0, quotes=[], scanned=0)
    total = first.total
    wanted_pages = min(_SEARCH_PAGES, -(-total // _PAGE)) if total else 1
    rest = _fan_out(page_at, [n * _PAGE for n in range(1, wanted_pages)])

    pages = [p for p in (first, *rest) if p is not None]
    scanned = sum(p.count for p in pages)
    matches = [
        row
        for p in pages
        for row in p.quotes
        if needle in row.symbol.lower() or (row.name and needle in row.name.lower())
    ]

    if kind == "etfs":
        matched = {r.symbol for r in matches}
        matches += [
            r
            for r in _extra_etfs(sector_key, matched)
            if needle in r.symbol.lower() or (r.name and needle in r.name.lower())
        ]

    matches.sort(key=lambda r: (not r.symbol.lower().startswith(needle), r.symbol))
    return ScreenResult(
        total=total,
        count=len(matches),
        quotes=matches[:size],
        scanned=scanned,
        as_of=_newest(matches),
    )


def _extra_etfs(sector_key: str, exclude: set[str]) -> list[QuoteRow]:
    """The sector document's own top ETFs, minus the ones the category screen found.

    Yahoo picks those by holdings, so it catches funds filed under another Morningstar
    category -- AMLP sits under MLPs but is one of the largest energy funds there is.
    The category screen catches the long tail. Neither list alone is the sector's ETFs.
    """
    try:
        doc = _sector_doc(sector_key, "sectors")
    except Exception as exc:
        log.warning("top-ETF merge skipped for %s: %s", sector_key, exc)
        return []
    rows = [e for e in doc.top_etfs if e.symbol not in exclude]
    live = quote_map([e.symbol for e in rows])
    out = []
    for e in rows:
        q = live.get(e.symbol)
        out.append(
            QuoteRow(
                symbol=e.symbol,
                name=e.name,
                price=q.price if q else e.price,
                change_percent=q.change_percent if q else e.change_percent,
                volume=q.volume if q else None,
                exchange=q.exchange if q else None,
                market_time=q.market_time if q else None,
                market_state=q.market_state if q else None,
                quote_type="ETF",
                net_assets=e.net_assets,
                expense_ratio=e.expense_ratio,
                ytd_return=e.ytd_return,
            )
        )
    return out


def _newest(rows: list[QuoteRow]) -> Optional[float]:
    stamps = [r.market_time for r in rows if r.market_time is not None]
    return max(stamps) if stamps else None


QUOTE_TTL = 30
HISTORY_TTL = 5 * 60

# Default tracker bar; the user's own selection is stored in SQLite and overrides this.
DEFAULT_TRACKERS = [
    "^GSPC", "^IXIC", "^DJI", "^RUT", "^VIX",
    "BTC-USD", "ETH-USD", "GC=F", "CL=F", "EURUSD=X", "^TNX",
]


# Verified against Yahoo: 250 symbols in one v7/quote call is accepted.
_QUOTE_CHUNK = 200


def _quote_chunk(chunk: list[str]) -> list[dict]:
    try:
        payload = yahoo.get(
            f"{QUERY1}/v7/finance/quote", {"symbols": ",".join(chunk), "formatted": "false"}
        )
        return payload.get("quoteResponse", {}).get("result", [])
    except Exception as exc:
        log.warning("quote chunk failed (%s +%d more): %s", chunk[0], len(chunk) - 1, exc)
        return []


def quotes(symbols: list[str]) -> list[QuoteRow]:
    """Live quotes, cached per symbol.

    Caching per symbol rather than per request is what lets the sector grid warm 550
    symbols in three round trips and then serve every sector panel, watchlist and
    tracker that reuses them for free.
    """
    wanted = list(dict.fromkeys(s.upper() for s in symbols if s))
    if not wanted:
        return []

    have: dict[str, dict] = {}
    missing: list[str] = []
    for symbol in wanted:
        hit = cache.get(f"quote:{symbol}", QUOTE_TTL)
        if hit is None:
            missing.append(symbol)
        else:
            have[symbol] = hit

    chunks = [missing[i : i + _QUOTE_CHUNK] for i in range(0, len(missing), _QUOTE_CHUNK)]
    for chunk, rows in zip(chunks, _fan_out(_quote_chunk, chunks)):
        for raw in rows:
            row = QuoteRow.from_yahoo(raw).model_dump()
            cache.set(f"quote:{row['symbol']}", row)
            have[row["symbol"]] = row
        for symbol in chunk:
            if symbol not in have:
                stale = cache.get_stale(f"quote:{symbol}")
                if stale is not None:
                    have[symbol] = stale

    return [QuoteRow(**have[s]) for s in wanted if s in have]


def quote_map(symbols: list[str]) -> dict[str, QuoteRow]:
    return {q.symbol: q for q in quotes(symbols)}


def history(symbol: str, range_: str = "1mo", interval: str = "1d") -> dict[str, Any]:
    """Close-price series for charts and sparklines."""

    def produce() -> dict:
        payload = yahoo.get(
            f"{QUERY1}/v8/finance/chart/{symbol}",
            {"range": range_, "interval": interval},
            with_crumb=False,
        )
        result = payload["chart"]["result"][0]
        meta = result.get("meta", {})
        stamps = result.get("timestamp") or []
        quote = (result.get("indicators", {}).get("quote") or [{}])[0]
        closes = quote.get("close") or []
        points = [
            {"t": t, "c": c} for t, c in zip(stamps, closes) if c is not None
        ]
        return {
            "symbol": meta.get("symbol", symbol),
            "currency": meta.get("currency"),
            "previous_close": meta.get("chartPreviousClose"),
            "range": range_,
            "interval": interval,
            "points": points,
        }

    return cache.fetch(f"hist:{symbol}:{range_}:{interval}", HISTORY_TTL, produce)


def search(query: str, count: int = 10) -> list[dict[str, Any]]:
    """Symbol lookup for the command palette."""

    def produce() -> list[dict]:
        payload = yahoo.get(
            f"{QUERY1}/v1/finance/search",
            {"q": query, "quotesCount": count, "newsCount": 0, "listsCount": 0},
            with_crumb=False,
        )
        return [
            {
                "symbol": q.get("symbol"),
                "name": q.get("shortname") or q.get("longname"),
                "exchange": q.get("exchDisp"),
                "type": q.get("quoteType"),
            }
            for q in payload.get("quotes", [])
            if q.get("symbol")
        ]

    return cache.fetch(f"search:{query.lower()}:{count}", 3600, produce)


SPARK_TTL = 5 * 60
# Yahoo rejects more than 20 symbols per spark request with a 400.
_SPARK_CHUNK = 20


def sparks(symbols: list[str], range_: str = "1mo", interval: str = "1d") -> dict[str, Any]:
    """Close series for many symbols in one round trip, for inline sparklines.

    A per-symbol chart call would mean one request per table row, which the rate
    limiter would (correctly) throttle into uselessness.
    """
    if not symbols:
        return {}
    wanted = sorted({s.upper() for s in symbols})
    key = f"spark:{range_}:{interval}:{','.join(wanted)}"

    def fetch(chunk: list[str]) -> dict:
        try:
            return yahoo.get(
                f"{QUERY1}/v8/finance/spark",
                {"symbols": ",".join(chunk), "range": range_, "interval": interval},
                with_crumb=False,
            )
        except Exception as exc:
            # Sparklines are decoration; a failed chunk should cost that chunk's rows
            # their trend line, not blank the whole table.
            log.warning("spark chunk failed (%s): %s", chunk[0], exc)
            return {}

    def produce() -> dict:
        out: dict[str, Any] = {}
        chunks = [wanted[i : i + _SPARK_CHUNK] for i in range(0, len(wanted), _SPARK_CHUNK)]
        for payload in _fan_out(fetch, chunks):
            for symbol, data in (payload or {}).items():
                if not isinstance(data, dict):
                    continue
                closes = [c for c in (data.get("close") or []) if c is not None]
                if len(closes) < 2:
                    continue
                out[symbol] = {
                    "close": closes,
                    "previous_close": data.get("chartPreviousClose"),
                    "change_percent": data.get("fulldayChangePercent"),
                }
        return out

    return cache.fetch(key, SPARK_TTL, produce)
