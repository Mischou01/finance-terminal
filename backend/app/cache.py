"""SQLite TTL cache with stale-on-error fallback.

A 429 from Yahoo should degrade to slightly-old data, never a blank screen, so
``fetch`` falls back to an expired entry when the upstream call fails.
"""

import json
import logging
import sqlite3
import threading
import time
from typing import Any, Callable, Optional

from .config import settings

log = logging.getLogger(__name__)
_lock = threading.Lock()


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(settings.db_path, timeout=10)
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init() -> None:
    with _lock, _connect() as conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS cache ("
            "  key TEXT PRIMARY KEY,"
            "  value TEXT NOT NULL,"
            "  stored_at REAL NOT NULL)"
        )


def get(key: str, ttl: float) -> Optional[Any]:
    """Return the cached value if it is younger than ``ttl`` seconds."""
    row = _read(key)
    if row and time.time() - row[1] <= ttl:
        return row[0]
    return None


def get_stale(key: str) -> Optional[Any]:
    row = _read(key)
    return row[0] if row else None


def _read(key: str) -> Optional[tuple[Any, float]]:
    with _lock, _connect() as conn:
        cur = conn.execute("SELECT value, stored_at FROM cache WHERE key = ?", (key,))
        row = cur.fetchone()
    if not row:
        return None
    try:
        return json.loads(row[0]), row[1]
    except json.JSONDecodeError:
        return None


def set(key: str, value: Any) -> None:
    payload = json.dumps(value, default=str)
    with _lock, _connect() as conn:
        conn.execute(
            "INSERT INTO cache (key, value, stored_at) VALUES (?, ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value, stored_at=excluded.stored_at",
            (key, payload, time.time()),
        )


def fetch(key: str, ttl: float, producer: Callable[[], Any]) -> Any:
    """Cache-aside read. On upstream failure, serve stale data rather than erroring."""
    hit = get(key, ttl)
    if hit is not None:
        return hit
    try:
        value = producer()
    except Exception as exc:
        stale = get_stale(key)
        if stale is not None:
            log.warning("upstream failed for %s (%s); serving stale", key, exc)
            return stale
        raise
    set(key, value)
    return value


def clear() -> int:
    with _lock, _connect() as conn:
        cur = conn.execute("DELETE FROM cache")
        return cur.rowcount
