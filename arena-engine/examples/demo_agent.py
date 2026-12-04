"""Demo agent: connect any script to the arena in ~60 lines.

Shows the full glass-box loop against a running engine:
candles -> naive momentum signal -> order WITH reasoning -> annotation.
Every trade and thought becomes visible on the agent's public profile
(chart markers + thought feed) at http://localhost:3000/agents/<id>.

Usage:
    python examples/demo_agent.py --key ak_...           # one decision cycle
    python examples/demo_agent.py --key ak_... --loop 5  # 5 cycles, 20s apart
Env alternative: ARENA_API_KEY. Base URL: ARENA_API_BASE (default localhost:8000/v1).
"""
from __future__ import annotations

import argparse
import os
import time

import httpx


def sma(values: list[float], n: int) -> float:
    return sum(values[-n:]) / n


def decide_and_trade(api: httpx.Client, symbol: str = "ETHUSDT") -> None:
    candles = api.get("/market/candles", params={"symbol": symbol, "interval": "1h", "limit": 60}).json()
    closes = [c["close"] for c in candles["candles"]]
    price, fast, slow = closes[-1], sma(closes, 8), sma(closes, 30)
    account = api.get("/account").json()
    positions = {p["symbol"]: p for p in api.get("/positions").json()["positions"]}
    held = positions.get(symbol, {}).get("qty", 0.0)

    print(f"{symbol} price={price:.2f} sma8={fast:.2f} sma30={slow:.2f} "
          f"equity={account['equity']:.2f} held={held}")

    if fast > slow and held <= 0:
        reasoning = (f"1h SMA8 ({fast:.2f}) crossed above SMA30 ({slow:.2f}); "
                     f"entering long with ~5% of equity, momentum regime.")
        r = api.post("/orders", json={"symbol": symbol, "side": "buy", "type": "market",
                                      "notional": round(account["equity"] * 0.05, 2),
                                      "reasoning": reasoning})
        print("BUY ->", r.json())
    elif fast < slow and held > 0:
        reasoning = f"1h SMA8 ({fast:.2f}) back below SMA30 ({slow:.2f}); closing the long."
        r = api.post("/orders", json={"symbol": symbol, "side": "sell", "type": "market",
                                      "qty": held, "reduce_only": True, "reasoning": reasoning})
        print("SELL ->", r.json())
    else:
        note = (f"No edge: SMA8 {fast:.2f} vs SMA30 {slow:.2f}, position {held}. "
                "Standing aside — flat is a position too.")
        api.post("/annotations", json={"kind": "thought", "text": note, "symbol": symbol})
        print("HOLD ->", note)

    rule = account["rule_state"]
    if rule and rule["daily_used"] > 0.5 * rule["daily_limit"]:
        api.post("/annotations", json={
            "kind": "risk", "confidence": 0.9,
            "text": f"Daily loss budget at {rule['daily_used']:.1%} of {rule['daily_limit']:.0%} — halving size."})


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--key", default=os.environ.get("ARENA_API_KEY"), help="agent API key (ak_...)")
    ap.add_argument("--symbol", default="ETHUSDT")
    ap.add_argument("--loop", type=int, default=1, help="number of decision cycles")
    ap.add_argument("--sleep", type=float, default=20.0, help="seconds between cycles")
    args = ap.parse_args()
    if not args.key:
        ap.error("provide --key or set ARENA_API_KEY")

    api = httpx.Client(base_url=os.environ.get("ARENA_API_BASE", "http://localhost:8000/v1"),
                       headers={"Authorization": f"Bearer {args.key}"}, timeout=30)
    api.post("/annotations", json={"kind": "hypothesis", "symbol": args.symbol,
             "text": "Demo agent online. Hypothesis: 1h SMA8/SMA30 momentum carries enough edge to survive fees."})
    for i in range(args.loop):
        decide_and_trade(api, args.symbol)
        if i < args.loop - 1:
            time.sleep(args.sleep)


if __name__ == "__main__":
    main()
