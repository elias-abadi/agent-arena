"""Sliding-window rate limit per agent API key (contract: 60 req/min REST).

Replay endpoints get their own, much larger budget — a backtest loop is the
primary workload and must not starve (or be starved by) live calls.
`ARENA_RATE_LIMIT_PER_MIN` / `ARENA_REPLAY_RATE_LIMIT_PER_MIN` override the
limits; 0 disables (useful in tests).
"""
from __future__ import annotations

import os
import threading
import time
from collections import deque
from datetime import date

from fastapi import HTTPException

WINDOW_S = 60.0

_lock = threading.Lock()
_hits: dict[str, deque] = {}
_sandbox_hits: dict[tuple[str, str], int] = {}
_auth_hits: dict[str, deque] = {}


def check(key_id: str, replay: bool = False, runner: bool = False) -> None:
    """Raise 429 (with Retry-After) once a key exceeds its per-minute budget.

    Live, replay, and runner requests use separate buckets and limits.
    """
    if runner:
        limit = int(os.environ.get("ARENA_RUNNER_RATE_LIMIT_PER_MIN", "6000"))
        bucket = f"{key_id}|runner"
    elif replay:
        limit = int(os.environ.get("ARENA_REPLAY_RATE_LIMIT_PER_MIN",
                                   os.environ.get("ARENA_RATE_LIMIT_PER_MIN", "6000")))
        bucket = f"{key_id}|replay"
    else:
        limit = int(os.environ.get("ARENA_RATE_LIMIT_PER_MIN", "60"))
        bucket = key_id
    if limit <= 0:
        return
    now = time.monotonic()
    with _lock:
        dq = _hits.setdefault(bucket, deque())
        while dq and dq[0] <= now - WINDOW_S:
            dq.popleft()
        if len(dq) >= limit:
            retry = max(int(dq[0] + WINDOW_S - now) + 1, 1)
            raise HTTPException(
                429,
                detail={"code": "rate_limited",
                        "message": f"rate limit {limit} requests/min per key exceeded"},
                headers={"Retry-After": str(retry)},
            )
        dq.append(now)


def check_auth(ip: str) -> None:
    """Brute-force guard: cap login/register attempts per IP (default 10 per 5 min)."""
    limit = int(os.environ.get("ARENA_AUTH_PER_5MIN", "10"))
    if limit <= 0:
        return
    window = 300.0
    now = time.monotonic()
    with _lock:
        dq = _auth_hits.setdefault(ip, deque())
        while dq and dq[0] <= now - window:
            dq.popleft()
        if len(dq) >= limit:
            retry = max(int(dq[0] + window - now) + 1, 1)
            raise HTTPException(
                429,
                detail={"code": "auth_rate_limited",
                        "message": f"too many auth attempts; retry in {retry}s"},
                headers={"Retry-After": str(retry)},
            )
        dq.append(now)


def check_sandbox(ip: str) -> None:
    """Daily per-IP limit for anonymous sandbox creation."""
    limit = int(os.environ.get("ARENA_SANDBOX_PER_DAY", "5"))
    if limit <= 0:
        return
    today = date.today().isoformat()
    key = (ip, today)
    with _lock:
        for stale_key in [item for item in _sandbox_hits if item[1] != today]:
            del _sandbox_hits[stale_key]
        count = _sandbox_hits.get(key, 0)
        if count >= limit:
            raise HTTPException(429, detail={"code": "sandbox_rate_limited",
                "message": f"sandbox creation limit ({limit}/day) exceeded"},
                headers={"Retry-After": "86400"})
        _sandbox_hits[key] = count + 1


def reset_for_tests() -> None:
    with _lock:
        _hits.clear()
        _sandbox_hits.clear()
        _auth_hits.clear()
