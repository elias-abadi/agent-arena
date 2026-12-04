"""Historical candles from the official Binance mirror (data.binance.vision).

Monthly kline zips are downloaded on demand, parsed and cached in SQLite
(`hist_candles`); `hist_months` remembers which months were fetched (including
404s for symbols that did not exist yet) so nothing is downloaded twice.
No API key required; replay sessions only need completed months.
"""
from __future__ import annotations

import csv
import io
import zipfile
from datetime import datetime, timezone

import httpx

from . import db

_BASE = "https://data.binance.vision/data/spot/monthly/klines"
INTERVALS = {"1h": 3600, "4h": 14400, "1d": 86400}

_client = httpx.Client(timeout=60.0, follow_redirects=True)


def _months_between(start_ts: int, end_ts: int) -> list[str]:
    d = datetime.fromtimestamp(start_ts, tz=timezone.utc).replace(day=1)
    end = datetime.fromtimestamp(end_ts, tz=timezone.utc)
    out = []
    while d <= end:
        out.append(f"{d.year:04d}-{d.month:02d}")
        d = d.replace(year=d.year + 1, month=1) if d.month == 12 else d.replace(month=d.month + 1)
    return out


def _fetch_month(symbol: str, interval: str, month: str) -> None:
    if db.one("SELECT 1 FROM hist_months WHERE symbol=? AND interval=? AND month=?",
              (symbol, interval, month)):
        return
    url = f"{_BASE}/{symbol}/{interval}/{symbol}-{interval}-{month}.zip"
    try:
        r = _client.get(url)
        if r.status_code == 404:
            db.execute("INSERT OR IGNORE INTO hist_months VALUES (?,?,?, 'missing')",
                       (symbol, interval, month))
            return
        r.raise_for_status()
    except httpx.HTTPError as e:
        raise RuntimeError(f"download failed for {url}: {e}") from e

    rows = []
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        with z.open(z.namelist()[0]) as f:
            for line in csv.reader(io.TextIOWrapper(f, encoding="utf-8")):
                if not line or not line[0].isdigit():
                    continue  # newer files carry a header row
                ts = int(line[0])
                if ts > 10**14:      # microseconds since 2025-01 datasets
                    ts //= 1_000_000
                elif ts > 10**11:    # milliseconds (classic format)
                    ts //= 1_000
                rows.append((symbol, interval, ts, float(line[1]), float(line[2]),
                             float(line[3]), float(line[4]), float(line[5])))
    stmts = [("INSERT OR IGNORE INTO hist_candles VALUES (?,?,?,?,?,?,?,?)", row) for row in rows]
    stmts.append(("INSERT OR IGNORE INTO hist_months VALUES (?,?,?, 'ok')", (symbol, interval, month)))
    db.executemany(stmts)


def ensure_range(symbol: str, interval: str, start_ts: int, end_ts: int) -> None:
    for month in _months_between(start_ts, end_ts):
        _fetch_month(symbol, interval, month)


def candles(symbol: str, interval: str, start_ts: int, end_ts: int,
            limit: int | None = None) -> list[dict]:
    """Bars with open time in [start_ts, end_ts], oldest first."""
    ensure_range(symbol, interval, start_ts, end_ts)
    sql = ("SELECT ts, open, high, low, close, volume FROM hist_candles"
           " WHERE symbol=? AND interval=? AND ts>=? AND ts<=? ORDER BY ts")
    rows = db.query(sql, (symbol, interval, start_ts, end_ts))
    if limit:
        rows = rows[-limit:]
    return rows


def iso(ts: int) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat().replace("+00:00", "Z")
