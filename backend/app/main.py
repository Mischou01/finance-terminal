import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.staticfiles import StaticFiles

from . import cache, store
from .live import hub
from .config import settings
from .routers import markets, portfolio, screener, sectors, stream, tickers, watchlists

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    cache.init()
    store.init()
    yield
    await hub.close()


app = FastAPI(title="Finance Terminal", version="0.1.0", lifespan=lifespan)
# The API holds the portfolio. Binding to loopback keeps other machines out, but not a
# web page whose domain re-resolves to 127.0.0.1 (DNS rebinding): the browser would
# then treat this API as that page's own origin. Such requests still carry the
# attacker's hostname, so only loopback names are served.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_hosts)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (
    sectors.router, screener.router, markets.router, portfolio.router,
    stream.router, tickers.router, watchlists.router,
):
    app.include_router(r)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "sectors": len(__import__("app.providers.yahoo", fromlist=["x"]).SECTOR_KEYS)}


@app.post("/api/cache/clear")
def clear_cache() -> dict:
    return {"cleared": cache.clear()}


# Serve the built UI from the API when a production build exists, so an installed
# launcher runs one process on one port instead of a dev server beside it. Mounted
# last so every /api route still wins; the UI uses hash routes, so index.html alone
# resolves the whole app.
_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if _DIST.is_dir():
    app.mount("/", StaticFiles(directory=_DIST, html=True), name="ui")
else:
    logging.getLogger(__name__).info("no frontend build at %s; API only", _DIST)
