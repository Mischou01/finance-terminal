import asyncio
import json
import re

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse

from ..live import hub

router = APIRouter(prefix="/api", tags=["stream"])

_SYMBOL = re.compile(r"^[A-Z0-9.^=\-]{1,20}$")
MAX_SYMBOLS = 200
# Comments keep proxies from idling the connection out, and are how a closed tab is
# noticed: the write fails and the generator is torn down.
KEEPALIVE = 20


@router.get("/stream")
async def stream(symbols: str = Query(..., max_length=4000)) -> StreamingResponse:
    """Server-sent events, one ``data:`` line per tick for the requested symbols."""
    wanted = sorted({s.strip().upper() for s in symbols.split(",") if s.strip()})
    if not wanted or len(wanted) > MAX_SYMBOLS or not all(_SYMBOL.match(s) for s in wanted):
        raise HTTPException(400, f"give 1-{MAX_SYMBOLS} valid comma-separated symbols")

    queue = await hub.join(wanted)

    async def events():
        try:
            while True:
                try:
                    tick = await asyncio.wait_for(queue.get(), KEEPALIVE)
                except TimeoutError:
                    yield ": keepalive\n\n"
                    continue
                yield f"data: {json.dumps(tick)}\n\n"
        finally:
            await hub.leave(queue)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
