import time

import pytest

from app import cache


@pytest.fixture(autouse=True)
def _tmp_db(tmp_path, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "db_path", tmp_path / "t.db")
    cache.init()
    yield


def test_roundtrip_and_ttl():
    cache.set("k", {"a": 1})
    assert cache.get("k", ttl=60) == {"a": 1}
    assert cache.get("k", ttl=-1) is None  # expired
    assert cache.get_stale("k") == {"a": 1}


def test_fetch_populates_then_serves_from_cache():
    calls = []

    def producer():
        calls.append(1)
        return {"v": len(calls)}

    assert cache.fetch("x", 60, producer) == {"v": 1}
    assert cache.fetch("x", 60, producer) == {"v": 1}
    assert len(calls) == 1


def test_fetch_serves_stale_when_upstream_fails():
    cache.set("y", {"old": True})

    def boom():
        raise RuntimeError("429")

    # expired entry + failing upstream must degrade to stale, not raise
    assert cache.fetch("y", -1, boom) == {"old": True}


def test_fetch_raises_when_no_stale_available():
    def boom():
        raise RuntimeError("429")

    with pytest.raises(RuntimeError):
        cache.fetch("never-seen", 60, boom)
