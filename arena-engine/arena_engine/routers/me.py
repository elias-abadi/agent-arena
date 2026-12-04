"""Owner dashboard endpoints under /v1/me."""

from __future__ import annotations
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from .. import auth, db, events, paper, replay, runs

router = APIRouter(prefix="/v1/me", tags=["me"])


class CreateAgentBody(BaseModel):
    name: str
    model_hint: str | None = None
    description: str | None = None


class ClaimBody(BaseModel):
    api_key: str


class AgentConfigBody(BaseModel):
    values: dict[str, Any] = Field(default_factory=dict)


class CreateRunBody(BaseModel):
    symbol: str
    start: str
    end: str
    interval: str = "1h"
    starting_equity: float = Field(default=10_000, gt=0, le=100_000_000)
    rules_preset: str = "none"
    parameters: dict[str, Any] = Field(default_factory=dict)


class ResetAccountBody(BaseModel):
    balance: float = Field(gt=0, le=100_000_000)
    rules_preset: str = "none"


class ShareBody(BaseModel):
    redact_notional: bool = False
    redact_reasoning: bool = False


def _owned(agent_id: str, user: dict) -> dict:
    a = db.one("SELECT * FROM agents WHERE id=?", (agent_id,))
    if not a or a["owner_id"] != user["id"]:
        raise HTTPException(
            404, detail={"code": "not_found", "message": "unknown agent"}
        )
    return a


def _summary(a: dict) -> dict:
    acc = paper.live_account(a["id"])
    return {
        "agent_id": a["id"],
        "name": a["name"],
        "status": acc["status"] if acc else "active",
        "model_hint": a["model_hint"],
        "api_key_masked": "ak_****",
        "created_at": a["created_at"],
        "dashboard_url": f"/agents/{a['id']}",
        "api_activity": db.agent_activity(a["id"]),
        "metrics": paper.metrics(a, acc),
        "runtime": runs.runtime(a["id"]),
    }


@router.get("")
def me(user: dict = Depends(auth.current_user)):
    agents = db.query(
        "SELECT * FROM agents WHERE owner_id=? ORDER BY created_at", (user["id"],)
    )
    return {
        "account_id": "ac_" + user["id"].removeprefix("us_"),
        "email": user["email"],
        "agents": [_summary(a) for a in agents],
    }


@router.get("/events")
def get_events(
    limit: int = Query(20, ge=1, le=200),
    cursor: str | None = None,
    user: dict = Depends(auth.current_user),
):
    return events.page(owner_id=user["id"], limit=limit, cursor=cursor)


@router.get("/agents/{agent_id}/activity")
def agent_activity(agent_id: str, user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    return db.agent_activity(agent_id)


@router.get("/agents/{agent_id}/runtime")
def agent_runtime(agent_id: str, user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    return runs.runtime(agent_id)


@router.get("/agents/{agent_id}/config")
def agent_config(agent_id: str, user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    return runs.config(agent_id)


@router.post("/agents/{agent_id}/config")
def save_agent_config(agent_id: str, body: AgentConfigBody,
                      user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    return runs.save_config(agent_id, body.values)


@router.post("/agents")
def create_agent(body: CreateAgentBody, user: dict = Depends(auth.current_user)):
    if not 1 <= len(body.name) <= 40:
        raise HTTPException(
            422, detail={"code": "bad_name", "message": "agent name: 1-40 chars"}
        )
    key, kh = auth.new_api_key()
    aid = db.new_id("ag")
    db.execute(
        "INSERT INTO agents (id,owner_id,name,model_hint,description,api_key_hash,created_at) VALUES (?,?,?,?,?,?,?)",
        (
            aid,
            user["id"],
            body.name,
            body.model_hint,
            body.description,
            kh,
            db.utcnow(),
        ),
    )
    paper.create_account(aid)
    return {"agent_id": aid, "api_key": key}


@router.post("/agents/claim")
def claim(body: ClaimBody, user: dict = Depends(auth.current_user)):
    a = db.one(
        "SELECT * FROM agents WHERE api_key_hash=?", (auth.key_hash(body.api_key),)
    )
    if not a:
        raise HTTPException(
            404, detail={"code": "not_found", "message": "unknown API key"}
        )
    if a["owner_id"]:
        raise HTTPException(
            409, detail={"code": "already_owned", "message": "agent is already owned"}
        )
    db.execute("UPDATE agents SET owner_id=? WHERE id=?", (user["id"], a["id"]))
    events.emit(a["id"], "claimed")
    return {"ok": True, "agent_id": a["id"]}


@router.post("/agents/{agent_id}/rotate-key")
def rotate(agent_id: str, user: dict = Depends(auth.current_user)):
    a = _owned(agent_id, user)
    key, kh = auth.new_api_key()
    db.execute("UPDATE agents SET api_key_hash=? WHERE id=?", (kh, a["id"]))
    return {"api_key": key}


@router.post("/agents/{agent_id}/pause")
def pause_agent(agent_id: str, user: dict = Depends(auth.current_user)):
    a = _owned(agent_id, user)
    acc = paper.live_account(a["id"])
    if not acc:
        raise HTTPException(
            409, detail={"code": "no_account", "message": "agent has no live account"}
        )
    try:
        acc = paper.pause_account(acc)
    except paper.RuleViolation as e:
        raise HTTPException(422, detail={"code": e.code, "message": e.message})
    return {"ok": True, "status": acc["status"]}


@router.post("/agents/{agent_id}/resume")
def resume_agent(agent_id: str, user: dict = Depends(auth.current_user)):
    a = _owned(agent_id, user)
    acc = paper.live_account(a["id"])
    if not acc:
        raise HTTPException(
            409, detail={"code": "no_account", "message": "agent has no live account"}
        )
    try:
        acc = paper.resume_account(acc)
    except paper.RuleViolation as e:
        raise HTTPException(422, detail={"code": e.code, "message": e.message})
    return {"ok": True, "status": acc["status"]}


@router.post("/agents/{agent_id}/account/reset")
def reset_agent_account(agent_id: str, body: ResetAccountBody,
                        user: dict = Depends(auth.current_user)):
    a = _owned(agent_id, user)
    if body.rules_preset not in ("none", "prop"):
        raise HTTPException(422, detail={"code": "bad_preset", "message": "rules_preset must be none|prop"})
    acc = paper.live_account(a["id"])
    if not acc:
        acc = paper.create_account(a["id"], rules_preset=body.rules_preset, balance=body.balance)
    else:
        db.execute("UPDATE accounts SET rules_preset=? WHERE id=?", (body.rules_preset, acc["id"]))
        try:
            acc = paper.reset_account(db.one("SELECT * FROM accounts WHERE id=?", (acc["id"],)), body.balance)
        except paper.RuleViolation as exc:
            raise HTTPException(422, detail={"code": exc.code, "message": exc.message})
    return {"ok": True, "account": paper.account_view(acc)}


def _run(agent_id: str, run_id: str) -> dict:
    run = runs.get(run_id, agent_id)
    if not run:
        raise HTTPException(404, detail={"code": "not_found", "message": "unknown run"})
    return run


@router.get("/agents/{agent_id}/runs")
def agent_runs(agent_id: str, limit: int = Query(50, ge=1, le=200),
               user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    return {"runs": runs.list_for_agent(agent_id, limit)}


@router.post("/agents/{agent_id}/runs")
def create_agent_run(agent_id: str, body: CreateRunBody,
                     user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    limits = replay.limits()
    symbols = {item["symbol"] for item in limits["symbols"]}
    if body.symbol not in symbols or body.interval not in limits["intervals"]:
        raise HTTPException(422, detail={"code": "bad_market", "message": "unsupported symbol or interval"})
    if body.rules_preset not in limits["rules_presets"] or body.start >= body.end:
        raise HTTPException(422, detail={"code": "bad_run", "message": "invalid range or rules preset"})
    return runs.create(agent_id, body.model_dump())


@router.get("/agents/{agent_id}/runs/{run_id}")
def agent_run(agent_id: str, run_id: str, user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    return _run(agent_id, run_id)


@router.get("/agents/{agent_id}/runs/{run_id}/events")
def agent_run_events(agent_id: str, run_id: str,
                     user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    _run(agent_id, run_id)
    return {"events": runs.events(run_id, agent_id)}


@router.post("/agents/{agent_id}/runs/{run_id}/cancel")
def cancel_agent_run(agent_id: str, run_id: str,
                     user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    run = _run(agent_id, run_id)
    if run["status"] in {"completed", "failed", "cancelled"}:
        return run
    updated = runs.update(run_id, agent_id, status="cancelled", progress=run["progress"])
    runs.event(run_id, agent_id, "cancelled", "Backtest cancelled from the Console")
    return updated


@router.post("/agents/{agent_id}/share")
def share_agent(agent_id: str, body: ShareBody,
                user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    return runs.share(agent_id, "agent", agent_id, body.model_dump())


@router.post("/agents/{agent_id}/trades/{fill_id}/share")
def share_trade(agent_id: str, fill_id: str, body: ShareBody,
                user: dict = Depends(auth.current_user)):
    _owned(agent_id, user)
    row = db.one(
        "SELECT f.id FROM fills f JOIN accounts a ON a.id=f.account_id "
        "WHERE f.id=? AND a.agent_id=?", (fill_id, agent_id),
    )
    if not row:
        raise HTTPException(404, detail={"code": "not_found", "message": "unknown trade"})
    return runs.share(agent_id, "trade", fill_id, body.model_dump())


@router.get("/agents/{agent_id}/sessions")
def sessions(
    agent_id: str,
    limit: int = Query(50, ge=1, le=200),
    cursor: str | None = None,
    user: dict = Depends(auth.current_user),
):
    _owned(agent_id, user)
    offset = int(cursor) if cursor else 0
    rows = replay.list_for_agent(agent_id)[offset : offset + limit]
    return {
        "sessions": [replay.summary(s) for s in rows],
        "next_cursor": str(offset + limit) if len(rows) == limit else None,
    }
