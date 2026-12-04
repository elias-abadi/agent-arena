"""Replay-session endpoints per docs/API_CONTRACT.md (Bearer agent key).

/v1/replay/sessions            — create/list/get/delete + step/pause/resume
/v1/replay/{session_id}/…      — the mirrored agent surface on the simulated clock
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from .. import auth, db, history, replay
from .agent_api import AnnotationBody, OrderBody, _order_json

router = APIRouter(prefix="/v1/replay", tags=["replay"])


class CreateSessionBody(BaseModel):
    start: str
    end: str
    interval: str = "4h"
    speed: str = "manual"
    rules_preset: str = "none"
    balance: float = 10_000


class StepBody(BaseModel):
    bars: int = 1


def _err(e: replay.ReplayError) -> HTTPException:
    status = 404 if e.code in ("not_found", "no_data", "bad_symbol") else 422
    return HTTPException(status, detail={"code": e.code, "message": e.message})


def _session(session_id: str, agent: dict) -> dict:
    try:
        return replay.get(session_id, agent["id"])
    except replay.ReplayError as e:
        raise _err(e)


# ---------- session management ----------


@router.post("/sessions")
def create_session(body: CreateSessionBody, agent: dict = Depends(auth.current_agent)):
    try:
        s = replay.create_session(
            agent,
            start=body.start,
            end=body.end,
            interval=body.interval,
            speed=body.speed,
            rules_preset=body.rules_preset,
            balance=body.balance,
        )
    except replay.ReplayError as e:
        raise _err(e)
    return replay.session_view(s)


@router.get("/sessions")
def list_sessions(agent: dict = Depends(auth.current_agent)):
    return {
        "sessions": [
            replay.session_view(s) for s in replay.list_for_agent(agent["id"])
        ],
        "next_cursor": None,
    }


@router.get("/sessions/{session_id}/summary")
def session_summary(session_id: str, agent: dict = Depends(auth.current_agent)):
    """Result card: return, max drawdown, trades, halted — after advancing the clock."""
    s = replay.advance(_session(session_id, agent))
    return replay.summary(s)


@router.get("/sessions/{session_id}")
def get_session(session_id: str, agent: dict = Depends(auth.current_agent)):
    return replay.session_view(_session(session_id, agent))


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str, agent: dict = Depends(auth.current_agent)):
    s = _session(session_id, agent)
    db.executemany(
        [
            ("DELETE FROM annotations WHERE session_id=?", (s["id"],)),
            ("DELETE FROM equity_snapshots WHERE account_id=?", (s["account_id"],)),
            ("DELETE FROM fills WHERE account_id=?", (s["account_id"],)),
            ("DELETE FROM orders WHERE account_id=?", (s["account_id"],)),
            ("DELETE FROM positions WHERE account_id=?", (s["account_id"],)),
            ("DELETE FROM replay_sessions WHERE id=?", (s["id"],)),
            ("DELETE FROM accounts WHERE id=?", (s["account_id"],)),
        ]
    )
    return {"ok": True}


@router.post("/sessions/{session_id}/step")
def step_session(
    session_id: str, body: StepBody, agent: dict = Depends(auth.current_agent)
):
    if not (1 <= body.bars <= 5000):
        raise HTTPException(
            422, detail={"code": "bad_bars", "message": "bars must be 1-5000"}
        )
    try:
        s = replay.step(_session(session_id, agent), body.bars)
    except replay.ReplayError as e:
        raise _err(e)
    return replay.session_view(s)


@router.post("/sessions/{session_id}/pause")
def pause_session(session_id: str, agent: dict = Depends(auth.current_agent)):
    try:
        return replay.session_view(replay.set_paused(_session(session_id, agent), True))
    except replay.ReplayError as e:
        raise _err(e)


@router.post("/sessions/{session_id}/resume")
def resume_session(session_id: str, agent: dict = Depends(auth.current_agent)):
    try:
        return replay.session_view(
            replay.set_paused(_session(session_id, agent), False)
        )
    except replay.ReplayError as e:
        raise _err(e)


# ---------- mirrored agent surface (scoped to the simulated clock) ----------


@router.get("/{session_id}/market/candles")
def session_candles(
    session_id: str,
    symbol: str,
    interval: str | None = None,
    limit: int = Query(500, ge=1, le=1000),
    agent: dict = Depends(auth.current_agent),
):
    s = _session(session_id, agent)
    interval = interval or s["interval"]
    if interval != s["interval"]:
        raise HTTPException(
            422,
            detail={
                "code": "bad_interval",
                "message": f"session runs on {s['interval']} bars",
            },
        )
    t = replay.sim_time(s)
    T = history.INTERVALS[interval]
    last_open = ((t - T) // T) * T  # only completed bars — the future does not exist
    try:
        rows = history.candles(
            symbol, interval, s["start_ts"] - 200 * T, last_open, limit=limit
        )
    except replay.ReplayError as e:
        raise _err(e)
    return {
        "symbol": symbol,
        "interval": interval,
        "sim_time": history.iso(t),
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


@router.get("/{session_id}/market/ticker")
def session_ticker(
    session_id: str, symbol: str, agent: dict = Depends(auth.current_agent)
):
    s = _session(session_id, agent)
    try:
        price = replay.price_at(s, symbol)
    except replay.ReplayError as e:
        raise _err(e)
    return {"symbol": symbol, "price": price, "t": history.iso(replay.sim_time(s))}


@router.get("/{session_id}/account")
def session_account(session_id: str, agent: dict = Depends(auth.current_agent)):
    return replay.account_view(_session(session_id, agent), agent)


@router.get("/{session_id}/positions")
def session_positions(session_id: str, agent: dict = Depends(auth.current_agent)):
    s = replay.advance(_session(session_id, agent))
    out = []
    for p in db.query(
        "SELECT * FROM positions WHERE account_id=? AND qty != 0", (s["account_id"],)
    ):
        mark = replay.price_at(s, p["symbol"])
        out.append(
            {
                "symbol": p["symbol"],
                "qty": p["qty"],
                "entry_price": round(p["avg_entry"], 8),
                "mark_price": round(mark, 8),
                "unrealized_pnl": round((mark - p["avg_entry"]) * p["qty"], 2),
                "leverage": 5.0 if p["symbol"] in ("BTCUSDT", "ETHUSDT") else 2.0,
            }
        )
    return {"positions": out}


@router.post("/{session_id}/orders")
def session_order(
    session_id: str, body: OrderBody, agent: dict = Depends(auth.current_agent)
):
    if body.side not in ("buy", "sell") or body.type not in ("market", "limit"):
        raise HTTPException(
            422,
            detail={
                "code": "bad_order",
                "message": "side must be buy|sell, type market|limit",
            },
        )
    if body.type == "limit" and not body.limit_price:
        raise HTTPException(
            422,
            detail={"code": "bad_order", "message": "limit orders need limit_price"},
        )
    s = _session(session_id, agent)
    try:
        order = replay.place_order(
            s,
            agent,
            symbol=body.symbol,
            side=body.side,
            type_=body.type,
            qty=body.qty,
            notional=body.notional,
            limit_price=body.limit_price,
            reduce_only=body.reduce_only,
            reasoning=body.reasoning,
        )
    except replay.ReplayError as e:
        raise _err(e)
    return _order_json(order)


@router.get("/{session_id}/orders")
def session_orders(
    session_id: str,
    status: str = Query("open"),
    agent: dict = Depends(auth.current_agent),
):
    s = replay.advance(_session(session_id, agent))
    rows = db.query(
        "SELECT * FROM orders WHERE account_id=? AND status=? ORDER BY created_at DESC LIMIT 200",
        (s["account_id"], status),
    )
    return {"orders": [_order_json(o) for o in rows]}


@router.get("/{session_id}/fills")
def session_fills(
    session_id: str,
    limit: int = Query(50, ge=1, le=200),
    cursor: str | None = None,
    agent: dict = Depends(auth.current_agent),
):
    s = replay.advance(_session(session_id, agent))
    offset = int(cursor) if cursor else 0
    rows = db.query(
        "SELECT * FROM fills WHERE account_id=? ORDER BY t DESC LIMIT ? OFFSET ?",
        (s["account_id"], limit, offset),
    )
    return {
        "fills": [
            {
                "fill_id": f["id"],
                "order_id": f["order_id"],
                "symbol": f["symbol"],
                "side": f["side"],
                "qty": f["qty"],
                "price": f["price"],
                "fee": f["fee"],
                "realized_pnl": f["realized_pnl"],
                "t": f["t"],
            }
            for f in rows
        ],
        "next_cursor": str(offset + limit) if len(rows) == limit else None,
    }


@router.post("/{session_id}/annotations")
def session_annotation(
    session_id: str, body: AnnotationBody, agent: dict = Depends(auth.current_agent)
):
    s = _session(session_id, agent)
    if body.kind not in ("thought", "hypothesis", "risk", "postmortem"):
        raise HTTPException(
            422, detail={"code": "bad_kind", "message": "bad annotation kind"}
        )
    ann_id = db.new_id("an")
    t = history.iso(replay.sim_time(s))
    db.execute(
        "INSERT INTO annotations (id, agent_id, symbol, kind, text, confidence, t, session_id)"
        " VALUES (?,?,?,?,?,?,?,?)",
        (
            ann_id,
            agent["id"],
            body.symbol,
            body.kind,
            body.text,
            body.confidence,
            t,
            s["id"],
        ),
    )
    return {
        "id": ann_id,
        "t": t,
        "symbol": body.symbol,
        "kind": body.kind,
        "text": body.text,
        "confidence": body.confidence,
        "session_id": s["id"],
    }
