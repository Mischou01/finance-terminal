# Finance Terminal

A self-hosted market dashboard that runs on your own machine. It shows the market as a sector map, with screeners, ticker detail, watchlists and a portfolio tracker, all priced live.

![Sector map](docs/screenshots/market.png)

![Ticker detail](docs/screenshots/ticker.png)

## Features

- **Sector map:** all 11 GICS sectors sized by market cap and split into their largest companies. Recolour it by day, 1W, 1M, 3M, YTD or 1Y return, and drill into companies, ETFs and industries.
- **Ticker detail:** line or candlestick chart from 1D to MAX, key statistics, earnings history, analyst targets and recent news.
- **Movers:** gainers, losers, most active, most shorted and ETF screens.
- **Watchlists:** several named lists, updated live.
- **Portfolio:** your purchases valued live in EUR, with FX conversion, a sector breakdown and a comparison against an index fund bought on the same dates.
- **Live tape:** indices, crypto, metals, FX and yields.

## Stack

FastAPI + SQLite on the backend; React, TypeScript, Vite, Tailwind and Lightweight Charts on the frontend. Market data comes from Yahoo Finance.

## Getting started

Requirements: Python 3.12+ with [uv](https://docs.astral.sh/uv/), and [Bun](https://bun.sh).

```bash
cd backend  && uv venv && uv pip install -e ".[dev]"
cd frontend && bun install
```

Run:

```bash
./app.sh   # builds the UI if needed and serves everything on http://127.0.0.1:8000
./run.sh   # development: API on :8000, Vite with hot reload on :5173
```

On Linux, install the app launcher from the repo root:

```bash
sed "s|/path/to/finance|$PWD|" finance-terminal.desktop > ~/.local/share/applications/finance-terminal.desktop
```

## Tests

```bash
cd backend  && .venv/bin/python -m pytest          # offline
cd backend  && .venv/bin/python -m pytest -m live  # against the live API
cd frontend && bun test
```

## Privacy

Watchlists and purchases are stored only in `backend/data/finance.db`, which is git-ignored. The server listens only on localhost (127.0.0.1) and rejects requests addressed to any other host. The only thing sent out is the list of symbols to quote.

## Notes

This project uses Yahoo Finance's unofficial endpoints. It is not affiliated with Yahoo, and the endpoints can change without notice. Use it for personal purposes and in line with Yahoo's terms. See [docs/notes.md](docs/notes.md) for how the data is fetched and normalized, and [docs/roadmap.md](docs/roadmap.md) for what's planned.

## License

[MIT](LICENSE)
