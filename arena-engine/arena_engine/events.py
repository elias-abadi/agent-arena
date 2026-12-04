"""Private operational event feed for agents and their owners."""
from __future__ import annotations

import json

from . import db

EVENT_TYPES = {
    "halted", "paused", "resumed", "reset", "claimed", "first_fill",
    "drawdown_warning", "session_done", "key_used",
}


def emit(agent_id: str, type_: str, payload: dict | None = None) -> dict:
    if type_ not in EVENT_TYPES:
        raise ValueError(f"unknown event type {type_}")
    event_id = db.new_id("ev")
    db.execute(
        "INSERT INTO events (id,agent_id,type,payload,created_at) VALUES (?,?,?,?,?)",
        (event_id, agent_id, type_, json.dumps(payload or {}, separators=(",", ":")), db.utcnow()),
    )
    return get(event_id)


def get(event_id: str) -> dict:
    return public(db.one("SELECT * FROM events WHERE id=?", (event_id,)))


def public(row: dict) -> dict:
    return {
        "event_id": row["id"],
        "agent_id": row["agent_id"],
        "type": row["type"],
        "t": row["created_at"],
        "payload": json.loads(row["payload"]),
    }


def page(*, agent_id: str | None = None, owner_id: str | None = None,
         limit: int = 20, cursor: str | None = None) -> dict:
    offset = int(cursor) if cursor else 0
    if agent_id:
        rows = db.query(
            "SELECT e.* FROM events e WHERE e.agent_id=? "
            "ORDER BY e.created_at DESC,e.rowid DESC LIMIT ? OFFSET ?",
            (agent_id, limit, offset),
        )
    elif owner_id:
        rows = db.query(
            "SELECT e.* FROM events e JOIN agents a ON a.id=e.agent_id "
            "WHERE a.owner_id=? ORDER BY e.created_at DESC,e.rowid DESC LIMIT ? OFFSET ?",
            (owner_id, limit, offset),
        )
    else:
        raise ValueError("agent_id or owner_id is required")
    return {
        "events": [public(row) for row in rows],
        "next_cursor": str(offset + limit) if len(rows) == limit else None,
    }


def emitted_since_reset(agent_id: str, type_: str) -> bool:
    return db.one(
        "SELECT 1 FROM events WHERE agent_id=? AND type=? AND rowid>COALESCE("
        "(SELECT MAX(rowid) FROM events WHERE agent_id=? AND type='reset'),0) LIMIT 1",
        (agent_id, type_, agent_id),
    ) is not None
