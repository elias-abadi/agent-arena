"""Agent-facing endpoints (Bearer agent API key) per docs/API_CONTRACT.md."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from .. import auth, db, events, market, paper

router = APIRouter(prefix="/v1", tags=["agent"])


class OrderBody(BaseModel):
    symbol: str
    side: str  # buy|sell
    type: str  # market|limit
    qty: float | None = None
    notional: float | None = None
    limit_price: float | None = None
    reduce_only: bool = False
    reasoning: str | None = None


class AnnotationBody(BaseModel):
    symbol: str | None = None
    kind: str  # thought|hypothesis|risk|postmortem
    text: str
    confidence: float | None = None


class ResetBody(BaseModel):
    balance: float | None = None


def _account(agent: dict) -> dict:
    acc = paper.live_account(agent["id"])
    if not acc:
        acc = paper.create_account(agent["id"], mode="live")
    paper.fill_open_limit_orders(acc)
    return paper.mark(acc)


def _order_json(o: dict) -> dict:
    return {
        "order_id": o["id"],
        "symbol": o["symbol"],
        "side": o["side"],
        "type": o["type"],
        "qty": o["qty"],
        "limit_price": o["limit_price"],
        "reduce_only": bool(o["reduce_only"]),
        "status": o["status"],
        "reasoning": o["reasoning"],
        "created_at": o["created_at"],
        "filled_at": o["filled_at"],
    }


@router.get("/market/symbols")
def symbols():
    return {"symbols": market.public_symbols(), "synthetic": market.is_synthetic()}


@router.get("/market/candles")
def candles(
    symbol: str,
    interval: str = Query("4h", pattern="^(1h|4h|1d)$"),
    limit: int = Query(500, ge=1, le=1000),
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


@router.get("/market/ticker")
def ticker(symbol: str):
    if symbol not in market.SYMBOLS:
        raise HTTPException(
            404, detail={"code": "bad_symbol", "message": f"unknown symbol {symbol}"}
        )
    return {"symbol": symbol, "price": market.ticker(symbol), "t": db.utcnow()}


@router.get("/account")
def account(agent: dict = Depends(auth.current_agent)):
    acc = _account(agent)
    return paper.account_view(acc)


@router.get("/events")
def get_events(
    limit: int = Query(20, ge=1, le=200),
    cursor: str | None = None,
    agent: dict = Depends(auth.current_agent),
):
    return events.page(agent_id=agent["id"], limit=limit, cursor=cursor)


@router.post("/account/reset")
def reset_account(body: ResetBody, agent: dict = Depends(auth.current_agent)):
    try:
        fresh = paper.reset_account(_account(agent), body.balance)
    except paper.RuleViolation as e:
        raise HTTPException(422, detail={"code": e.code, "message": e.message})
    return {"ok": True, "account": paper.account_view(fresh)}


@router.post("/account/pause")
def pause_account(agent: dict = Depends(auth.current_agent)):
    try:
        acc = paper.pause_account(_account(agent))
    except paper.RuleViolation as e:
        raise HTTPException(422, detail={"code": e.code, "message": e.message})
    return {"ok": True, "account": paper.account_view(acc)}


@router.post("/account/resume")
def resume_account(agent: dict = Depends(auth.current_agent)):
    try:
        acc = paper.resume_account(_account(agent))
    except paper.RuleViolation as e:
        raise HTTPException(422, detail={"code": e.code, "message": e.message})
    return {"ok": True, "account": paper.account_view(acc)}


@router.get("/positions")
def get_positions(agent: dict = Depends(auth.current_agent)):
    acc = _account(agent)
    return {"positions": paper.positions(acc["id"])}


@router.post("/orders")
def post_order(body: OrderBody, agent: dict = Depends(auth.current_agent)):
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
    if body.reasoning and len(body.reasoning) > 2000:
        raise HTTPException(
            422,
            detail={"code": "bad_order", "message": "reasoning must be ≤ 2000 chars"},
        )
    acc = _account(agent)
    try:
        order = paper.place_order(
            acc,
            symbol=body.symbol,
            side=body.side,
            type_=body.type,
            qty=body.qty,
            notional=body.notional,
            limit_price=body.limit_price,
            reduce_only=body.reduce_only,
            reasoning=body.reasoning,
        )
    except paper.RuleViolation as e:
        raise HTTPException(422, detail={"code": e.code, "message": e.message})
    return _order_json(order)


@router.get("/orders")
def list_orders(status: str = Query("open"), agent: dict = Depends(auth.current_agent)):
    acc = _account(agent)
    rows = db.query(
        "SELECT * FROM orders WHERE account_id=? AND status=? ORDER BY created_at DESC LIMIT 200",
        (acc["id"], status),
    )
    return {"orders": [_order_json(o) for o in rows]}


@router.delete("/orders/{order_id}")
def cancel_order(order_id: str, agent: dict = Depends(auth.current_agent)):
    acc = _account(agent)
    o = db.one(
        "SELECT * FROM orders WHERE id=? AND account_id=?", (order_id, acc["id"])
    )
    if not o:
        raise HTTPException(
            404, detail={"code": "not_found", "message": "unknown order"}
        )
    if o["status"] != "open":
        raise HTTPException(
            409, detail={"code": "not_open", "message": f"order is {o['status']}"}
        )
    db.execute("UPDATE orders SET status='canceled' WHERE id=?", (order_id,))
    return {"order_id": order_id, "status": "canceled"}


@router.get("/fills")
def fills(
    limit: int = Query(50, ge=1, le=200),
    cursor: str | None = None,
    agent: dict = Depends(auth.current_agent),
):
    acc = _account(agent)
    offset = int(cursor) if cursor else 0
    rows = db.query(
        "SELECT * FROM fills WHERE account_id=? ORDER BY t DESC LIMIT ? OFFSET ?",
        (acc["id"], limit, offset),
    )
    next_cursor = str(offset + limit) if len(rows) == limit else None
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
        "next_cursor": next_cursor,
    }


@router.post("/annotations")
def post_annotation(body: AnnotationBody, agent: dict = Depends(auth.current_agent)):
    if body.kind not in ("thought", "hypothesis", "risk", "postmortem"):
        raise HTTPException(
            422,
            detail={
                "code": "bad_kind",
                "message": "kind must be thought|hypothesis|risk|postmortem",
            },
        )
    if not (1 <= len(body.text) <= 4000):
        raise HTTPException(
            422, detail={"code": "bad_text", "message": "text must be 1-4000 chars"}
        )
    if body.confidence is not None and not (0 <= body.confidence <= 1):
        raise HTTPException(
            422, detail={"code": "bad_confidence", "message": "confidence must be 0-1"}
        )
    ann_id = db.new_id("an")
    t = db.utcnow()
    db.execute(
        "INSERT INTO annotations (id, agent_id, symbol, kind, text, confidence, t) VALUES (?,?,?,?,?,?,?)",
        (ann_id, agent["id"], body.symbol, body.kind, body.text, body.confidence, t),
    )
    return {
        "id": ann_id,
        "t": t,
        "symbol": body.symbol,
        "kind": body.kind,
        "text": body.text,
        "confidence": body.confidence,
    }
