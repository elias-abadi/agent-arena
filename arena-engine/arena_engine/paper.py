"""Shared paper execution and optional prop-guardrail engine."""

from __future__ import annotations
from datetime import datetime, time as dtime, timedelta, timezone
from . import db, events, market

FEE_PER_SIDE = 0.0004
SLIPPAGE = 0.0005
HOLDING_COST_PER_DAY = 0.0009
MAX_DRAWDOWN = 0.06
DAILY_LOSS = 0.03
DAILY_ANCHOR = dtime(0, 30)
LEVERAGE_CAPS = {"BTCUSDT": 5.0, "ETHUSDT": 5.0}
DEFAULT_LEVERAGE = 2.0
MAX_BASE_LEVERAGE = 10.0  # margin sanity limit that applies regardless of rules_preset
START_BALANCE = 10_000.0
MIN_NOTIONAL = 10.0
SNAPSHOT_EVERY_S = 300


class RuleViolation(Exception):
    def __init__(self, code: str, message: str):
        self.code, self.message = code, message
        super().__init__(message)


def create_account(
    agent_id: str,
    mode: str = "live",
    session_id: str | None = None,
    rules_preset: str = "none",
    balance: float = START_BALANCE,
) -> dict:
    if rules_preset not in ("none", "prop"):
        raise ValueError("rules_preset must be none|prop")
    aid = db.new_id("acc")
    db.execute(
        "INSERT INTO accounts (id,agent_id,mode,session_id,start_balance,balance,rules_preset,created_at) VALUES (?,?,?,?,?,?,?,?)",
        (aid, agent_id, mode, session_id, balance, balance, rules_preset, db.utcnow()),
    )
    return db.one("SELECT * FROM accounts WHERE id=?", (aid,))


def live_account(agent_id: str) -> dict | None:
    return db.one(
        "SELECT * FROM accounts WHERE agent_id=? AND mode='live'", (agent_id,)
    )


def positions(account_id: str) -> list[dict]:
    out = []
    for p in db.query(
        "SELECT * FROM positions WHERE account_id=? AND qty!=0", (account_id,)
    ):
        mark = market.ticker(p["symbol"])
        upnl = (mark - p["avg_entry"]) * p["qty"]
        out.append(
            {
                "symbol": p["symbol"],
                "qty": p["qty"],
                "entry_price": round(p["avg_entry"], 8),
                "mark_price": round(mark, 8),
                "unrealized_pnl": round(upnl, 2),
                "leverage": LEVERAGE_CAPS.get(p["symbol"], DEFAULT_LEVERAGE),
            }
        )
    return out


def equity(a: dict) -> float:
    return a["balance"] + sum(p["unrealized_pnl"] for p in positions(a["id"]))


def gross_notional(aid: str) -> float:
    return sum(abs(p["qty"]) * p["mark_price"] for p in positions(aid))


def rule_state(a: dict) -> dict | None:
    if a["rules_preset"] == "none":
        return None
    eq = equity(a)
    anchor = a["day_anchor_equity"] or a["start_balance"]
    return {
        "dd_used": round(
            max(a["max_dd_used"], (a["start_balance"] - eq) / a["start_balance"], 0), 4
        ),
        "dd_limit": MAX_DRAWDOWN,
        "daily_used": round(max(0, (anchor - eq) / a["start_balance"]), 4),
        "daily_limit": DAILY_LOSS,
        "halted_at": a["halted_at"],
        "halt_reason": a["halt_reason"],
    }


def account_view(a: dict) -> dict:
    return {
        "agent_id": a["agent_id"],
        "dashboard_url": f"/agents/{a['agent_id']}",
        "api_activity": db.agent_activity(a["agent_id"]),
        "balance": round(a["balance"], 2),
        "equity": round(equity(a), 2),
        "margin_used": round(gross_notional(a["id"]), 2),
        "status": a["status"],
        "rules_preset": a["rules_preset"],
        "rule_state": rule_state(a),
        "created_at": a["created_at"],
    }


def metrics(agent: dict, acc: dict | None) -> dict:
    """Cockpit metrics (engine-computed; the web only renders them)."""
    if acc:
        eq = equity(acc)
        start = acc["start_balance"]
        values = (
            [start]
            + [
                r["equity"]
                for r in db.query(
                    "SELECT equity FROM equity_snapshots WHERE account_id=? ORDER BY t",
                    (acc["id"],),
                )
            ]
            + [eq]
        )
        peak = values[0]
        maxdd = 0.0
        for v in values:
            peak = max(peak, v)
            maxdd = max(maxdd, (peak - v) / peak if peak else 0)
        trades = db.one(
            "SELECT COUNT(*) n FROM fills WHERE account_id=?", (acc["id"],)
        )["n"]
    else:
        eq = start = START_BALANCE
        maxdd = 0.0
        trades = 0
    created = datetime.fromisoformat(agent["created_at"].replace("Z", "+00:00"))
    return {
        "return_pct": round(eq / start - 1, 4),
        "max_drawdown": round(maxdd, 4),
        "trades": trades,
        "days_active": max((datetime.now(timezone.utc) - created).days, 0),
    }


def _roll(a: dict) -> dict:
    now = datetime.now(timezone.utc)
    day = now.date() if now.time() >= DAILY_ANCHOR else (now - timedelta(days=1)).date()
    if a["day_anchor_date"] != str(day):
        cost = (
            gross_notional(a["id"]) * HOLDING_COST_PER_DAY
            if a["day_anchor_date"]
            else 0
        )
        eq = equity(a) - cost
        db.execute(
            "UPDATE accounts SET balance=balance-?,day_anchor_equity=?,day_anchor_date=? WHERE id=?",
            (cost, eq, str(day), a["id"]),
        )
        a = db.one("SELECT * FROM accounts WHERE id=?", (a["id"],))
    return a


def mark(a: dict) -> dict:
    if a["status"] == "halted":
        return a
    a = _roll(a)
    eq = equity(a)
    dd = max(0, (a["start_balance"] - eq) / a["start_balance"])
    warning_crossed = a["max_dd_used"] < MAX_DRAWDOWN * 0.8 <= dd
    if dd > a["max_dd_used"]:
        db.execute("UPDATE accounts SET max_dd_used=? WHERE id=?", (dd, a["id"]))
        a = db.one("SELECT * FROM accounts WHERE id=?", (a["id"],))
    if a["rules_preset"] == "prop":
        if warning_crossed and not events.emitted_since_reset(a["agent_id"], "drawdown_warning"):
            events.emit(a["agent_id"], "drawdown_warning", {
                "dd_used": round(dd, 4), "dd_limit": MAX_DRAWDOWN,
            })
        anchor = a["day_anchor_equity"] or a["start_balance"]
        reason = None
        if dd >= MAX_DRAWDOWN:
            reason = "breached the max-drawdown limit"
        elif (anchor - eq) / a["start_balance"] >= DAILY_LOSS:
            reason = "hit the daily-loss limit"
        if reason:
            db.executemany(
                [
                    (
                        "UPDATE accounts SET status='halted',halted_at=?,halt_reason=? WHERE id=?",
                        (db.utcnow(), reason, a["id"]),
                    ),
                    (
                        "UPDATE orders SET status='canceled' WHERE account_id=? AND status='open'",
                        (a["id"],),
                    ),
                ]
            )
            events.emit(a["agent_id"], "halted", {"halt_reason": reason})
    _snapshot(a["id"], eq)
    return db.one("SELECT * FROM accounts WHERE id=?", (a["id"],))


def _snapshot(aid: str, eq: float) -> None:
    last = db.one(
        "SELECT t FROM equity_snapshots WHERE account_id=? ORDER BY t DESC LIMIT 1",
        (aid,),
    )
    now = datetime.now(timezone.utc)
    if (
        last
        and (
            now - datetime.fromisoformat(last["t"].replace("Z", "+00:00"))
        ).total_seconds()
        < SNAPSHOT_EVERY_S
    ):
        return
    db.execute(
        "INSERT OR IGNORE INTO equity_snapshots VALUES (?,?,?)",
        (aid, db.utcnow(), round(eq, 2)),
    )


def reset_account(a: dict, balance: float | None = None) -> dict:
    value = START_BALANCE if balance is None else balance
    if value <= 0:
        raise RuleViolation("bad_balance", "balance must be positive")
    db.executemany(
        [
            ("DELETE FROM fills WHERE account_id=?", (a["id"],)),
            ("DELETE FROM orders WHERE account_id=?", (a["id"],)),
            ("DELETE FROM positions WHERE account_id=?", (a["id"],)),
            ("DELETE FROM equity_snapshots WHERE account_id=?", (a["id"],)),
            (
                "DELETE FROM annotations WHERE agent_id=? AND session_id IS NULL",
                (a["agent_id"],),
            ),
            (
                "UPDATE accounts SET start_balance=?,balance=?,day_anchor_equity=NULL,day_anchor_date=NULL,status='active',halted_at=NULL,halt_reason=NULL,max_dd_used=0 WHERE id=?",
                (value, value, a["id"]),
            ),
        ]
    )
    events.emit(a["agent_id"], "reset")
    return db.one("SELECT * FROM accounts WHERE id=?", (a["id"],))


def pause_account(a: dict) -> dict:
    a = mark(a)
    if a["status"] == "halted":
        raise RuleViolation("halted", "account is halted; reset it before trading")
    if a["status"] == "active":
        db.executemany(
            [
                ("UPDATE accounts SET status='paused' WHERE id=?", (a["id"],)),
                (
                    "UPDATE orders SET status='canceled' WHERE account_id=? AND status='open'",
                    (a["id"],),
                ),
            ]
        )
        events.emit(a["agent_id"], "paused")
    return db.one("SELECT * FROM accounts WHERE id=?", (a["id"],))


def resume_account(a: dict) -> dict:
    if a["status"] == "halted":
        raise RuleViolation("halted", "account is halted; reset it before trading")
    if a["status"] == "paused":
        db.execute("UPDATE accounts SET status='active' WHERE id=?", (a["id"],))
        events.emit(a["agent_id"], "resumed")
    return mark(db.one("SELECT * FROM accounts WHERE id=?", (a["id"],)))


def place_order(
    a: dict,
    *,
    symbol: str,
    side: str,
    type_: str,
    qty: float | None,
    notional: float | None,
    limit_price: float | None,
    reduce_only: bool,
    reasoning: str | None,
) -> dict:
    a = mark(a)
    if a["status"] == "halted":
        raise RuleViolation("halted", "account is halted; reset it before trading")
    if a["status"] == "paused":
        raise RuleViolation("paused", "account is paused; resume it before trading")
    if symbol not in market.SYMBOLS:
        raise RuleViolation("bad_symbol", f"unknown symbol {symbol}")
    price = market.ticker(symbol)
    if qty is None:
        if not notional:
            raise RuleViolation("bad_order", "provide qty or notional")
        qty = notional / price
    if qty <= 0 or qty * price < MIN_NOTIONAL:
        raise RuleViolation("min_notional", f"order notional below {MIN_NOTIONAL} USDT")
    signed = qty if side == "buy" else -qty
    pos = db.one(
        "SELECT * FROM positions WHERE account_id=? AND symbol=?", (a["id"], symbol)
    )
    cur = pos["qty"] if pos else 0
    if reduce_only and abs(cur + signed) > abs(cur):
        raise RuleViolation("reduce_only", "order would increase the position")
    if abs(cur + signed) > abs(cur):
        projected = (
            gross_notional(a["id"]) - abs(cur) * price + abs(cur + signed) * price
        )
        cap = (
            LEVERAGE_CAPS.get(symbol, DEFAULT_LEVERAGE)
            if a["rules_preset"] == "prop"
            else MAX_BASE_LEVERAGE
        )
        if projected > equity(a) * cap:
            raise RuleViolation("leverage_cap", f"gross notional exceeds {cap}x equity")
    oid = db.new_id("ord")
    now = db.utcnow()
    db.execute(
        "INSERT INTO orders (id,account_id,symbol,side,type,qty,limit_price,reduce_only,status,reasoning,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (
            oid,
            a["id"],
            symbol,
            side,
            type_,
            qty,
            limit_price,
            int(reduce_only),
            "open",
            reasoning,
            now,
        ),
    )
    if type_ == "market":
        fill_at(oid, a, symbol, side, qty, price, taker=True)
    return db.one("SELECT * FROM orders WHERE id=?", (oid,))


def fill_at(
    oid: str,
    a: dict,
    symbol: str,
    side: str,
    qty: float,
    ref_price: float,
    t: str | None = None,
    taker: bool = True,
) -> None:
    first_live_fill = a["mode"] == "live" and db.one(
        "SELECT 1 FROM events WHERE agent_id=? AND type='first_fill' LIMIT 1",
        (a["agent_id"],),
    ) is None
    price = (
        ref_price * (1 + SLIPPAGE if side == "buy" else 1 - SLIPPAGE)
        if taker
        else ref_price
    )
    fee = qty * price * FEE_PER_SIDE
    signed = qty if side == "buy" else -qty
    pos = db.one(
        "SELECT * FROM positions WHERE account_id=? AND symbol=?", (a["id"], symbol)
    )
    cur, avg = (pos["qty"], pos["avg_entry"]) if pos else (0.0, 0.0)
    realized = 0.0
    if cur * signed < 0:
        closed = min(abs(signed), abs(cur))
        realized = (price - avg) * closed * (1 if cur > 0 else -1)
    new = cur + signed
    if cur * signed >= 0:
        newavg = (abs(cur) * avg + abs(signed) * price) / max(abs(new), 1e-12)
    elif abs(signed) > abs(cur):
        newavg = price
    else:
        newavg = avg
    now = t or db.utcnow()
    stmts = [
        (
            "INSERT INTO fills VALUES (?,?,?,?,?,?,?,?,?,?)",
            (
                db.new_id("fil"),
                oid,
                a["id"],
                symbol,
                side,
                qty,
                round(price, 8),
                round(fee, 6),
                round(realized, 6) if realized else None,
                now,
            ),
        ),
        ("UPDATE orders SET status='filled',filled_at=? WHERE id=?", (now, oid)),
        ("UPDATE accounts SET balance=balance+? WHERE id=?", (realized - fee, a["id"])),
    ]
    stmts.append(
        (
            "UPDATE positions SET qty=?,avg_entry=? WHERE account_id=? AND symbol=?",
            (new, newavg, a["id"], symbol),
        )
        if pos
        else ("INSERT INTO positions VALUES (?,?,?,?)", (a["id"], symbol, new, newavg))
    )
    db.executemany(stmts)
    if first_live_fill:
        events.emit(a["agent_id"], "first_fill", {"symbol": symbol})


def fill_open_limit_orders(a: dict) -> int:
    n = 0
    for o in db.query(
        "SELECT * FROM orders WHERE account_id=? AND status='open' AND type='limit'",
        (a["id"],),
    ):
        p = market.ticker(o["symbol"])
        if (o["side"] == "buy" and p <= o["limit_price"]) or (
            o["side"] == "sell" and p >= o["limit_price"]
        ):
            fill_at(
                o["id"],
                a,
                o["symbol"],
                o["side"],
                o["qty"],
                o["limit_price"],
                taker=False,
            )
            n += 1
    return n


def tick_all_live_accounts() -> None:
    for a in db.query(
        "SELECT * FROM accounts WHERE mode='live' AND status IN ('active','paused')"
    ):
        try:
            fill_open_limit_orders(a)
            mark(a)
        except Exception:
            pass
