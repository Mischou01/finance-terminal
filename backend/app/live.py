"""Yahoo's streaming quotes, shared.

One upstream websocket serves every open page: each page registers the symbols it
shows, the hub subscribes upstream to the union, and every tick is fanned out to the
pages that asked for it. The connection exists only while someone is listening.

yfinance's own client reconnects poorly (a dropped socket leaves its listen loop
spinning on a closed connection), so only its protobuf schema is reused here.
"""

import asyncio
import base64
import json
import logging
import time
from typing import Any, Optional

from google.protobuf.json_format import MessageToDict
from websockets.asyncio.client import ClientConnection, connect
from yfinance.pricing_pb2 import PricingData

log = logging.getLogger(__name__)

URL = "wss://streamer.finance.yahoo.com/?version=2"
# Yahoo drops subscriptions that are not renewed; yfinance renews every 15 s.
RENEW_EVERY = 15
MAX_BACKOFF = 30
QUEUE_SIZE = 256


def parse_tick(raw: str) -> Optional[dict[str, Any]]:
    """Decode one stream frame into the fields the UI uses, or None if unusable.

    Day moves arrive in percent points, matching ``QuoteRow.change_percent``.
    """
    try:
        encoded = json.loads(raw).get("message", "")
        msg = PricingData()
        msg.ParseFromString(base64.b64decode(encoded))
        d = MessageToDict(msg, preserving_proto_field_name=True)
    except Exception:
        return None
    if not d.get("id") or d.get("price") is None:
        return None
    return {
        "symbol": d["id"],
        "price": d["price"],
        "change": d.get("change"),
        "change_percent": d.get("change_percent"),
        "time": int(d["time"]) / 1000 if d.get("time") else None,
    }


class Hub:
    def __init__(self) -> None:
        self._clients: dict[asyncio.Queue, frozenset[str]] = {}
        self._last: dict[str, dict] = {}
        self._ws: Optional[ClientConnection] = None
        self._sent: set[str] = set()
        self._task: Optional[asyncio.Task] = None

    def _wanted(self) -> set[str]:
        return set().union(*self._clients.values()) if self._clients else set()

    async def join(self, symbols: list[str]) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(QUEUE_SIZE)
        self._clients[q] = frozenset(symbols)
        # A page should not sit blank until the next trade; replay what is known.
        for s in symbols:
            if s in self._last:
                q.put_nowait(self._last[s])
        await self._sync()
        return q

    async def leave(self, q: asyncio.Queue) -> None:
        self._clients.pop(q, None)
        await self._sync()

    async def _sync(self) -> None:
        if self._clients and (self._task is None or self._task.done()):
            self._task = asyncio.create_task(self._run())
        elif self._ws is not None:
            await self._send_subscriptions()

    async def _send_subscriptions(self) -> None:
        wanted = self._wanted()
        dropped = self._sent - wanted
        try:
            if dropped:
                await self._ws.send(json.dumps({"unsubscribe": sorted(dropped)}))
            if wanted:
                await self._ws.send(json.dumps({"subscribe": sorted(wanted)}))
        except Exception as exc:
            log.debug("subscription send failed, reconnect will resend: %s", exc)
        self._sent = wanted

    def _publish(self, tick: dict) -> None:
        self._last[tick["symbol"]] = tick
        for q, symbols in self._clients.items():
            if tick["symbol"] in symbols:
                if q.full():
                    q.get_nowait()  # a stalled page loses its oldest tick, not the hub
                q.put_nowait(tick)

    async def _run(self) -> None:
        backoff = 1
        while self._clients:
            try:
                async with connect(URL, open_timeout=10) as ws:
                    self._ws, self._sent = ws, set()
                    await self._send_subscriptions()
                    renewed = time.monotonic()
                    backoff = 1
                    while self._clients:
                        try:
                            raw = await asyncio.wait_for(ws.recv(), RENEW_EVERY)
                        except TimeoutError:
                            raw = None
                        if raw is not None and (tick := parse_tick(raw)):
                            self._publish(tick)
                        if time.monotonic() - renewed >= RENEW_EVERY:
                            await self._send_subscriptions()
                            renewed = time.monotonic()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.warning("price stream dropped (%s); retrying in %ss", exc, backoff)
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, MAX_BACKOFF)
            finally:
                self._ws = None

    async def close(self) -> None:
        self._clients.clear()
        if self._task:
            self._task.cancel()


hub = Hub()
