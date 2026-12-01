"""Normalized API shapes.

Yahoo wraps most numbers as ``{"raw": ..., "fmt": ...}`` even when ``formatted=false``
is requested, and its field names are inconsistent between endpoints. Everything is
flattened here at the provider boundary so routers and the frontend never see a raw
Yahoo payload -- that boundary is what keeps the upstream swappable.
"""

from typing import Any, Optional

from pydantic import BaseModel


def num(value: Any) -> Optional[float]:
    """Unwrap a Yahoo numeric, which may be a scalar or a {raw, fmt} envelope."""
    if isinstance(value, dict):
        value = value.get("raw")
    if isinstance(value, bool) or value is None:
        return None
    return float(value) if isinstance(value, (int, float)) else None


def as_points(value: Any) -> Optional[float]:
    """Convert a ratio-style change (-0.0054) to percent points (-0.54).

    Yahoo is inconsistent: the sector/industry documents express day moves as
    ratios while ``v7/quote`` and the screener already use percent points. Every
    ``change_percent`` in this API is normalized to percent points; ratio-valued
    fields (returns, weights, expense ratios) stay ratios.
    """
    raw = num(value)
    return None if raw is None else raw * 100.0


def as_ratio(value: Any) -> Optional[float]:
    """Convert a percent-point figure (28.2) to a ratio (0.282).

    The mirror of ``as_points``: ``v7/quote`` and the screener report fund returns and
    expense ratios in points while the sector document reports them as ratios, and this
    API keeps every one of those fields a ratio.
    """
    raw = num(value)
    return None if raw is None else raw / 100.0


def text(value: Any) -> Optional[str]:
    if isinstance(value, dict):
        return value.get("fmt") or value.get("longFmt")
    return value if isinstance(value, str) else None


class CompanyRow(BaseModel):
    symbol: str
    name: Optional[str] = None
    price: Optional[float] = None
    change_percent: Optional[float] = None
    market_cap: Optional[float] = None
    market_weight: Optional[float] = None
    ytd_return: Optional[float] = None
    target_price: Optional[float] = None
    rating: Optional[str] = None

    @classmethod
    def from_yahoo(cls, d: dict) -> "CompanyRow":
        return cls(
            symbol=d.get("symbol", "?"),
            name=d.get("name"),
            price=num(d.get("lastPrice")),
            change_percent=as_points(d.get("regMarketChangePercent")),
            market_cap=num(d.get("marketCap")),
            market_weight=num(d.get("marketWeight")),
            ytd_return=num(d.get("ytdReturn")),
            target_price=num(d.get("targetPrice")),
            rating=d.get("rating"),
        )


class EtfRow(BaseModel):
    symbol: str
    name: Optional[str] = None
    price: Optional[float] = None
    change_percent: Optional[float] = None
    net_assets: Optional[float] = None
    expense_ratio: Optional[float] = None
    ytd_return: Optional[float] = None

    @classmethod
    def from_yahoo(cls, d: dict) -> "EtfRow":
        return cls(
            symbol=d.get("symbol", "?"),
            name=d.get("name"),
            price=num(d.get("lastPrice")),
            change_percent=as_points(d.get("regMarketChangePercent")),
            net_assets=num(d.get("netAssets")),
            expense_ratio=num(d.get("expenseRatio")),
            ytd_return=num(d.get("ytdReturn")),
        )


class IndustryRow(BaseModel):
    key: Optional[str] = None
    name: str
    symbol: Optional[str] = None
    change_percent: Optional[float] = None
    ytd_return: Optional[float] = None
    market_weight: Optional[float] = None


class SectorSummary(BaseModel):
    key: str
    as_of: Optional[float] = None
    name: str
    symbol: Optional[str] = None
    market_cap: Optional[float] = None
    market_weight: Optional[float] = None
    companies_count: Optional[int] = None
    industries_count: Optional[int] = None
    employee_count: Optional[float] = None
    change_percent: Optional[float] = None
    ytd_return: Optional[float] = None
    # The market grid draws each sector as its own largest companies, so the summary
    # carries them. On a summary this is a slice; on a detail it is the whole list.
    top_companies: list[CompanyRow] = []


class SectorDetail(SectorSummary):
    description: Optional[str] = None
    top_etfs: list[EtfRow] = []
    top_mutual_funds: list[EtfRow] = []
    industries: list[IndustryRow] = []


class QuoteRow(BaseModel):
    """A row from the screener or a quote lookup."""

    symbol: str
    name: Optional[str] = None
    price: Optional[float] = None
    change: Optional[float] = None
    change_percent: Optional[float] = None
    volume: Optional[float] = None
    avg_volume: Optional[float] = None
    market_cap: Optional[float] = None
    pe_ratio: Optional[float] = None
    fifty_two_week_low: Optional[float] = None
    fifty_two_week_high: Optional[float] = None
    exchange: Optional[str] = None
    quote_type: Optional[str] = None
    currency: Optional[str] = None
    sector: Optional[str] = None
    market_time: Optional[float] = None
    market_state: Optional[str] = None
    # ETF-specific
    net_assets: Optional[float] = None
    expense_ratio: Optional[float] = None
    ytd_return: Optional[float] = None

    @classmethod
    def from_yahoo(cls, d: dict) -> "QuoteRow":
        return cls(
            symbol=d.get("symbol", "?"),
            name=d.get("longName") or d.get("shortName") or d.get("displayName"),
            price=num(d.get("regularMarketPrice")),
            change=num(d.get("regularMarketChange")),
            change_percent=num(d.get("regularMarketChangePercent")),
            volume=num(d.get("regularMarketVolume")),
            avg_volume=num(d.get("averageDailyVolume3Month")),
            market_cap=num(d.get("marketCap")),
            pe_ratio=num(d.get("trailingPE")),
            fifty_two_week_low=num(d.get("fiftyTwoWeekLow")),
            fifty_two_week_high=num(d.get("fiftyTwoWeekHigh")),
            exchange=d.get("fullExchangeName") or d.get("exchange"),
            quote_type=d.get("quoteType"),
            currency=d.get("currency"),
            sector=d.get("sector"),
            market_time=num(d.get("regularMarketTime")),
            market_state=d.get("marketState"),
            net_assets=num(d.get("netAssets")),
            expense_ratio=as_ratio(d.get("netExpenseRatio")),
            ytd_return=as_ratio(d.get("ytdReturn")),
        )


class ScreenResult(BaseModel):
    total: int
    count: int
    quotes: list[QuoteRow]
    as_of: Optional[float] = None
    # Set when a result is a filtered slice of a larger universe: how many rows were
    # actually looked at, so the UI can say "the 1000 largest of 2079" and not imply
    # it searched everything.
    scanned: Optional[int] = None


class TickerProfile(BaseModel):
    symbol: str
    name: Optional[str] = None
    exchange: Optional[str] = None
    currency: Optional[str] = None
    sector: Optional[str] = None
    industry: Optional[str] = None
    website: Optional[str] = None
    employees: Optional[float] = None
    summary: Optional[str] = None
    quote_type: Optional[str] = None


class TickerStats(BaseModel):
    price: Optional[float] = None
    change: Optional[float] = None
    change_percent: Optional[float] = None
    previous_close: Optional[float] = None
    open: Optional[float] = None
    day_low: Optional[float] = None
    day_high: Optional[float] = None
    week52_low: Optional[float] = None
    week52_high: Optional[float] = None
    volume: Optional[float] = None
    avg_volume: Optional[float] = None
    market_cap: Optional[float] = None
    trailing_pe: Optional[float] = None
    forward_pe: Optional[float] = None
    eps: Optional[float] = None
    beta: Optional[float] = None
    dividend_yield: Optional[float] = None
    profit_margin: Optional[float] = None
    revenue_growth: Optional[float] = None
    target_mean: Optional[float] = None
    target_low: Optional[float] = None
    target_high: Optional[float] = None
    recommendation: Optional[str] = None
    analyst_count: Optional[float] = None
    market_state: Optional[str] = None


class EarningsQuarter(BaseModel):
    """One reported quarter. ``surprise`` is a ratio (0.045 = a 4.5% beat)."""

    quarter: Optional[str] = None
    period: Optional[str] = None
    eps_actual: Optional[float] = None
    eps_estimate: Optional[float] = None
    eps_difference: Optional[float] = None
    surprise: Optional[float] = None


class EarningsEstimate(BaseModel):
    period: Optional[str] = None
    end_date: Optional[str] = None
    eps_avg: Optional[float] = None
    eps_low: Optional[float] = None
    eps_high: Optional[float] = None
    eps_year_ago: Optional[float] = None
    analysts: Optional[float] = None
    revenue_avg: Optional[float] = None
    revenue_growth: Optional[float] = None
    growth: Optional[float] = None


class NextEarnings(BaseModel):
    date: Optional[str] = None
    is_estimate: Optional[bool] = None
    eps_avg: Optional[float] = None
    eps_low: Optional[float] = None
    eps_high: Optional[float] = None
    revenue_avg: Optional[float] = None


class Extended(BaseModel):
    """Pre- or post-market print. ``stats.price`` stays the regular-session figure."""

    session: str
    price: float
    change: Optional[float] = None
    change_percent: Optional[float] = None
    time: Optional[float] = None


class Ratings(BaseModel):
    """Analyst opinion counts for one month."""

    strong_buy: int = 0
    buy: int = 0
    hold: int = 0
    sell: int = 0
    strong_sell: int = 0


class TickerDetail(BaseModel):
    profile: TickerProfile
    stats: TickerStats
    next_earnings: Optional[NextEarnings] = None
    earnings_history: list[EarningsQuarter] = []
    estimates: list[EarningsEstimate] = []
    extended: Optional[Extended] = None
    ratings: Optional[Ratings] = None
    ratings_prior: Optional[Ratings] = None
