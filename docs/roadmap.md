# Roadmap

Ideas not yet built. Top picks first.

## Next

- **Live prices, rest of the app** — tape, watchlists and ticker header stream
  (`useLive`). Still static: the chart's last bar, sector and industry tables, Movers.
  The chart wants the tick folded into its last candle, not a new point per trade.
- **Benchmark, follow-ups** — record dividends received so payers are not
  understated; a per-holding chart (opening a row) instead of only the portfolio line.
- **Sector rotation** — the map now colours by period. Still to do: a table of sector
  ETFs (XLK, XLE…) by 1W / 1M / 3M / YTD return, showing which sectors lead. The map's
  sector figure is cap-weighted over its dozen largest names only; the ETFs would give
  the whole-sector number.

## Data

- **Global screens** — region switcher for Movers and sector browse. The screener's
  `region` means listing country, so `de` returns Apple on Frankfurt first: filter to
  each issuer's primary exchange and dedupe cross-listings. Sector documents (map,
  weights, industries) are US-only upstream and stay so.
- **Exchange hours strip** — which markets are open now, in local time.
- **Own history** — persist 1m bars for watchlist names to SQLite daily; Yahoo only
  keeps ~30 days of 1m data.

## Analysis

- **Chart tools** — % compare overlay, SMA/EMA, volume pane, earnings markers,
  pre/post-market toggle (`includePrePost` is currently off).
- **Peers & fundamentals** — peers from the ticker's industry document; income and
  balance-sheet history from quoteSummary.

## Workflow

- **Alerts** — price / % thresholds checked by the backend, desktop notifications
  (Tauri-portable).
- **Command verbs** — Ctrl K accepts `AAPL 5D`, `cmp AAPL MSFT`, `sector energy`.
