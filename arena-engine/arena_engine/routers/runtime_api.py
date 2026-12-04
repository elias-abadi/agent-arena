"""Runner control-plane endpoints authenticated with the agent API key."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import auth, runs

router = APIRouter(prefix="/v1/runtime", tags=["runtime"])


class HeartbeatBody(BaseModel):
    runner_id: str = Field(min_length=1, max_length=100)
    status: str = "idle"
    strategy_name: str | None = Field(default=None, max_length=100)
    runner_version: str | None = Field(default=None, max_length=40)
    current_run_id: str | None = None
    config_schema: dict[str, Any] | None = None


class ClaimBody(BaseModel):
    runner_id: str = Field(min_length=1, max_length=100)


class RunStatusBody(BaseModel):
    status: str
    progress: float | None = Field(default=None, ge=0, le=1)
    session_id: str | None = None
    result: dict[str, Any] | None = None
    error: str | None = Field(default=None, max_length=4000)


class RunEventBody(BaseModel):
    kind: str = Field(min_length=1, max_length=40)
    message: str = Field(min_length=1, max_length=1000)
    payload: dict[str, Any] = Field(default_factory=dict)


@router.post("/heartbeat")
def heartbeat(body: HeartbeatBody, agent: dict = Depends(auth.current_agent)):
    try:
        runtime = runs.heartbeat(agent["id"], **body.model_dump())
    except ValueError as exc:
        raise HTTPException(422, detail={"code": "bad_status", "message": str(exc)})
    return {"runtime": runtime, "config": runs.config(agent["id"])}


@router.post("/jobs/next")
def next_job(body: ClaimBody, agent: dict = Depends(auth.current_agent)):
    return {"run": runs.claim_next(agent["id"], body.runner_id)}


@router.post("/jobs/{run_id}/status")
def run_status(run_id: str, body: RunStatusBody, agent: dict = Depends(auth.current_agent)):
    try:
        run = runs.update(run_id, agent["id"], **body.model_dump())
    except ValueError as exc:
        raise HTTPException(422, detail={"code": "bad_status", "message": str(exc)})
    if not run:
        raise HTTPException(404, detail={"code": "not_found", "message": "unknown run"})
    return run


@router.get("/jobs/{run_id}")
def get_job(run_id: str, agent: dict = Depends(auth.current_agent)):
    run = runs.get(run_id, agent["id"])
    if not run:
        raise HTTPException(404, detail={"code": "not_found", "message": "unknown run"})
    return run


@router.post("/jobs/{run_id}/events")
def run_event(run_id: str, body: RunEventBody, agent: dict = Depends(auth.current_agent)):
    if not runs.get(run_id, agent["id"]):
        raise HTTPException(404, detail={"code": "not_found", "message": "unknown run"})
    return runs.event(run_id, agent["id"], body.kind, body.message, body.payload)
