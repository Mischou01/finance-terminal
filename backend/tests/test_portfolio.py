from types import SimpleNamespace

import pytest

from app import portfolio, store
from app.config import settings
from app.models import QuoteRow


@pytest.fixture(autouse=True)
def _db(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "db_path", tmp_path / "p.db")
    store.init()


def test_minor_units_convert_to_major():
    assert portfolio.split_currency("GBp") == ("GBP", 0.01)
    assert portfolio.split_currency("USD") == ("USD", 1.0)
    assert portfolio.split_currency(None) == (None, 1.0)


def test_aggregate_sums_lots_per_symbol():
    lots = [
        {"symbol": "AAPL", "shares": 2, "cost": 300},
        {"symbol": "SAP.DE", "shares": 1, "cost": 190},
        {"symbol": "AAPL", "shares": 1, "cost": 160},
    ]
    assert portfolio.aggregate(lots) == {
        "AAPL": {"symbol": "AAPL", "shares": 3, "cost": 460},
        "SAP.DE": {"symbol": "SAP.DE", "shares": 1, "cost": 190},
    }


def test_snapshot_prices_each_holding_into_base(monkeypatch):
    store.add_lot("AAPL", 2, 300, "2025-01-02", None)
    store.add_lot("VOD.L", 100, 90, None, None)
    store.add_lot("SAP.DE", 1, 190, None, None)
    store.add_lot("VWCE.DE", 3, 400, None, None)

    quotes = {
        "AAPL": QuoteRow(symbol="AAPL", price=200, change=2, currency="USD", quote_type="EQUITY"),
        "VOD.L": QuoteRow(symbol="VOD.L", price=100, currency="GBp", quote_type="EQUITY"),
        "SAP.DE": QuoteRow(symbol="SAP.DE", price=195, currency="EUR", quote_type="EQUITY"),
        "VWCE.DE": QuoteRow(symbol="VWCE.DE", price=165, currency="EUR", quote_type="ETF"),
        "USDEUR=X": QuoteRow(symbol="USDEUR=X", price=0.9),
        "GBPEUR=X": QuoteRow(symbol="GBPEUR=X", price=1.2),
    }
    monkeypatch.setattr(portfolio.yahoo, "quote_map", lambda syms: {s: quotes[s] for s in syms if s in quotes})
    profile = {"AAPL": "Technology", "VOD.L": "Communication Services", "SAP.DE": "Technology"}
    monkeypatch.setattr(
        portfolio.tickers, "detail",
        lambda s: SimpleNamespace(profile=SimpleNamespace(sector=profile[s])),
    )

    snap = portfolio.snapshot()
    by = {h["symbol"]: h for h in snap["holdings"]}
    assert snap["base"] == "EUR" and len(snap["lots"]) == 4
    assert by["AAPL"]["fx"] == pytest.approx(0.9)
    assert by["VOD.L"]["fx"] == pytest.approx(0.012)  # pence -> pounds -> euros
    assert by["SAP.DE"]["fx"] == 1.0
    assert by["VWCE.DE"]["sector"] == "Funds"  # funds are bucketed, not looked up
    assert by["AAPL"]["sector"] == "Technology"


def test_missing_rate_leaves_fx_unknown_not_one(monkeypatch):
    store.add_lot("7203.T", 100, 1500, None, None)
    monkeypatch.setattr(
        portfolio.yahoo, "quote_map",
        lambda syms: {"7203.T": QuoteRow(symbol="7203.T", price=2500, currency="JPY", quote_type="ETF")}
        if "7203.T" in syms else {},
    )
    [h] = portfolio.snapshot()["holdings"]
    assert h["fx"] is None


def test_lot_crud():
    lot = store.add_lot("msft", 1.5, 500, None, "test")
    assert store.list_lots()[0]["symbol"] == "MSFT"
    assert store.delete_lot(lot) and not store.delete_lot(lot)


def test_suggest_trims_until_search_answers_and_drops_futures(monkeypatch):
    results = {
        "NVI": [
            {"symbol": "SNVDA=F", "name": "fut", "exchange": "CME", "type": "FUTURE"},
            {"symbol": "NVDA", "name": "NVIDIA", "exchange": "NASDAQ", "type": "EQUITY"},
            {"symbol": "NVDA.TO", "name": "NVIDIA CDR", "exchange": "Toronto", "type": "EQUITY"},
        ],
    }
    seen = []
    monkeypatch.setattr(portfolio.yahoo, "search", lambda q, n: seen.append(q) or results.get(q, []))
    assert [s["symbol"] for s in portfolio.suggest("NVIDA")] == ["NVDA", "NVDA.TO"]
    assert seen == ["NVIDA", "NVID", "NVI"]
    assert portfolio.suggest("ZZZZ") == [] and seen[-1] == "ZZ"
