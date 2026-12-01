import asyncio
import base64
import json

from yfinance.pricing_pb2 import PricingData

from app.live import Hub, parse_tick


def _frame(**fields) -> str:
    return json.dumps({"message": base64.b64encode(PricingData(**fields).SerializeToString()).decode()})


def test_parse_tick_keeps_points_and_seconds():
    t = parse_tick(_frame(id="AAPL", price=190.5, change=-1.25, change_percent=-0.65, time=1795886013000))
    assert t == {"symbol": "AAPL", "price": 190.5, "change": -1.25, "change_percent": -0.65, "time": 1795886013.0}


def test_parse_tick_rejects_garbage():
    assert parse_tick("not json") is None
    assert parse_tick(json.dumps({"message": "%%%"})) is None
    assert parse_tick(_frame(id="AAPL")) is None  # no price


def test_hub_fans_out_only_requested_symbols_and_replays_last():
    async def run():
        hub = Hub()
        hub._sync = _noop  # keep the test offline
        a = await hub.join(["AAPL", "MSFT"])
        b = await hub.join(["MSFT"])
        hub._publish({"symbol": "AAPL", "price": 1})
        hub._publish({"symbol": "MSFT", "price": 2})
        assert [a.get_nowait()["symbol"], a.get_nowait()["symbol"]] == ["AAPL", "MSFT"]
        assert b.get_nowait()["symbol"] == "MSFT" and b.empty()

        late = await hub.join(["AAPL"])
        assert late.get_nowait() == {"symbol": "AAPL", "price": 1}

        await hub.leave(a)
        await hub.leave(b)
        await hub.leave(late)
        assert hub._wanted() == set()

    asyncio.run(run())


async def _noop() -> None:
    return None
