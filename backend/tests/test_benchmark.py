import pytest

from app.benchmark import as_of, compare

EUR = [("0000-01-01", 1.0)]


def test_as_of_takes_prior_close_and_clamps_before_start():
    s = [("2025-01-02", 10.0), ("2025-01-03", 11.0), ("2025-01-06", 12.0)]
    assert as_of(s, "2025-01-04") == 11.0  # Saturday -> Friday's close
    assert as_of(s, "2025-01-06") == 12.0
    assert as_of(s, "2024-12-31") == 10.0
    assert as_of([], "2025-01-01") is None


def test_compare_buys_benchmark_units_at_that_days_price_and_rate():
    prices = {
        "BENCH": [("2025-01-02", 100.0), ("2025-01-03", 110.0), ("2025-01-06", 120.0)],
        "AAA": [("2025-01-02", 50.0), ("2025-01-03", 50.0), ("2025-01-06", 75.0)],
        "USD": [("2025-01-02", 10.0), ("2025-01-06", 10.0)],
    }
    fx = {"BENCH": EUR, "AAA": EUR, "USD": [("2025-01-02", 0.5), ("2025-01-06", 0.8)]}
    lots = [
        {"symbol": "AAA", "shares": 2, "cost": 100, "bought_on": "2025-01-02"},
        {"symbol": "USD", "shares": 10, "cost": 50, "bought_on": "2025-01-02"},
        {"symbol": "AAA", "shares": 1, "cost": 55, "bought_on": "2025-01-04"},  # Saturday
        {"symbol": "AAA", "shares": 1, "cost": 60, "bought_on": None},
    ]
    r = compare(lots, prices, fx, "BENCH")
    by = {h["symbol"]: h for h in r["holdings"]}

    # 100 at 100 -> 1 unit; 55 on Saturday at Friday's 110 -> 0.5 units
    assert by["AAA"]["bench_units"] == pytest.approx(1.5)
    assert by["AAA"]["shares"] == 3 and by["AAA"]["cost"] == 155  # undated lot left out
    assert by["USD"]["bench_units"] == pytest.approx(0.5)
    assert r["undated"] == ["AAA"]

    last = r["series"][-1]
    assert last["day"] == "2025-01-06"
    assert last["invested"] == 205
    assert last["mine"] == pytest.approx(3 * 75 + 10 * 10 * 0.8)  # USD holding at that day's rate
    assert last["bench"] == pytest.approx(2.0 * 120)
    assert [p["day"] for p in r["series"]] == ["2025-01-02", "2025-01-03", "2025-01-06"]
    assert r["series"][0]["invested"] == 150  # the Saturday lot joins later


def test_compare_with_nothing_dated_is_empty():
    r = compare([{"symbol": "A", "shares": 1, "cost": 1, "bought_on": None}], {"B": [("2025-01-02", 1.0)]}, {"B": EUR}, "B")
    assert r["holdings"] == [] and r["series"] == [] and r["undated"] == ["A"]
