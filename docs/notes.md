# Implementation notes

Details behind the README: how the data is fetched and normalized, and where things live.

## Reading the price chart

The dotted line is the close before the window opened. The line series is drawn
**green above that line and red below it**, so a day that is down overall still
shows the stretch where it traded up — a single colour for the whole series would
hide that. Candlestick mode swaps in per-bar open/close bodies, green when the bar
closed up and red when it closed down.

## Routes

Views are addressable, so a chart can be bookmarked:

```
#/                       market, sectors by weight
#/?sector=energy         a sector selected
#/?sector=technology&industry=semiconductors
#/?period=ytd           map coloured by return year to date
#/movers
#/watchlist
#/portfolio
#/s/NVDA                 ticker detail
```

`HashRouter` is deliberate — hash routes still resolve under a Tauri `file://`
origin, where history routing would not.

## Layout

```
backend/app/
  providers/session.py   shared Yahoo session: TLS impersonation, crumb, rate limiter
  providers/yahoo.py     sectors, industries, screeners, quotes, history
  providers/tickers.py   quoteSummary detail, OHLC candles, news
  providers/logos.py     company marks: proxied, cached, monogram fallback
  live.py                one shared Yahoo price stream, fanned out per page
  routers/stream.py      that stream as server-sent events
  cache.py               SQLite TTL cache, serves stale data when upstream fails
  store.py               your own state: trackers, watchlists, portfolio lots, saved screens
  portfolio.py           holdings with prices, FX into EUR and sectors attached
  benchmark.py           dated purchases vs the same money in a benchmark, daily
  models.py              normalized shapes; Yahoo payloads stop here
frontend/src/
  components/treemap.ts      squarified treemap + diverging fill
  components/Mosaic.tsx      sectors, each subdivided into its own companies
  components/Logo.tsx        a company mark, keyed by ticker
  components/PriceChart.tsx  baseline/candlestick series, spans, open reference line
  components/DataTable.tsx   sortable columns, clickable rows
  components/Sparkline.tsx   inline trend line, fed by one batched request
  symbol-context.tsx     lets any table cell open a ticker
  live.ts                one EventSource for the page, useLive() per component
  api.ts                 every backend call, base URL injected
  periods.ts             map periods: returns from sparks, sector roll-up
  portfolio.ts           value, P&L, weights; holdings reshaped for the sector map
```

## Notes on the data

Yahoo Finance is unofficial and rate-limits hard: plain HTTP gets `429`, so all
traffic goes through one `curl_cffi` session with a browser TLS fingerprint, paced
by a token bucket. Most JSON endpoints also need a `crumb` bound to the session
cookies. If Yahoo changes something, it breaks in `providers/`, not app-wide.

**Pacing.** The sustained rate is 2 requests/second; the burst is 12, sized to the
largest fan-out the app performs (the eleven sector documents behind the market
grid) so one user action never queues. Work that costs several requests — the
sector grid, quote batches, sparkline chunks, the pages a sector search walks —
issues them concurrently. Neither half helps alone: measured, fan-out at a burst of
5 was no faster at all, because the pacer, not the network, was the whole
bottleneck (a round trip is ~0.18 s against 0.50 s of pacer spacing). Together they
took a cold market grid from 6.8 s to 4.3 s. `FT_YAHOO_RATE_PER_SEC` and
`FT_YAHOO_BURST` move both if you want to trade risk for speed.

FastAPI serves sync endpoints on a threadpool, so these paths are shared across
concurrent requests. The session is created under a lock and its cookie jar is
shared (`curl_cffi` keeps a curl handle per thread, which is exactly the shape
needed); a rejected crumb refreshes once and the other callers take the
replacement, rather than each re-seeding. Twelve endpoints hit at once from a cold
cache perform exactly one crumb seed.

Units: every `change_percent` is in percent points; returns, weights and expense
ratios are ratios. Yahoo is inconsistent about this — the sector document reports
fund returns as ratios while `v7/quote` and the screener report the same figures in
points — so both directions are normalized in `models.py` (`as_points`, `as_ratio`).

**How fresh the numbers are.** US quotes come through with
`exchangeDataDelayedBy: 0`, so nothing here is on a 15-minute feed delay; staleness
is only ever this app's own caching. Quotes are cached 30 seconds, *per symbol*, so
one refresh serves every table that mentions a ticker. The sector document is
cached 10 minutes because it is mostly structure, and its price columns are
overlaid from the live quote path rather than served at the document's age — a
sector table used to be as old as the document behind it. Every payload carrying
prices reports `as_of`, the newest exchange timestamp behind it, and the UI shows it.

Screens are relabelled, and four are **rewritten**. Yahoo's canned
`small_cap_gainers` sorts small caps by volume, so it opened on stocks that were
down; `aggressive_small_caps` has no market-cap filter and screens for EPS growth
*below* 15%, so it returned Intel and Tesla; `most_shorted_stocks` has no liquidity
floor, so it returned untraded micro-caps; `top_performing_etfs` ranks by expense
ratio, which is a cost, not a performance. `SCREEN_OVERRIDES` in
`providers/yahoo.py` replaces those four and says why in each case. Short interest
is FINRA's twice-monthly figure and lags the price beside it by up to two weeks —
the UI says so.

Sector ETF lists come from two sources merged. Yahoo's ETF categories are
Morningstar's and do not match its own sector names — passing the sector name
through returned **zero ETFs for five of eleven sectors** — so `ETF_CATEGORY` maps
them, each mapping checked against a live call and pinned by a test. The sector
document's own top-ETF list is holdings-based and catches funds filed elsewhere
(AMLP is an MLP-category fund and one of the largest energy funds there is), so it
is merged in rather than chosen between.

Searching inside a sector walks the screener universe largest-first, four pages of
250, and matches on symbol or name. That is a bounded slice, not the whole tail, so
results say what was searched: "19 of 2,079 Technology companies, searched across
the 1,000 largest".

Sparklines come from `/v8/finance/spark`, which **rejects more than 20 symbols per
request**. `providers/yahoo.py` chunks around that; a 50-row table would otherwise
get a 400 and no trend lines at all.

**Company marks** are the one thing here that is not Yahoo. They come from a
ticker-keyed CDN and are proxied through `/api/logos/{symbol}` rather than linked from
the page: one origin, so they still render under a Tauri `file://` origin, and the
browser never tells a third party which tickers you look at. Each is fetched once and
kept in the same SQLite cache, misses included — an unknown ticker costs one request,
not one per render, and falls back to a monogram drawn from the symbol, so there is no
broken-image state. Misses are re-checked daily rather than monthly, so a name the
source adds later appears. `FT_LOGO_URL` points somewhere else, or at `""` to draw
monograms only and make the app fully offline past the market data itself.

The map's sector tiles are subdivided from the sector documents the grid already
loads, so the nesting costs no upstream request at all. Only the largest dozen names
are carried, and a tile stops subdividing when its companies would not fit legibly —
so a sub-tile's area is its share *of the names shown*, not of the whole sector. Each
tile's tooltip gives its real weight in the sector.

