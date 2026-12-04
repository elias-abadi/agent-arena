"""Market data service.

Primary provider: Binance public REST (no API key needed). If unreachable
(offline dev, geo-block), falls back to a deterministic synthetic random walk
so the whole engine keeps working. Tickers cache 5s, candles 60s, and the
complete 24h market snapshot 30s.
"""
from __future__ import annotations

import math
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import httpx

SYMBOL_METADATA = [
    {"symbol": symbol, "asset_class": "crypto", "quote": "USDT", "listed": listed, "synth_base": synth_base}
    for symbol, listed, synth_base in (
        ("BTCUSDT", "2017-08-17", 62582.22),
        ("ETHUSDT", "2017-08-17", 1784.53),
        ("SXTUSDT", "2025-05-08", 0.00995),
        ("SOLUSDT", "2020-08-11", 75.04),
        ("ZECUSDT", "2019-03-21", 504.2),
        ("XRPUSDT", "2018-05-04", 1.0683),
        ("BNBUSDT", "2017-11-06", 569.67),
        ("TRXUSDT", "2018-06-11", 0.325),
        ("NEARUSDT", "2020-10-14", 1.986),
        ("ALLOUSDT", "2025-11-11", 0.3792),
        ("WLDUSDT", "2023-07-24", 0.4036),
        ("MUBUSDT", "2026-06-11", 967.84),
        ("DEXEUSDT", "2021-07-23", 41.727),
        ("TAOUSDT", "2024-04-11", 196.6),
        ("DOGEUSDT", "2019-07-05", 0.07216),
        ("SPCXUSDT", "2026-06-12", 138.84),
        ("OPNUSDT", "2026-03-05", 0.0626),
        ("UNIUSDT", "2020-09-17", 3.612),
        ("AAVEUSDT", "2020-10-15", 96.28),
        ("XAUTUSDT", "2026-03-26", 4022.57),
        ("SNDKUSDT", "2026-06-11", 1762.81),
        ("PEPEUSDT", "2023-05-05", 0.00000272),
        ("XLMUSDT", "2018-05-31", 0.1785),
        ("AVAXUSDT", "2020-09-22", 6.475),
        ("PAXGUSDT", "2020-08-28", 4018.7),
        ("ADAUSDT", "2018-04-17", 0.1585),
        ("SYNUSDT", "2023-02-22", 0.23085),
        ("SUIUSDT", "2023-05-03", 0.7307),
        ("LTCUSDT", "2017-12-13", 43.72),
        ("LUMIAUSDT", "2024-10-18", 0.0736),
        ("KITEUSDT", "2025-11-03", 0.1189),
        ("ZBTUSDT", "2025-10-17", 0.1333),
        ("ENAUSDT", "2024-04-02", 0.0826),
        ("SENTUSDT", "2026-01-22", 0.01362),
        ("LINKUSDT", "2019-01-16", 7.922),
        ("ARBUSDT", "2023-03-23", 0.0896),
        ("TREEUSDT", "2025-07-29", 0.0438),
        ("DODOUSDT", "2021-02-19", 0.01962),
        ("XECUSDT", "2021-09-03", 0.00000589),
        ("SKHYUSDT", "2026-07-13", 162.73),
        ("POLUSDT", "2024-09-13", 0.08392),
        ("XPLUSDT", "2025-09-25", 0.09005),
        ("JTOUSDT", "2023-12-07", 0.64),
        ("GRAMUSDT", "2026-07-02", 1.585),
        ("PUMPUSDT", "2025-09-11", 0.001421),
        ("DOTUSDT", "2020-08-18", 0.846),
        ("KAITOUSDT", "2025-02-20", 0.6686),
        ("HBARUSDT", "2019-09-29", 0.06598),
        ("CRVUSDT", "2020-08-15", 0.222),
        ("BCHUSDT", "2019-11-28", 236.2),
    )
]
SYMBOLS = [item["symbol"] for item in SYMBOL_METADATA]
SYMBOL_INDEX = {item["symbol"]: item for item in SYMBOL_METADATA}
INTERVALS = {"1h": 3600, "4h": 14400, "1d": 86400}

_BASE = "https://api.binance.com/api/v3"
_lock = threading.Lock()
_snapshot_lock = threading.Lock()
_ticker_cache: dict[str, tuple[float, float]] = {}   # symbol -> (price, fetched_at)
_candle_cache: dict[tuple, tuple[list, float]] = {}  # (sym, interval, limit) -> (data, fetched_at)
_tickers_24h_cache: tuple[dict, float] | None = None
_client = httpx.Client(timeout=5.0)
_synthetic_mode = False


def is_synthetic() -> bool:
    return _synthetic_mode


def public_symbols() -> list[dict]:
    """Symbol metadata for API responses — `synth_base` is an internal fallback value."""
    return [{k: v for k, v in item.items() if k != "synth_base"} for item in SYMBOL_METADATA]


def _synth_price(symbol: str, t: float | None = None) -> float:
    """Deterministic hourly random walk + intra-hour wobble, so prices move but replay-ably."""
    t = t or time.time()
    hour = int(t // 3600)
    rng = random.Random(f"synth|{symbol}|{hour}")
    base = SYMBOL_INDEX[symbol]["synth_base"]
    drift = sum(random.Random(f"synth|{symbol}|{h}").gauss(0, 0.004) for h in range(hour - 500, hour))
    wobble = math.sin(t / 137.0) * 0.001 + rng.gauss(0, 0.0005)
    return base * math.exp(drift) * (1 + wobble)


def ticker(symbol: str) -> float:
    global _synthetic_mode
    if symbol not in SYMBOL_INDEX:
        raise ValueError(f"unknown symbol {symbol}")
    now = time.time()
    with _lock:
        cached = _ticker_cache.get(symbol)
        if cached and now - cached[1] < 5:
            return cached[0]
    try:
        r = _client.get(f"{_BASE}/ticker/price", params={"symbol": symbol})
        r.raise_for_status()
        price = float(r.json()["price"])
        _synthetic_mode = False
    except Exception:
        price = _synth_price(symbol, now)
        _synthetic_mode = True
    with _lock:
        _ticker_cache[symbol] = (price, now)
    return price


def _ticker_24h(meta: dict) -> tuple[dict, str]:
    bars = candles(meta["symbol"], "1h", 25)
    window = bars[-24:]
    reference = bars[0]["close"]
    last = ticker(meta["symbol"])
    return ({
        "symbol": meta["symbol"], "asset_class": meta["asset_class"], "quote": meta["quote"],
        "last": last,
        "change_24h_pct": round(last / reference - 1, 6),
        "high_24h": max(bar["high"] for bar in window),
        "low_24h": min(bar["low"] for bar in window),
        "volume_24h_quote": round(sum(bar["close"] * bar["volume"] for bar in window), 2),
    }, bars[-1]["t"])


def tickers_24h() -> dict:
    """24h stats per listed symbol from the candle cache (contract v2.4).

    Uses the last 25 hourly bars: the oldest close is the 24h reference, the
    newest 24 bars provide high/low/volume. `last` is the engine's canonical
    price (live Binance, cached, or the synthetic fallback) so it always
    matches what the paper broker marks against. No extra external calls.
    """
    global _tickers_24h_cache
    now = time.time()
    with _lock:
        if _tickers_24h_cache and now - _tickers_24h_cache[1] < 30:
            return _tickers_24h_cache[0]
    with _snapshot_lock:
        now = time.time()
        with _lock:
            if _tickers_24h_cache and now - _tickers_24h_cache[1] < 30:
                return _tickers_24h_cache[0]
        with ThreadPoolExecutor(max_workers=10) as pool:
            rows = list(pool.map(_ticker_24h, SYMBOL_METADATA))
        result = {
            "tickers": [row[0] for row in rows],
            "as_of": max(row[1] for row in rows),
        }
        with _lock:
            _tickers_24h_cache = (result, now)
        return result


def candles(symbol: str, interval: str, limit: int = 500) -> list[dict]:
    """Returns [{t, open, high, low, close, volume}], oldest first, past data only."""
    if symbol not in SYMBOL_INDEX:
        raise ValueError(f"unknown symbol {symbol}")
    if interval not in INTERVALS:
        raise ValueError(f"unknown interval {interval}")
    key = (symbol, interval, limit)
    now = time.time()
    with _lock:
        cached = _candle_cache.get(key)
        if cached and now - cached[1] < 60:
            return cached[0]
    try:
        r = _client.get(f"{_BASE}/klines", params={"symbol": symbol, "interval": interval, "limit": limit})
        r.raise_for_status()
        data = [{
            "t": datetime.fromtimestamp(k[0] / 1000, tz=timezone.utc).isoformat().replace("+00:00", "Z"),
            "open": float(k[1]), "high": float(k[2]), "low": float(k[3]),
            "close": float(k[4]), "volume": float(k[5]),
        } for k in r.json()]
    except Exception:
        step = INTERVALS[interval]
        end = int(now // step) * step
        data = []
        for n in range(limit, 0, -1):
            ts = end - n * step
            o = _synth_price(symbol, ts)
            c = _synth_price(symbol, ts + step - 1)
            hi, lo = max(o, c) * 1.002, min(o, c) * 0.998
            data.append({
                "t": datetime.fromtimestamp(ts, tz=timezone.utc).isoformat().replace("+00:00", "Z"),
                "open": round(o, 6), "high": round(hi, 6), "low": round(lo, 6),
                "close": round(c, 6), "volume": round(random.Random(f"v|{symbol}|{ts}").uniform(1e3, 1e5), 2),
            })
    with _lock:
        _candle_cache[key] = (data, now)
    return data
