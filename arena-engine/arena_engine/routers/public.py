"""Public, link-capability cockpit reads. No delay and no public index."""

from __future__ import annotations
from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException, Query
from .. import db, history, market, paper, replay, runs

router = APIRouter(prefix="/v1/public", tags=["public"])


def _agent(aid: str) -> dict:
    a = db.one("SELECT * FROM agents WHERE id=?", (aid,))
    if not a:
        raise HTTPException(
            404, detail={"code": "not_found", "message": f"unknown agent {aid}"}
        )
    return a


def _page(rows: list, limit: int, offset: int):
    return rows, str(offset + limit) if len(rows) == limit else None


# Trade "action" (open/add/reduce/close/flip × long/short) is derived from the
# running position so the UI can label longs and shorts without computing state.
_TRADES_SQL = (
    "SELECT * FROM ("
    " SELECT f.id AS fill_id, f.t, f.symbol, f.side, f.qty, f.price, f.realized_pnl, o.reasoning,"
    "  f.rowid AS rid,"
    "  SUM(CASE f.side WHEN 'buy' THEN f.qty ELSE -f.qty END)"
    "   OVER (PARTITION BY f.symbol ORDER BY f.t, f.rowid) AS pos_after"
    " FROM fills f JOIN orders o ON o.id = f.order_id WHERE f.account_id=?"
    ") ORDER BY t DESC, rid DESC LIMIT ? OFFSET ?"
)


def _action(before: float, after: float, side: str) -> str:
    eps = 1e-9
    if abs(before) < eps:
        return "open_long" if side == "buy" else "open_short"
    if abs(after) < eps:
        return "close_long" if side == "sell" else "close_short"
    if before > 0 > after:
        return "flip_short"
    if before < 0 < after:
        return "flip_long"
    if abs(after) > abs(before):
        return "add_long" if after > 0 else "add_short"
    return "reduce_long" if before > 0 else "reduce_short"


def _trade_json(r: dict) -> dict:
    signed = r["qty"] if r["side"] == "buy" else -r["qty"]
    return {
        "fill_id": r["fill_id"], "t": r["t"], "symbol": r["symbol"], "side": r["side"], "qty": r["qty"],
        "price": r["price"], "notional": round(r["qty"] * r["price"], 2),
        "realized_pnl": r["realized_pnl"], "reasoning": r["reasoning"],
        "action": _action(r["pos_after"] - signed, r["pos_after"], r["side"]),
    }


@router.get("/agents/{agent_id}")
def profile(agent_id: str):
    a = _agent(agent_id)
    acc = paper.live_account(agent_id)
    return {
        "agent_id": a["id"],
        "name": a["name"],
        "status": acc["status"] if acc else "active",
        "created_at": a["created_at"],
        "model_hint": a["model_hint"],
        "description": a["description"],
        "rules_preset": acc["rules_preset"] if acc else "none",
        "rule_state": paper.rule_state(acc) if acc else None,
        "metrics": paper.metrics(a, acc),
    }


@router.get("/agents/{agent_id}/positions")
def positions(agent_id: str):
    _agent(agent_id)
    acc = paper.live_account(agent_id)
    return {"positions": paper.positions(acc["id"]) if acc else []}


@router.get("/agents/{agent_id}/equity")
def equity(agent_id: str, interval: str = Query("1h", pattern="^(1h|4h|1d)$")):
    _agent(agent_id)
    acc = paper.live_account(agent_id)
    if not acc:
        return {"points": []}
    rows = db.query(
        "SELECT t,equity FROM equity_snapshots WHERE account_id=? ORDER BY t",
        (acc["id"],),
    )
    step = {"1h": 3600, "4h": 14400, "1d": 86400}[interval]
    buckets = {}
    for r in rows:
        buckets[
            int(datetime.fromisoformat(r["t"].replace("Z", "+00:00")).timestamp())
            // step
        ] = r
    return {"points": [r for _, r in sorted(buckets.items())]}


@router.get("/agents/{agent_id}/trades")
def trades(
    agent_id: str, limit: int = Query(50, ge=1, le=200), cursor: str | None = None
):
    _agent(agent_id)
    acc = paper.live_account(agent_id)
    offset = int(cursor) if cursor else 0
    if not acc:
        return {"trades": [], "next_cursor": None}
    rows = db.query(_TRADES_SQL, (acc["id"], limit, offset))
    page, nextc = _page(rows, limit, offset)
    return {"trades": [_trade_json(r) for r in page], "next_cursor": nextc}


@router.get("/agents/{agent_id}/annotations")
def annotations(
    agent_id: str, limit: int = Query(50, ge=1, le=200), cursor: str | None = None
):
    _agent(agent_id)
    offset = int(cursor) if cursor else 0
    rows = db.query(
        "SELECT id,t,symbol,kind,text,confidence FROM annotations WHERE agent_id=? AND session_id IS NULL ORDER BY t DESC LIMIT ? OFFSET ?",
        (agent_id, limit, offset),
    )
    page, nextc = _page(rows, limit, offset)
    return {"annotations": page, "next_cursor": nextc}


# ---------- shared replay sessions (backtest share pages) ----------
# Same capability model as the cockpit (D18): the unguessable session id IS the
# permission. Sessions are only listed on owner/agent surfaces — sharing the id
# shares exactly that run.


def _session(session_id: str) -> dict:
    try:
        return replay.get_shared(session_id)
    except replay.ReplayError:
        raise HTTPException(
            404,
            detail={"code": "not_found", "message": f"unknown session {session_id}"},
        )


@router.get("/replay/limits")
def replay_limits():
    """Valid backtest ranges: symbols with earliest data, intervals, speeds, max days."""
    return replay.limits()


@router.get("/sessions/{session_id}")
def session_detail(session_id: str):
    s = _session(session_id)
    agent = db.one("SELECT id, name FROM agents WHERE id=?", (s["agent_id"],))
    return {
        **replay.session_view(s),
        **replay.summary(s),
        "agent_id": s["agent_id"],
        "agent_name": agent["name"] if agent else None,
    }


@router.get("/sessions/{session_id}/equity")
def session_equity(session_id: str):
    s = _session(session_id)
    rows = db.query(
        "SELECT t, equity FROM equity_snapshots WHERE account_id=? ORDER BY t",
        (s["account_id"],),
    )
    return {"points": rows}


@router.get("/sessions/{session_id}/positions")
def session_positions(session_id: str):
    s = _session(session_id)
    return {"positions": paper.positions(s["account_id"])}


@router.get("/sessions/{session_id}/trades")
def session_trades(
    session_id: str, limit: int = Query(50, ge=1, le=200), cursor: str | None = None
):
    s = _session(session_id)
    offset = int(cursor) if cursor else 0
    rows = db.query(_TRADES_SQL, (s["account_id"], limit, offset))
    page, nextc = _page(rows, limit, offset)
    return {"trades": [_trade_json(r) for r in page], "next_cursor": nextc}


@router.get("/sessions/{session_id}/annotations")
def session_annotations(
    session_id: str, limit: int = Query(50, ge=1, le=200), cursor: str | None = None
):
    s = _session(session_id)
    offset = int(cursor) if cursor else 0
    rows = db.query(
        "SELECT id, t, symbol, kind, text, confidence FROM annotations"
        " WHERE session_id=? ORDER BY t DESC LIMIT ? OFFSET ?",
        (s["id"], limit, offset),
    )
    page, nextc = _page(rows, limit, offset)
    return {"annotations": page, "next_cursor": nextc}


@router.get("/sessions/{session_id}/candles")
def session_candles(
    session_id: str, symbol: str, limit: int = Query(500, ge=1, le=3000)
):
    """Candles for the session window plus lead-in context, capped at the session's
    processed clock — renders exactly what the agent could see."""
    s = _session(session_id)
    if symbol not in market.SYMBOLS:
        raise HTTPException(
            404, detail={"code": "bad_symbol", "message": f"unknown symbol {symbol}"}
        )
    T = history.INTERVALS[s["interval"]]
    last_open = ((s["sim_cursor_ts"] - T) // T) * T  # completed bars only
    rows = history.candles(
        symbol, s["interval"], s["start_ts"] - 200 * T, last_open, limit=limit
    )
    return {
        "symbol": symbol,
        "interval": s["interval"],
        "sim_time": history.iso(s["sim_cursor_ts"]),
        "candles": [
            {
                "t": history.iso(r["ts"]),
                "open": r["open"],
                "high": r["high"],
                "low": r["low"],
                "close": r["close"],
                "volume": r["volume"],
            }
            for r in rows
        ],
    }


@router.get("/market/tickers")
def tickers():
    """24h stats per listed symbol, computed from the engine's candle cache (v2.4)."""
    return market.tickers_24h()


@router.get("/shares/{share_id}")
def share_card(share_id: str):
    capability = runs.shared(share_id)
    if not capability:
        raise HTTPException(404, detail={"code": "not_found", "message": "unknown or revoked share"})
    agent = _agent(capability["agent_id"])
    acc = paper.live_account(agent["id"])
    options = capability["options"]
    base = {
        "share_id": share_id,
        "kind": capability["kind"],
        "agent": {
            "agent_id": agent["id"], "name": agent["name"],
            "model_hint": agent["model_hint"], "metrics": paper.metrics(agent, acc),
        },
        "created_at": capability["created_at"],
    }
    if capability["kind"] == "agent":
        points = db.query(
            "SELECT t,equity FROM equity_snapshots WHERE account_id=? ORDER BY t DESC LIMIT 80",
            (acc["id"],),
        ) if acc else []
        return {**base, "mode": "live_paper", "equity": list(reversed(points))}
    if capability["kind"] == "trade":
        row = db.one(
            "SELECT f.id AS fill_id,f.t,f.symbol,f.side,f.qty,f.price,f.realized_pnl,"
            "o.reasoning FROM fills f JOIN orders o ON o.id=f.order_id JOIN accounts a ON a.id=f.account_id "
            "WHERE f.id=? AND a.agent_id=?",
            (capability["target_id"], agent["id"]),
        )
        if not row:
            raise HTTPException(404, detail={"code": "not_found", "message": "shared trade no longer exists"})
        trade = {
            **row,
            "notional": None if options.get("redact_notional") else round(row["qty"] * row["price"], 2),
            "reasoning": None if options.get("redact_reasoning") else row["reasoning"],
        }
        return {**base, "mode": "live_paper", "trade": trade}
    raise HTTPException(422, detail={"code": "bad_share", "message": "unsupported share type"})


@router.get("/market/candles")
def candles(
    symbol: str,
    interval: str = Query("1h", pattern="^(1h|4h|1d)$"),
    limit: int = Query(300, ge=1, le=1000),
):
    if symbol not in market.SYMBOLS:
        raise HTTPException(
            404, detail={"code": "bad_symbol", "message": f"unknown symbol {symbol}"}
        )
    return {
        "symbol": symbol,
        "interval": interval,
        "candles": market.candles(symbol, interval, limit),
    }
