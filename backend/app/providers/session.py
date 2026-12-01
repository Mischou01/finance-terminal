"""Shared Yahoo Finance HTTP session.

Yahoo returns 429 to ordinary HTTP clients regardless of headers; only a request
carrying a real browser TLS fingerprint gets through, which is why every call goes
through one ``curl_cffi`` session with ``impersonate`` set. Most JSON endpoints
additionally require a ``crumb`` tied to the session cookies -- without it they
answer 401. Both facts were verified against the live API.

All Yahoo traffic in this app must route through :data:`yahoo`; ad-hoc requests
bypass the shared rate limiter and will get the whole session banned.
"""

import logging
import threading
import time
from typing import Any, Optional

from curl_cffi import requests as cr

from ..config import settings

log = logging.getLogger(__name__)

QUERY1 = "https://query1.finance.yahoo.com"
QUERY2 = "https://query2.finance.yahoo.com"
_COOKIE_SEED = "https://fc.yahoo.com"
_CRUMB_URL = f"{QUERY1}/v1/test/getcrumb"


class YahooError(RuntimeError):
    pass


class _TokenBucket:
    """Global request pacer. The lock is held across the sleep so that waiting
    threads queue rather than all firing at once when tokens become available."""

    def __init__(self, rate: float, burst: int) -> None:
        self._rate = rate
        self._capacity = float(burst)
        self._tokens = float(burst)
        self._updated = time.monotonic()
        self._lock = threading.Lock()

    def take(self) -> None:
        with self._lock:
            while True:
                now = time.monotonic()
                self._tokens = min(
                    self._capacity, self._tokens + (now - self._updated) * self._rate
                )
                self._updated = now
                if self._tokens >= 1.0:
                    self._tokens -= 1.0
                    return
                time.sleep((1.0 - self._tokens) / self._rate)


class YahooSession:
    def __init__(self, impersonate: str = "chrome") -> None:
        self._impersonate = impersonate
        self._session: Optional[cr.Session] = None
        self._crumb: Optional[str] = None
        # Reentrant so crumb() can hold it across _ensure_session().
        self._lock = threading.RLock()
        self._bucket = _TokenBucket(settings.yahoo_rate_per_sec, settings.yahoo_burst)

    def _ensure_session(self) -> cr.Session:
        """One session for the whole process, shared across threads.

        ``curl_cffi.Session`` keeps a curl handle per thread but one cookie jar, which
        is what parallel callers need: the crumb is bound to those cookies. Two threads
        racing to build their own session would split the jar and invalidate it.
        """
        with self._lock:
            if self._session is None:
                self._session = cr.Session(impersonate=self._impersonate, timeout=30)
            return self._session

    def crumb(self, refresh_from: Optional[str] = None) -> str:
        """The cached crumb, seeding cookies and fetching one if there is none.

        ``refresh_from`` is the crumb a caller just had rejected. If another thread has
        already replaced it, that replacement is returned rather than re-seeding --
        otherwise a batch of parallel requests hitting one expired crumb would each
        fetch a new one.
        """
        with self._lock:
            if self._crumb and self._crumb != refresh_from:
                return self._crumb
            force = refresh_from is not None
            session = self._ensure_session()
            if force:
                session.cookies.clear()
            self._bucket.take()
            session.get(_COOKIE_SEED)  # seeds the cookies the crumb is bound to
            self._bucket.take()
            resp = session.get(_CRUMB_URL)
            token = (resp.text or "").strip()
            if resp.status_code != 200 or not token or "<" in token:
                raise YahooError(f"could not obtain crumb (HTTP {resp.status_code})")
            self._crumb = token
            log.info("obtained Yahoo crumb")
            return token

    def request(
        self,
        method: str,
        url: str,
        *,
        params: Optional[dict] = None,
        json_body: Optional[Any] = None,
        with_crumb: bool = True,
    ) -> Any:
        params = dict(params or {})
        params.setdefault("lang", "en-US")
        params.setdefault("region", "US")
        last_error: Optional[str] = None

        for attempt in range(settings.yahoo_max_retries):
            if with_crumb:
                params["crumb"] = self.crumb()
            self._bucket.take()
            session = self._ensure_session()
            kwargs: dict[str, Any] = {"params": params}
            if json_body is not None:
                kwargs["json"] = json_body
            try:
                resp = session.request(method, url, **kwargs)
            except Exception as exc:
                last_error = f"transport error: {exc}"
                time.sleep(2**attempt)
                continue

            if resp.status_code == 200:
                return resp.json()

            if resp.status_code == 401 and with_crumb:
                # Crumb went stale alongside the cookies; re-seed once and retry.
                last_error = "401 unauthorized"
                self.crumb(refresh_from=params.get("crumb"))
                continue

            if resp.status_code == 429:
                last_error = "429 rate limited"
                backoff = 2**attempt
                log.warning("Yahoo 429 on %s; backing off %ss", url, backoff)
                time.sleep(backoff)
                continue

            if resp.status_code >= 500:
                # Yahoo's edge returns intermittent 502s that succeed on the next try.
                last_error = f"{resp.status_code} upstream"
                time.sleep(2**attempt)
                continue

            raise YahooError(f"HTTP {resp.status_code} from {url}: {resp.text[:200]}")

        raise YahooError(f"exhausted retries for {url} ({last_error})")

    def get(self, url: str, params: Optional[dict] = None, with_crumb: bool = True) -> Any:
        return self.request("GET", url, params=params, with_crumb=with_crumb)

    def post(
        self, url: str, json_body: Any, params: Optional[dict] = None, with_crumb: bool = True
    ) -> Any:
        return self.request("POST", url, params=params, json_body=json_body, with_crumb=with_crumb)


yahoo = YahooSession()
