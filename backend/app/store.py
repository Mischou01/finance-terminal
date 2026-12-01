"""User-owned state: tracker bar, watchlists, portfolio lots, saved screens.

Kept separate from :mod:`app.cache` -- cache entries are disposable and may be
cleared at any time, whereas these rows are the user's own data.
"""

import json
import sqlite3
import threading
from typing import Any, Optional

from .config import settings

_lock = threading.Lock()


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(settings.db_path, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init() -> None:
    with _lock, _connect() as conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS prefs (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        )
        conn.execute(
            "CREATE TABLE IF NOT EXISTS watchlists ("
            "  id INTEGER PRIMARY KEY AUTOINCREMENT,"
            "  name TEXT NOT NULL UNIQUE,"
            "  created_at REAL DEFAULT (unixepoch()))"
        )
        conn.execute(
            "CREATE TABLE IF NOT EXISTS watchlist_items ("
            "  watchlist_id INTEGER NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,"
            "  symbol TEXT NOT NULL,"
            "  position INTEGER NOT NULL DEFAULT 0,"
            "  note TEXT,"
            "  PRIMARY KEY (watchlist_id, symbol))"
        )
        # One row per purchase. ``cost`` is the total paid in the base currency, fees
        # and conversion included -- the figure a broker statement shows -- so P&L in
        # that currency needs no historical exchange rates.
        conn.execute(
            "CREATE TABLE IF NOT EXISTS lots ("
            "  id INTEGER PRIMARY KEY AUTOINCREMENT,"
            "  symbol TEXT NOT NULL,"
            "  shares REAL NOT NULL CHECK (shares > 0),"
            "  cost REAL NOT NULL CHECK (cost >= 0),"
            "  bought_on TEXT,"
            "  note TEXT,"
            "  created_at REAL DEFAULT (unixepoch()))"
        )
        conn.execute(
            "CREATE TABLE IF NOT EXISTS saved_screens ("
            "  id INTEGER PRIMARY KEY AUTOINCREMENT,"
            "  name TEXT NOT NULL UNIQUE,"
            "  body TEXT NOT NULL,"
            "  created_at REAL DEFAULT (unixepoch()))"
        )


def get_pref(key: str, default: Any = None) -> Any:
    with _lock, _connect() as conn:
        row = conn.execute("SELECT value FROM prefs WHERE key = ?", (key,)).fetchone()
    return json.loads(row["value"]) if row else default


def set_pref(key: str, value: Any) -> None:
    with _lock, _connect() as conn:
        conn.execute(
            "INSERT INTO prefs (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, json.dumps(value)),
        )


def list_watchlists() -> list[dict]:
    with _lock, _connect() as conn:
        lists = conn.execute("SELECT id, name FROM watchlists ORDER BY name").fetchall()
        out = []
        for row in lists:
            items = conn.execute(
                "SELECT symbol, note FROM watchlist_items WHERE watchlist_id = ? "
                "ORDER BY position, symbol",
                (row["id"],),
            ).fetchall()
            out.append(
                {
                    "id": row["id"],
                    "name": row["name"],
                    "symbols": [i["symbol"] for i in items],
                }
            )
        return out


def create_watchlist(name: str) -> int:
    with _lock, _connect() as conn:
        cur = conn.execute("INSERT INTO watchlists (name) VALUES (?)", (name,))
        return int(cur.lastrowid)


def delete_watchlist(list_id: int) -> None:
    with _lock, _connect() as conn:
        conn.execute("DELETE FROM watchlist_items WHERE watchlist_id = ?", (list_id,))
        conn.execute("DELETE FROM watchlists WHERE id = ?", (list_id,))


def add_symbol(list_id: int, symbol: str, note: Optional[str] = None) -> None:
    with _lock, _connect() as conn:
        pos = conn.execute(
            "SELECT COALESCE(MAX(position), -1) + 1 AS p FROM watchlist_items WHERE watchlist_id = ?",
            (list_id,),
        ).fetchone()["p"]
        conn.execute(
            "INSERT INTO watchlist_items (watchlist_id, symbol, position, note) VALUES (?,?,?,?) "
            "ON CONFLICT(watchlist_id, symbol) DO NOTHING",
            (list_id, symbol.upper(), pos, note),
        )


def remove_symbol(list_id: int, symbol: str) -> None:
    with _lock, _connect() as conn:
        conn.execute(
            "DELETE FROM watchlist_items WHERE watchlist_id = ? AND symbol = ?",
            (list_id, symbol.upper()),
        )


def list_lots() -> list[dict]:
    with _lock, _connect() as conn:
        rows = conn.execute(
            "SELECT id, symbol, shares, cost, bought_on, note FROM lots "
            "ORDER BY symbol, bought_on, id"
        ).fetchall()
    return [dict(r) for r in rows]


def add_lot(symbol: str, shares: float, cost: float, bought_on: Optional[str], note: Optional[str]) -> int:
    with _lock, _connect() as conn:
        cur = conn.execute(
            "INSERT INTO lots (symbol, shares, cost, bought_on, note) VALUES (?,?,?,?,?)",
            (symbol.upper(), shares, cost, bought_on, note),
        )
        return int(cur.lastrowid)


def delete_lot(lot_id: int) -> bool:
    with _lock, _connect() as conn:
        return conn.execute("DELETE FROM lots WHERE id = ?", (lot_id,)).rowcount > 0
