"""Replay engine: the simulated clock over historical data (pillar 1).

A replay session owns a dedicated paper account (accounts.mode='replay').
The clock (`sim_time`) advances either manually (step) or wall-clock-coupled
(speed 1x/10x/60x). Advancing processes every completed bar since the last
cursor: limit-order fills, equity marking, daily anchor + holding costs,
prop-rule checks, equity snapshots. Market data access is capped at sim_time —
the future does not exist inside a session.
"""
from __future__ import annotations

import time
from datetime import datetime, timezone

from . import db, events, history, market, paper

MAX_DAYS = 366
SPEEDS = {"manual": 0, "1x": 1, "10x": 10, "60x": 60}
def limits() -> dict:
    """Everything a client needs to offer a valid backtest time-range picker."""
    return {
        "symbols": [{"symbol": item["symbol"], "earliest": item["listed"]}
                    for item in market.SYMBOL_METADATA],
        "intervals": sorted(history.INTERVALS, key=history.INTERVALS.get),
        "speeds": list(SPEEDS),
        "rules_presets": ["none", "prop"],
        "max_days": MAX_DAYS,
        "latest": history.iso(_last_completed_month_end())[:10],
    }


class ReplayError(Exception):
    def __init__(self, code: str, message: str):
        self.code, self.message = code, message
        super().__init__(message)


def _parse_date(s: str) -> int:
    try:
        return int(datetime.strptime(s, "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp())
    except ValueError:
        raise ReplayError("bad_date", f"invalid date {s!r}, expected YYYY-MM-DD")


def _last_completed_month_end() -> int:
    now = datetime.now(timezone.utc)
    first_of_month = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return int(first_of_month.timestamp()) - 1


def create_session(agent: dict, *, start: str, end: str, interval: str,
                   speed: str, rules_preset: str, balance: float = paper.START_BALANCE) -> dict:
    if interval not in history.INTERVALS:
        raise ReplayError("bad_interval", "interval must be 1h|4h|1d")
    if speed not in SPEEDS:
        raise ReplayError("bad_speed", "speed must be manual|1x|10x|60x")
    if rules_preset not in ("prop", "none"):
        raise ReplayError("bad_preset", "rules_preset must be prop|none")
    if balance <= 0 or balance > 100_000_000:
        raise ReplayError("bad_balance", "balance must be between 0 and 100,000,000")
    start_ts, end_ts = _parse_date(start), _parse_date(end)
    end_ts = min(end_ts, _last_completed_month_end())
    if end_ts - start_ts < history.INTERVALS[interval]:
        raise ReplayError("bad_range", "range too short or entirely in the un-archived current month")
    if end_ts - start_ts > MAX_DAYS * 86400:
        raise ReplayError("bad_range", f"range longer than {MAX_DAYS} days")
    # fail fast if the mirror has no BTC data for the range
    probe = history.candles("BTCUSDT", interval, start_ts, start_ts + 7 * 86400)
    if not probe:
        raise ReplayError("no_data", "no historical data available for this range")

    account = paper.create_account(
        agent["id"], mode="replay", rules_preset=rules_preset, balance=balance
    )
    sid = db.new_id("rs")
    now_wall = time.time()
    db.execute(
        "INSERT INTO replay_sessions (id, agent_id, account_id, start_ts, end_ts, interval,"
        " speed, status, sim_cursor_ts, clock_anchor_wall, clock_anchor_sim, rules_preset, created_at)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (sid, agent["id"], account["id"], start_ts, end_ts, interval, speed,
         "running", start_ts, now_wall, start_ts, rules_preset, db.utcnow()),
    )
    db.execute("UPDATE accounts SET session_id=? WHERE id=?", (sid, account["id"]))
    return get(sid, agent["id"])


def get(session_id: str, agent_id: str) -> dict:
    s = db.one("SELECT * FROM replay_sessions WHERE id=? AND agent_id=?", (session_id, agent_id))
    if not s:
        raise ReplayError("not_found", "unknown replay session")
    return s


def list_for_agent(agent_id: str) -> list[dict]:
    return db.query("SELECT * FROM replay_sessions WHERE agent_id=? ORDER BY created_at DESC", (agent_id,))


def get_shared(session_id: str) -> dict:
    """Capability read (D18): possession of the unguessable session id is the permission.
    Sessions are only listed on owner/agent surfaces — sharing the id shares the run."""
    s = db.one("SELECT * FROM replay_sessions WHERE id=?", (session_id,))
    if not s:
        raise ReplayError("not_found", "unknown session")
    return s


def sim_time(s: dict) -> int:
    if SPEEDS[s["speed"]] == 0 or s["status"] != "running":
        return s["sim_cursor_ts"]
    t = int(s["clock_anchor_sim"] + (time.time() - s["clock_anchor_wall"]) * SPEEDS[s["speed"]])
    return min(t, s["end_ts"])


def advance(s: dict) -> dict:
    """Process all completed bars up to the current sim_time. Returns fresh session row."""
    target = sim_time(s)
    if target <= s["sim_cursor_ts"]:
        return s
    _process_bars(s, s["sim_cursor_ts"], target)
    status = "done" if target >= s["end_ts"] else s["status"]
    acc = db.one("SELECT status FROM accounts WHERE id=?", (s["account_id"],))
    if acc["status"] == "halted":
        status = "done"
    return _finish(s, target, status)


def step(s: dict, bars: int) -> dict:
    if SPEEDS[s["speed"]] != 0:
        raise ReplayError("not_manual", "step is only available for speed=manual")
    if s["status"] == "done":
        return s
    T = history.INTERVALS[s["interval"]]
    target = min(s["sim_cursor_ts"] + bars * T, s["end_ts"])
    _process_bars(s, s["sim_cursor_ts"], target)
    status = "done" if target >= s["end_ts"] else s["status"]
    acc = db.one("SELECT status FROM accounts WHERE id=?", (s["account_id"],))
    if acc["status"] == "halted":
        status = "done"
    return _finish(s, target, status)


def _finish(previous: dict, target: int, status: str) -> dict:
    db.execute("UPDATE replay_sessions SET sim_cursor_ts=?, status=? WHERE id=?",
               (target, status, previous["id"]))
    fresh = db.one("SELECT * FROM replay_sessions WHERE id=?", (previous["id"],))
    if previous["status"] != "done" and status == "done":
        events.emit(previous["agent_id"], "session_done", {
            "session_id": previous["id"], "return_pct": summary(fresh)["return_pct"],
        })
    return fresh


def set_paused(s: dict, paused: bool) -> dict:
    if s["status"] == "done":
        raise ReplayError("done", "session already finished")
    s = advance(s)
    if paused:
        db.execute("UPDATE replay_sessions SET status='paused' WHERE id=?", (s["id"],))
    else:
        db.execute("UPDATE replay_sessions SET status='running', clock_anchor_wall=?, clock_anchor_sim=? WHERE id=?",
                   (time.time(), s["sim_cursor_ts"], s["id"]))
    return db.one("SELECT * FROM replay_sessions WHERE id=?", (s["id"],))


def price_at(s: dict, symbol: str, at_ts: int | None = None) -> float:
    """Close of the last completed bar at or before sim_time."""
    t = at_ts if at_ts is not None else sim_time(s)
    T = history.INTERVALS[s["interval"]]
    last_open = ((t - T) // T) * T  # bar whose close (open+T) <= t
    history.ensure_range(symbol, s["interval"], s["start_ts"] - 7 * 86400, min(t, s["end_ts"]))
    row = db.one(
        "SELECT close FROM hist_candles WHERE symbol=? AND interval=? AND ts<=? ORDER BY ts DESC LIMIT 1",
        (symbol, s["interval"], last_open),
    )
    if not row:
        raise ReplayError("no_data", f"no {symbol} data at or before {history.iso(t)}")
    return row["close"]


def _process_bars(s: dict, from_ts: int, to_ts: int) -> None:
    """Replay every bar whose close time lies in (from_ts, to_ts]."""
    T = history.INTERVALS[s["interval"]]
    acc = db.one("SELECT * FROM accounts WHERE id=?", (s["account_id"],))
    if acc["status"] == "halted":
        return

    pos = {p["symbol"]: dict(p) for p in db.query(
        "SELECT * FROM positions WHERE account_id=? AND qty != 0", (acc["id"],))}
    open_limits = db.query(
        "SELECT * FROM orders WHERE account_id=? AND status='open' AND type='limit'", (acc["id"],))
    symbols = sorted(set(pos) | {o["symbol"] for o in open_limits})
    if not symbols:  # nothing marked, nothing to fill — just move the clock
        return

    bars: dict[str, dict[int, dict]] = {}
    for sym in symbols:
        bars[sym] = {c["ts"]: c for c in history.candles(sym, s["interval"], from_ts - T, to_ts)}
    last_close: dict[str, float] = {}
    for sym in symbols:
        try:
            last_close[sym] = price_at(s, sym, from_ts)
        except ReplayError:
            pass

    enforce_rules = s["rules_preset"] == "prop"
    snapshots: list[tuple[str, tuple]] = []
    bar_open = ((from_ts // T) * T)
    while bar_open + T <= to_ts:
        close_ts = bar_open + T
        # 1) limit fills inside this bar
        for o in list(open_limits):
            bar = bars.get(o["symbol"], {}).get(bar_open)
            if not bar:
                continue
            crossed = (o["side"] == "buy" and bar["low"] <= o["limit_price"]) or \
                      (o["side"] == "sell" and bar["high"] >= o["limit_price"])
            if crossed:
                paper.fill_at(o["id"], acc, o["symbol"], o["side"], o["qty"],
                              o["limit_price"], t=history.iso(close_ts), taker=False)
                acc = db.one("SELECT * FROM accounts WHERE id=?", (acc["id"],))
                pos = {p["symbol"]: dict(p) for p in db.query(
                    "SELECT * FROM positions WHERE account_id=? AND qty != 0", (acc["id"],))}
                open_limits.remove(o)
        # 2) mark equity at bar close
        for sym in symbols:
            bar = bars.get(sym, {}).get(bar_open)
            if bar:
                last_close[sym] = bar["close"]
        upnl = sum((last_close.get(p["symbol"], p["avg_entry"]) - p["avg_entry"]) * p["qty"]
                   for p in pos.values())
        eq = acc["balance"] + upnl
        # 3) daily anchor at the first bar close past 00:30 UTC of a new day
        d = datetime.fromtimestamp(close_ts, tz=timezone.utc)
        anchor_day = str(d.date()) if (d.hour, d.minute) >= (0, 30) else str(
            datetime.fromtimestamp(close_ts - 86400, tz=timezone.utc).date())
        if acc["day_anchor_date"] != anchor_day:
            gross = sum(abs(p["qty"]) * last_close.get(p["symbol"], p["avg_entry"]) for p in pos.values())
            cost = gross * paper.HOLDING_COST_PER_DAY if acc["day_anchor_date"] else 0.0
            db.execute("UPDATE accounts SET balance=balance-?, day_anchor_equity=?, day_anchor_date=? WHERE id=?",
                       (cost, eq - cost, anchor_day, acc["id"]))
            acc = db.one("SELECT * FROM accounts WHERE id=?", (acc["id"],))
            eq -= cost
        # 4) rules
        if enforce_rules:
            dd_used = max(0.0, (acc["start_balance"] - eq) / acc["start_balance"])
            if dd_used > acc["max_dd_used"]:
                db.execute("UPDATE accounts SET max_dd_used=? WHERE id=?", (dd_used, acc["id"]))
                acc = db.one("SELECT * FROM accounts WHERE id=?", (acc["id"],))
            anchor = acc["day_anchor_equity"] or acc["start_balance"]
            reason = None
            if dd_used >= paper.MAX_DRAWDOWN:
                reason = "breached the max-drawdown limit"
            elif (anchor - eq) / acc["start_balance"] >= paper.DAILY_LOSS:
                reason = "hit the daily-loss limit"
            if reason:
                db.execute("UPDATE accounts SET status='halted', halted_at=?, halt_reason=? WHERE id=?",
                           (history.iso(close_ts), reason, acc["id"]))
                db.execute("UPDATE orders SET status='canceled' WHERE account_id=? AND status='open'",
                           (acc["id"],))
                snapshots.append(("INSERT OR IGNORE INTO equity_snapshots VALUES (?,?,?)",
                                  (acc["id"], history.iso(close_ts), round(eq, 2))))
                break
        snapshots.append(("INSERT OR IGNORE INTO equity_snapshots VALUES (?,?,?)",
                          (acc["id"], history.iso(close_ts), round(eq, 2))))
        bar_open += T
    if snapshots:
        db.executemany(snapshots)


def place_order(s: dict, agent: dict, *, symbol: str, side: str, type_: str,
                qty: float | None, notional: float | None, limit_price: float | None,
                reduce_only: bool, reasoning: str | None) -> dict:
    s = advance(s)
    acc = db.one("SELECT * FROM accounts WHERE id=?", (s["account_id"],))
    if acc["status"] == "halted":
        raise ReplayError("halted", "replay account is halted")
    if s["status"] == "done":
        raise ReplayError("done", "session has reached its end date")
    if symbol not in market.SYMBOLS:
        raise ReplayError("bad_symbol", f"unknown symbol {symbol}")
    price_now = price_at(s, symbol)
    if qty is None:
        if not notional:
            raise ReplayError("bad_order", "provide qty or notional")
        qty = notional / price_now
    if qty * price_now < paper.MIN_NOTIONAL:
        raise ReplayError("min_notional", f"order notional below {paper.MIN_NOTIONAL} USDT")

    signed = qty if side == "buy" else -qty
    p = db.one("SELECT * FROM positions WHERE account_id=? AND symbol=?", (acc["id"], symbol))
    cur_qty = p["qty"] if p else 0.0
    if reduce_only and abs(cur_qty + signed) > abs(cur_qty):
        raise ReplayError("reduce_only", "order would increase the position")
    if abs(cur_qty + signed) > abs(cur_qty):
        eq = _equity(s, acc); gross = _gross(s, acc)
        projected = gross - abs(cur_qty) * price_now + abs(cur_qty + signed) * price_now
        cap = (paper.LEVERAGE_CAPS.get(symbol, paper.DEFAULT_LEVERAGE)
               if s["rules_preset"] == "prop" else paper.MAX_BASE_LEVERAGE)
        if projected > eq * cap:
            raise ReplayError("leverage_cap", f"gross notional {projected:.0f} exceeds {cap}x equity")

    order_id = db.new_id("ord")
    t = history.iso(sim_time(s))
    db.execute(
        "INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, reduce_only,"
        " status, reasoning, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (order_id, acc["id"], symbol, side, type_, qty, limit_price, int(reduce_only), "open", reasoning, t),
    )
    if type_ == "market":
        paper.fill_at(order_id, acc, symbol, side, qty, price_now, t=t, taker=True)
    return db.one("SELECT * FROM orders WHERE id=?", (order_id,))


def _equity(s: dict, acc: dict) -> float:
    upnl = 0.0
    for p in db.query("SELECT * FROM positions WHERE account_id=? AND qty != 0", (acc["id"],)):
        upnl += (price_at(s, p["symbol"]) - p["avg_entry"]) * p["qty"]
    return acc["balance"] + upnl


def _gross(s: dict, acc: dict) -> float:
    return sum(abs(p["qty"]) * price_at(s, p["symbol"])
               for p in db.query("SELECT * FROM positions WHERE account_id=? AND qty != 0", (acc["id"],)))


def account_view(s: dict, agent: dict) -> dict:
    s = advance(s)
    acc = db.one("SELECT * FROM accounts WHERE id=?", (s["account_id"],))
    eq = _equity(s, acc)
    anchor = acc["day_anchor_equity"] or acc["start_balance"]
    return {
        "balance": round(acc["balance"], 2), "equity": round(eq, 2),
        "margin_used": round(_gross(s, acc), 2),
        "rules_preset": s["rules_preset"], "rule_state": None if s["rules_preset"] == "none" else {
            "dd_used": round(max(acc["max_dd_used"], (acc["start_balance"] - eq) / acc["start_balance"], 0.0), 4),
            "dd_limit": paper.MAX_DRAWDOWN,
            "daily_used": round(max(0.0, (anchor - eq) / acc["start_balance"]), 4),
            "daily_limit": paper.DAILY_LOSS,
            "halted_at": acc["halted_at"], "halt_reason": acc["halt_reason"],
        },
        "created_at": acc["created_at"], "status": acc["status"],
        "sim_time": history.iso(sim_time(s)), "session_status": s["status"],
    }


def summary(s: dict) -> dict:
    acc = db.one("SELECT * FROM accounts WHERE id=?", (s["account_id"],))
    snaps = db.query("SELECT equity FROM equity_snapshots WHERE account_id=? ORDER BY t", (acc["id"],))
    eq = [r["equity"] for r in snaps] or [acc["start_balance"]]
    peak, max_dd = eq[0], 0.0
    for v in eq:
        peak = max(peak, v)
        max_dd = max(max_dd, (peak - v) / acc["start_balance"])
    trades = db.one("SELECT COUNT(*) AS n FROM fills WHERE account_id=?", (acc["id"],))["n"]
    period = f"{history.iso(s['start_ts'])[:10]} → {history.iso(s['end_ts'])[:10]}"
    return {
        "session_id": s["id"], "period": period,
        "start": history.iso(s["start_ts"])[:10], "end": history.iso(s["end_ts"])[:10],
        "interval": s["interval"], "status": s["status"],
        "sim_time": history.iso(s["sim_cursor_ts"]),
        "rules_preset": s["rules_preset"],
        "return_pct": round(eq[-1] / acc["start_balance"] - 1, 4),
        "max_drawdown": round(max_dd, 4),
        "halted": acc["status"] == "halted",
        "trades": trades,
    }


def session_view(s: dict) -> dict:
    return {
        "session_id": s["id"], "status": s["status"], "speed": s["speed"],
        "interval": s["interval"], "rules_preset": s["rules_preset"],
        "start": history.iso(s["start_ts"]), "end": history.iso(s["end_ts"]),
        "sim_time": history.iso(sim_time(s)),
    }
