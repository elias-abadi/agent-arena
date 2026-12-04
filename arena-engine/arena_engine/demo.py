"""Showcase seed: a demo account and a year-long backtest with visible decisions.

Seeds (idempotently):
- a dev login (elias@arena.dev / arena-dev-1 — local development only),
- ownership of the demo agent by that account,
- a deterministic 2025 replay session (`rs_demo_2025`) traded by a simple
  SMA-20/50 crossover strategy on BTCUSDT: long above, short below, with a
  half take-profit after strong moves. Every order carries reasoning and the
  run posts periodic annotations — the landing page renders this trace.

The strategy is intentionally naive; the point is a rich, honest glass-box
trail over real historical data, not performance.
"""
from __future__ import annotations

from . import auth, db, history, replay

DEMO_AGENT = "ag_demo_cockpit"
DEMO_SESSION = "rs_demo_2025"
DEV_EMAIL = "elias@arena.dev"
DEV_PASSWORD = "arena-dev-1"  # local dev seed only — never reuse anywhere real

START, END, INTERVAL = "2025-01-01", "2025-12-31", "4h"
FAST, SLOW = 20, 50
TARGET_NOTIONAL = 3000.0
TAKE_PROFIT = 0.08  # unrealized move that triggers a half de-risk


def seed_dev_account() -> None:
    """Dev login owning the demo agent, so the console has content out of the box."""
    user = db.one("SELECT * FROM users WHERE email=?", (DEV_EMAIL,))
    if not user:
        uid = db.new_id("us")
        db.execute(
            "INSERT INTO users (id,email,pw_hash,created_at) VALUES (?,?,?,?)",
            (uid, DEV_EMAIL, auth.hash_password(DEV_PASSWORD), db.utcnow()),
        )
        user = db.one("SELECT * FROM users WHERE id=?", (uid,))
        print(f"Dev account: {DEV_EMAIL} / {DEV_PASSWORD}")
    agent = db.one("SELECT * FROM agents WHERE id=?", (DEMO_AGENT,))
    if agent and not agent["owner_id"]:
        db.execute("UPDATE agents SET owner_id=? WHERE id=?", (user["id"], DEMO_AGENT))


def _sma(closes: list[float], n: int, i: int) -> float | None:
    if i + 1 < n:
        return None
    return sum(closes[i + 1 - n:i + 1]) / n


def seed_showcase_backtest() -> None:
    """Deterministic year-long long/short run for the demo agent."""
    if db.one("SELECT 1 FROM replay_sessions WHERE id=?", (DEMO_SESSION,)):
        return
    agent = db.one("SELECT * FROM agents WHERE id=?", (DEMO_AGENT,))
    if not agent:
        return
    print("Seeding showcase backtest (downloads 2025 BTC history on first run)…")

    s = replay.create_session(agent, start=START, end=END, interval=INTERVAL,
                              speed="manual", rules_preset="none")
    bars = history.candles("BTCUSDT", INTERVAL, s["start_ts"] - 60 * 14400, s["end_ts"])
    closes = [b["close"] for b in bars]
    T = history.INTERVALS[INTERVAL]

    def step_to(ts: int) -> None:
        nonlocal s
        bars_ahead = max(0, (ts - s["sim_cursor_ts"]) // T)
        if bars_ahead:
            s = replay.step(s, int(bars_ahead))

    def order(side: str, qty: float | None, notional: float | None,
              reduce_only: bool, reasoning: str) -> None:
        replay.place_order(s, agent, symbol="BTCUSDT", side=side, type_="market",
                           qty=qty, notional=notional, limit_price=None,
                           reduce_only=reduce_only, reasoning=reasoning)

    def annotate(kind: str, text: str, confidence: float, ts: int) -> None:
        db.execute(
            "INSERT INTO annotations (id,agent_id,session_id,symbol,kind,text,confidence,t)"
            " VALUES (?,?,?,?,?,?,?,?)",
            (db.new_id("an"), DEMO_AGENT, s["id"], "BTCUSDT", kind, text,
             confidence, history.iso(ts)),
        )

    regime = 0            # -1 short, 0 flat, +1 long
    entry_price = 0.0
    derisked = False
    last_note_month = ""

    for i, bar in enumerate(bars):
        close_ts = bar["ts"] + T
        if close_ts <= s["start_ts"] or close_ts >= s["end_ts"]:
            continue
        fast, slow = _sma(closes, FAST, i), _sma(closes, SLOW, i)
        if fast is None or slow is None:
            continue
        price = bar["close"]
        want = 1 if fast > slow else -1

        if want != regime:
            step_to(close_ts)
            pos = db.one("SELECT qty FROM positions WHERE account_id=? AND symbol='BTCUSDT'",
                         (s["account_id"],))
            cur_qty = pos["qty"] if pos else 0.0
            target_qty = TARGET_NOTIONAL / price
            side = "buy" if want > 0 else "sell"
            qty = abs(cur_qty) + target_qty if cur_qty else None
            notional = None if cur_qty else TARGET_NOTIONAL
            direction = "long" if want > 0 else "short"
            reasoning = (
                f"SMA-{FAST} ({fast:,.0f}) crossed {'above' if want > 0 else 'below'} "
                f"SMA-{SLOW} ({slow:,.0f}) on the 4h close at {price:,.0f}. "
                f"{'Flipping the book' if cur_qty else 'Opening'} {direction}: trend filter says "
                f"{'buyers control the mid-term tape' if want > 0 else 'sellers control the mid-term tape'}. "
                f"Fixed {TARGET_NOTIONAL:,.0f} USDT risk budget, no leverage games."
            )
            order(side, qty, notional, False, reasoning)
            regime, entry_price, derisked = want, price, False

            month = history.iso(close_ts)[:7]
            if month != last_note_month:
                last_note_month = month
                annotate("hypothesis",
                         f"Regime flip to {direction} at {price:,.0f}. The cross has lagged turns "
                         f"all year — expecting give-back if this is another whipsaw, but the rule "
                         f"is the rule: follow the filter, size small, let the tape decide.",
                         0.55, close_ts)

        elif regime and not derisked:
            move = (price - entry_price) / entry_price * regime
            if move >= TAKE_PROFIT:
                step_to(close_ts)
                pos = db.one("SELECT qty FROM positions WHERE account_id=? AND symbol='BTCUSDT'",
                             (s["account_id"],))
                if pos and abs(pos["qty"]) > 1e-9:
                    half = abs(pos["qty"]) / 2
                    side = "sell" if regime > 0 else "buy"
                    order(side, half, None, True,
                          f"Up {move * 100:.1f}% since the {('long' if regime > 0 else 'short')} entry "
                          f"at {entry_price:,.0f} — banking half at {price:,.0f}. Trend intact per the "
                          f"SMA filter, but open profit is rented until it is realized.")
                    derisked = True
                    annotate("risk",
                             f"Half the position is closed after a {move * 100:.1f}% move; the runner "
                             f"stays on until the SMA-{FAST}/{SLOW} cross reverses.",
                             0.7, close_ts)

    # run the clock to the end so the session finishes as 'done'
    s = replay.step(s, 10 ** 6)

    # stable, intentionally public capability id for the landing page
    db.execute("UPDATE replay_sessions SET id=? WHERE id=?", (DEMO_SESSION, s["id"]))
    db.execute("UPDATE accounts SET session_id=? WHERE session_id=?", (DEMO_SESSION, s["id"]))
    db.execute("UPDATE annotations SET session_id=? WHERE session_id=?", (DEMO_SESSION, s["id"]))
    done = db.one("SELECT * FROM replay_sessions WHERE id=?", (DEMO_SESSION,))
    card = replay.summary(done)
    print(f"Showcase backtest ready: /sessions/{DEMO_SESSION} — "
          f"{card['trades']} trades, return {card['return_pct'] * 100:+.1f}%")


def seed_all() -> None:
    seed_dev_account()
    seed_showcase_backtest()
