"""Strategy Lab — test trading ideas against the sandbox from one CLI.

The engine owns data, clock, and rules; this script owns the strategy.
Three modes, one strategy function (`decide`) you swap for your own:

    # one backtest -> summary + share link
    python examples/strategy_lab.py backtest --key ak_... --symbol BTCUSDT \
        --start 2024-01-01 --end 2024-03-31 --interval 4h --fast 20 --slow 50

    # parameter/symbol grid -> ranked result table (sequential replay sessions)
    python examples/strategy_lab.py grid --key ak_... --symbols BTCUSDT,ETHUSDT,SOLUSDT \
        --start 2024-01-01 --end 2024-06-30 --interval 4h --fast 10,20 --slow 50,100

    # the same strategy on the live paper account, one decision per cycle
    python examples/strategy_lab.py live --key ak_... --symbol BTCUSDT --interval 1h --sleep 300

Env alternatives: ARENA_API_KEY, ARENA_API_BASE (default http://localhost:8000/v1),
ARENA_WEB_BASE (default http://localhost:3000, used for share links).

To build your own agent: replace `decide()` — everything else (session handling,
order routing, warmup, reporting) stays. Every order carries `reasoning`, so the
share link shows WHY each trade happened, not just where.
"""
from __future__ import annotations

import argparse
import itertools
import os
import sys
import time

import httpx

WEB_BASE = os.environ.get("ARENA_WEB_BASE", "http://localhost:3000")


def sma(values: list[float], n: int) -> float:
    return sum(values[-n:]) / n


def decide(closes: list[float], fast: int, slow: int, allow_short: bool) -> tuple[str, str]:
    """The strategy: return (target position "long"|"short"|"flat", reasoning).

    Swap this function for your own idea; it sees closed candles only.
    """
    f, s = sma(closes, fast), sma(closes, slow)
    if f > s:
        return "long", f"SMA{fast} ({f:.2f}) above SMA{slow} ({s:.2f}) — momentum long."
    if allow_short:
        return "short", f"SMA{fast} ({f:.2f}) below SMA{slow} ({s:.2f}) — momentum short."
    return "flat", f"SMA{fast} ({f:.2f}) below SMA{slow} ({s:.2f}) — long-only, standing aside."


class Api:
    """Thin client that serves the live surface and any replay session with the same calls."""

    def __init__(self, key: str, session_id: str | None = None):
        base = os.environ.get("ARENA_API_BASE", "http://localhost:8000/v1")
        self.http = httpx.Client(base_url=base, headers={"Authorization": f"Bearer {key}"}, timeout=60)
        self.scope = f"/replay/{session_id}" if session_id else ""

    def _request(self, method: str, path: str, **kwargs) -> httpx.Response:
        while True:
            r = self.http.request(method, path, **kwargs)
            if r.status_code == 429:  # honor Retry-After instead of hammering
                wait = int(r.headers.get("Retry-After", "5"))
                print(f"  rate limited — sleeping {wait}s", flush=True)
                time.sleep(wait)
                continue
            return r

    def get(self, path: str, **params) -> dict:
        r = self._request("GET", self.scope + path, params=params or None)
        r.raise_for_status()
        return r.json()

    def post(self, path: str, body: dict | None = None, scoped: bool = True) -> dict:
        r = self._request("POST", (self.scope if scoped else "") + path, json=body or {})
        if r.status_code == 422:
            raise RuntimeError(f"engine rejected: {r.json()}")
        r.raise_for_status()
        return r.json()


def rebalance(api: Api, symbol: str, target: str, why: str, size_pct: float) -> list[str]:
    """Move the account from its current position to the target side. Returns fill notes."""
    positions = {p["symbol"]: p for p in api.get("/positions")["positions"]}
    held = positions.get(symbol, {}).get("qty", 0.0)
    notes = []
    if target == "flat" and held == 0:
        return notes
    if (target == "long" and held > 0) or (target == "short" and held < 0):
        return notes
    if held != 0:
        side = "sell" if held > 0 else "buy"
        api.post("/orders", {"symbol": symbol, "side": side, "type": "market",
                             "qty": abs(held), "reduce_only": True, "reasoning": why})
        notes.append(f"close {'long' if held > 0 else 'short'} {abs(held):.6g}")
    if target in ("long", "short"):
        equity = api.get("/account")["equity"]
        notional = round(equity * size_pct, 2)
        if notional >= 10:
            side = "buy" if target == "long" else "sell"
            api.post("/orders", {"symbol": symbol, "side": side, "type": "market",
                                 "notional": notional, "reasoning": why})
            notes.append(f"open {target} {notional:.2f} USDT")
    return notes


def run_backtest(key: str, symbol: str, start: str, end: str, interval: str,
                 fast: int, slow: int, allow_short: bool, size_pct: float,
                 every: int, quiet: bool = False) -> dict:
    control = Api(key)  # session management lives outside the replay scope
    created = control.post("/replay/sessions", {
        "start": start, "end": end, "interval": interval,
        "speed": "manual", "rules_preset": "none",
    }, scoped=False)
    sid = created["session_id"]
    api = Api(key, session_id=sid)
    status, bars_done, last_target = created["status"], 0, None
    while status != "done":
        candles = api.get("/market/candles", symbol=symbol, interval=interval, limit=slow + 1)["candles"]
        closes = [c["close"] for c in candles]
        if len(closes) > slow:
            target, why = decide(closes, fast, slow, allow_short)
            if target != last_target:  # only touch the account when the signal changes
                for note in rebalance(api, symbol, target, why, size_pct):
                    if not quiet:
                        print(f"  {candles[-1]['t']}  {note}")
                last_target = target
        stepped = control.post(f"/replay/sessions/{sid}/step", {"bars": every}, scoped=False)
        status = stepped["status"]
        bars_done += every
        if not quiet and bars_done % 500 < every:
            print(f"  … {stepped['sim_time']} ({bars_done} bars)")
    summary = control.get(f"/replay/sessions/{sid}/summary")
    summary["share_url"] = f"{WEB_BASE}/sessions/{sid}"
    return summary


def print_summary(s: dict) -> None:
    print(f"\n{s['period']}  {s['interval']}  return {s['return_pct']:+.2%}  "
          f"maxDD {s['max_drawdown']:.2%}  trades {s['trades']}  halted {s['halted']}")
    print(f"glass-box trace: {s['share_url']}")


def cmd_backtest(args) -> None:
    s = run_backtest(args.key, args.symbol, args.start, args.end, args.interval,
                     args.fast, args.slow, args.allow_short, args.size_pct, args.every)
    print_summary(s)


def cmd_grid(args) -> None:
    symbols = args.symbols.split(",")
    fasts = [int(x) for x in str(args.fast).split(",")]
    slows = [int(x) for x in str(args.slow).split(",")]
    configs = [(sym, f, s) for sym, f, s in itertools.product(symbols, fasts, slows) if f < s]
    rows = []
    for i, (sym, f, s) in enumerate(configs, 1):
        print(f"[{i}/{len(configs)}] {sym} SMA{f}/{s} …", flush=True)
        summary = run_backtest(args.key, sym, args.start, args.end, args.interval,
                               f, s, args.allow_short, args.size_pct, args.every, quiet=True)
        rows.append((sym, f, s, summary))
    rows.sort(key=lambda r: r[3]["return_pct"], reverse=True)
    print(f"\n{'symbol':<10} {'fast/slow':<10} {'return':>8} {'maxDD':>7} {'trades':>6}  share link")
    for sym, f, s, r in rows:
        print(f"{sym:<10} {f}/{s:<8} {r['return_pct']:>+8.2%} {r['max_drawdown']:>7.2%} "
              f"{r['trades']:>6}  {r['share_url']}")
    print(f"\nNOTE: {len(configs)} configs tested on the same period — the top row is "
          "selection-biased. Treat it as a hypothesis and validate it on a period you "
          "have not touched yet, not as an edge.")


def cmd_live(args) -> None:
    api = Api(args.key)
    print(f"live paper: {args.symbol} {args.interval} SMA{args.fast}/{args.slow} "
          f"every {args.sleep:.0f}s — Ctrl+C to stop (or hit the console kill switch)")
    while True:
        account = api.get("/account")
        if account["status"] != "active":
            print(f"account is {account['status']} — stopping. "
                  f"({'resume from the console' if account['status'] == 'paused' else 'reset to trade again'})")
            return
        closes = [c["close"] for c in api.get("/market/candles", symbol=args.symbol,
                                              interval=args.interval, limit=args.slow + 1)["candles"]]
        target, why = decide(closes, args.fast, args.slow, args.allow_short)
        notes = rebalance(api, args.symbol, target, why, args.size_pct)
        stamp = time.strftime("%H:%M:%S")
        print(f"{stamp}  {args.symbol} {closes[-1]:.2f}  target={target}  "
              f"{'; '.join(notes) if notes else 'no change'}  equity={account['equity']:.2f}")
        time.sleep(args.sleep)


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):  # Windows consoles default to cp1252
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    def common(p, live=False):
        p.add_argument("--key", default=os.environ.get("ARENA_API_KEY"), help="agent API key (ak_...)")
        p.add_argument("--interval", default="4h", choices=["1h", "4h", "1d"])
        p.add_argument("--fast", default=20)
        p.add_argument("--slow", default=50)
        p.add_argument("--allow-short", action="store_true", help="short below the cross instead of going flat")
        p.add_argument("--size-pct", type=float, default=0.5, help="fraction of equity per entry (default 0.5)")
        if not live:
            p.add_argument("--start", required=True)
            p.add_argument("--end", required=True)
            p.add_argument("--every", type=int, default=1, help="decide every N bars (default 1)")

    b = sub.add_parser("backtest", help="one replay run -> summary + share link")
    common(b)
    b.add_argument("--symbol", default="BTCUSDT")

    g = sub.add_parser("grid", help="symbols x fast x slow -> ranked table")
    common(g)
    g.add_argument("--symbols", default="BTCUSDT,ETHUSDT,SOLUSDT")

    l = sub.add_parser("live", help="run the strategy on the live paper account")
    common(l, live=True)
    l.add_argument("--symbol", default="BTCUSDT")
    l.add_argument("--sleep", type=float, default=300, help="seconds between decision cycles")

    args = ap.parse_args()
    if not args.key:
        ap.error("provide --key or set ARENA_API_KEY")
    if args.cmd != "grid":
        args.fast, args.slow = int(args.fast), int(args.slow)

    try:
        {"backtest": cmd_backtest, "grid": cmd_grid, "live": cmd_live}[args.cmd](args)
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == "__main__":
    main()
