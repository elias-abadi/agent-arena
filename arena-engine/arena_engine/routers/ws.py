"""Authenticated live agent stream."""

from __future__ import annotations
import asyncio, os
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from .. import auth, db, events, market, paper

router = APIRouter(tags=["ws"])
AGENT_TICK_S = float(os.environ.get("ARENA_WS_AGENT_TICK_S", "5"))


def _agent(token: str | None):
    return (
        db.one("SELECT * FROM agents WHERE api_key_hash=?", (auth.key_hash(token),))
        if token
        else None
    )


@router.websocket("/v1/stream")
async def stream(ws: WebSocket, key: str | None = None, symbols: str | None = None):
    token = (
        key or (ws.headers.get("authorization") or "").removeprefix("Bearer ").strip()
    )
    agent = await asyncio.to_thread(_agent, token)
    if not agent:
        await ws.close(code=4401)
        return
    wanted = (
        [s.strip().upper() for s in symbols.split(",") if s.strip()]
        if symbols
        else None
    )
    if wanted and any(s not in market.SYMBOLS for s in wanted):
        await ws.close(code=4422)
        return
    await ws.accept()
    acc = await asyncio.to_thread(paper.live_account, agent["id"])
    seen = set()
    last_rule = object()
    halt_sent = False
    # only stream fills that land after connect; >= plus id-dedupe so fills in the connect-second are not lost
    last_fill_t = db.utcnow()
    last_event_t = db.utcnow()
    seen_events = set()
    try:
        while True:
            if acc:
                acc = await asyncio.to_thread(
                    db.one, "SELECT * FROM accounts WHERE id=?", (acc["id"],)
                )
                syms = wanted or [
                    p["symbol"]
                    for p in await asyncio.to_thread(paper.positions, acc["id"])
                ]
                for s in syms:
                    await ws.send_json(
                        {
                            "type": "ticker",
                            "payload": {
                                "symbol": s,
                                "price": await asyncio.to_thread(market.ticker, s),
                                "t": db.utcnow(),
                            },
                        }
                    )
                for f in await asyncio.to_thread(
                    db.query,
                    "SELECT * FROM fills WHERE account_id=? AND t>=? ORDER BY t",
                    (acc["id"], last_fill_t),
                ):
                    if f["id"] in seen:
                        continue
                    if f["t"] > last_fill_t:
                        last_fill_t = f["t"]
                        seen = set()
                    seen.add(f["id"])
                    await ws.send_json(
                        {
                            "type": "fill",
                            "payload": {
                                "fill_id": f["id"],
                                "order_id": f["order_id"],
                                "symbol": f["symbol"],
                                "side": f["side"],
                                "qty": f["qty"],
                                "price": f["price"],
                                "fee": f["fee"],
                                "realized_pnl": f["realized_pnl"],
                                "t": f["t"],
                            },
                        }
                    )
                rule = await asyncio.to_thread(paper.rule_state, acc)
                if rule != last_rule:
                    last_rule = rule
                    await ws.send_json({"type": "rule_state", "payload": rule})
                if acc["status"] == "halted" and not halt_sent:
                    halt_sent = True
                    await ws.send_json(
                        {
                            "type": "halt",
                            "payload": {
                                "halted_at": acc["halted_at"],
                                "halt_reason": acc["halt_reason"],
                            },
                        }
                    )
                for event in await asyncio.to_thread(
                    db.query,
                    "SELECT * FROM events WHERE agent_id=? AND created_at>=? "
                    "ORDER BY created_at,rowid",
                    (agent["id"], last_event_t),
                ):
                    if event["id"] in seen_events:
                        continue
                    if event["created_at"] > last_event_t:
                        last_event_t = event["created_at"]
                        seen_events = set()
                    seen_events.add(event["id"])
                    await ws.send_json({"type": "event", "payload": events.public(event)})
            await asyncio.sleep(AGENT_TICK_S)
    except WebSocketDisconnect:
        pass
