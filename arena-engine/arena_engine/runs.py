"""Agent runtime presence, dashboard-started jobs, config, and share capabilities."""
from __future__ import annotations

import json
from datetime import datetime, timezone

from . import db

RUNTIME_TTL_SECONDS = 30
RUN_STATUSES = {"queued", "claimed", "running", "completed", "failed", "cancelled"}


def _loads(value: str | None) -> dict:
    try:
        return json.loads(value or "{}")
    except json.JSONDecodeError:
        return {}


def runtime(agent_id: str) -> dict:
    row = db.one("SELECT * FROM agent_runtimes WHERE agent_id=?", (agent_id,))
    if not row:
        return {
            "agent_id": agent_id, "status": "offline", "runner_id": None,
            "strategy_name": None, "runner_version": None, "current_run_id": None,
            "last_heartbeat_at": None, "config_schema": {},
        }
    last = datetime.fromisoformat(row["last_heartbeat_at"].replace("Z", "+00:00"))
    online = (datetime.now(timezone.utc) - last).total_seconds() <= RUNTIME_TTL_SECONDS
    return {
        "agent_id": agent_id,
        "status": row["status"] if online else "offline",
        "runner_id": row["runner_id"],
        "strategy_name": row["strategy_name"],
        "runner_version": row["runner_version"],
        "current_run_id": row["current_run_id"],
        "last_heartbeat_at": row["last_heartbeat_at"],
        "config_schema": _loads(row["config_schema"]),
    }


def heartbeat(agent_id: str, *, runner_id: str, status: str, strategy_name: str | None,
              runner_version: str | None, current_run_id: str | None,
              config_schema: dict | None) -> dict:
    if status not in {"idle", "live", "backtesting", "error"}:
        raise ValueError("bad runtime status")
    now = db.utcnow()
    schema = json.dumps(config_schema or {}, separators=(",", ":"))
    db.execute(
        "INSERT INTO agent_runtimes (agent_id,runner_id,status,strategy_name,runner_version,"
        "current_run_id,config_schema,last_heartbeat_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?) "
        "ON CONFLICT(agent_id) DO UPDATE SET runner_id=excluded.runner_id,status=excluded.status,"
        "strategy_name=excluded.strategy_name,runner_version=excluded.runner_version,"
        "current_run_id=excluded.current_run_id,config_schema=excluded.config_schema,"
        "last_heartbeat_at=excluded.last_heartbeat_at,updated_at=excluded.updated_at",
        (agent_id, runner_id, status, strategy_name, runner_version, current_run_id,
         schema, now, now),
    )
    if not db.one("SELECT 1 FROM agent_configs WHERE agent_id=?", (agent_id,)):
        db.execute("INSERT INTO agent_configs VALUES (?,?,?,?)", (agent_id, "{}", 1, now))
    return runtime(agent_id)


def config(agent_id: str) -> dict:
    row = db.one("SELECT * FROM agent_configs WHERE agent_id=?", (agent_id,))
    if not row:
        now = db.utcnow()
        db.execute("INSERT INTO agent_configs VALUES (?,?,?,?)", (agent_id, "{}", 1, now))
        row = db.one("SELECT * FROM agent_configs WHERE agent_id=?", (agent_id,))
    return {
        "agent_id": agent_id, "values": _loads(row["values_json"]),
        "version": row["version"], "updated_at": row["updated_at"],
        "schema": runtime(agent_id)["config_schema"],
    }


def save_config(agent_id: str, values: dict) -> dict:
    now = db.utcnow()
    db.execute(
        "INSERT INTO agent_configs VALUES (?,?,1,?) ON CONFLICT(agent_id) DO UPDATE SET "
        "values_json=excluded.values_json,version=agent_configs.version+1,updated_at=excluded.updated_at",
        (agent_id, json.dumps(values, separators=(",", ":")), now),
    )
    return config(agent_id)


def create(agent_id: str, config_values: dict) -> dict:
    rid = db.new_id("run")
    now = db.utcnow()
    db.execute(
        "INSERT INTO runs (id,agent_id,kind,status,config_json,created_at) VALUES (?,?,?,?,?,?)",
        (rid, agent_id, "backtest", "queued", json.dumps(config_values, separators=(",", ":")), now),
    )
    event(rid, agent_id, "queued", "Backtest queued", {"progress": 0})
    return view(db.one("SELECT * FROM runs WHERE id=?", (rid,)))


def view(row: dict) -> dict:
    return {
        "run_id": row["id"], "agent_id": row["agent_id"], "kind": row["kind"],
        "status": row["status"], "config": _loads(row["config_json"]),
        "session_id": row["session_id"], "progress": row["progress"],
        "result": _loads(row["result_json"]) if row["result_json"] else None,
        "error": row["error"], "created_at": row["created_at"],
        "started_at": row["started_at"], "finished_at": row["finished_at"],
    }


def get(run_id: str, agent_id: str) -> dict | None:
    row = db.one("SELECT * FROM runs WHERE id=? AND agent_id=?", (run_id, agent_id))
    return view(row) if row else None


def list_for_agent(agent_id: str, limit: int = 50) -> list[dict]:
    return [view(row) for row in db.query(
        "SELECT * FROM runs WHERE agent_id=? ORDER BY created_at DESC LIMIT ?", (agent_id, limit)
    )]


def claim_next(agent_id: str, runner_id: str) -> dict | None:
    now = db.utcnow()
    row = db.write_returning(
        "UPDATE runs SET status='claimed',claimed_by=?,started_at=? WHERE id=(SELECT id FROM runs "
        "WHERE agent_id=? AND status='queued' ORDER BY created_at LIMIT 1) AND status='queued' RETURNING *",
        (runner_id, now, agent_id),
    )
    if row:
        event(row["id"], agent_id, "claimed", "Runner claimed the backtest", {"runner_id": runner_id})
        return view(row)
    return None


def update(run_id: str, agent_id: str, *, status: str, progress: float | None = None,
           session_id: str | None = None, result: dict | None = None,
           error: str | None = None) -> dict | None:
    if status not in RUN_STATUSES:
        raise ValueError("bad run status")
    row = db.one("SELECT * FROM runs WHERE id=? AND agent_id=?", (run_id, agent_id))
    if not row:
        return None
    finished = db.utcnow() if status in {"completed", "failed", "cancelled"} else None
    db.execute(
        "UPDATE runs SET status=?,progress=?,session_id=COALESCE(?,session_id),"
        "result_json=COALESCE(?,result_json),error=?,finished_at=COALESCE(?,finished_at) WHERE id=?",
        (status, max(0.0, min(1.0, progress if progress is not None else row["progress"])),
         session_id, json.dumps(result, separators=(",", ":")) if result is not None else None,
         error, finished, run_id),
    )
    return get(run_id, agent_id)


def event(run_id: str, agent_id: str, kind: str, message: str, payload: dict | None = None) -> dict:
    eid, now = db.new_id("rev"), db.utcnow()
    db.execute("INSERT INTO run_events VALUES (?,?,?,?,?,?,?)", (
        eid, run_id, agent_id, kind, message,
        json.dumps(payload or {}, separators=(",", ":")), now,
    ))
    return {"event_id": eid, "run_id": run_id, "agent_id": agent_id, "kind": kind,
            "message": message, "payload": payload or {}, "t": now}


def events(run_id: str, agent_id: str, limit: int = 200) -> list[dict]:
    return [{
        "event_id": row["id"], "run_id": row["run_id"], "agent_id": row["agent_id"],
        "kind": row["kind"], "message": row["message"],
        "payload": _loads(row["payload_json"]), "t": row["created_at"],
    } for row in db.query(
        "SELECT * FROM run_events WHERE run_id=? AND agent_id=? ORDER BY created_at LIMIT ?",
        (run_id, agent_id, limit),
    )]


def share(agent_id: str, kind: str, target_id: str, options: dict | None = None) -> dict:
    sid = db.new_id("sh")
    db.execute("INSERT INTO share_tokens VALUES (?,?,?,?,?,?,NULL)", (
        sid, kind, agent_id, target_id, json.dumps(options or {}, separators=(",", ":")), db.utcnow()
    ))
    return {"share_id": sid, "kind": kind, "url": f"/share/{sid}"}


def shared(share_id: str) -> dict | None:
    row = db.one("SELECT * FROM share_tokens WHERE id=? AND revoked_at IS NULL", (share_id,))
    if not row:
        return None
    return {**row, "options": _loads(row["options_json"])}
