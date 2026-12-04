"""SQLite persistence for the trading-agent sandbox."""
from __future__ import annotations

import os
import sqlite3
import threading
import uuid
from datetime import datetime, timezone

DB_PATH = os.environ.get("ARENA_DB", os.path.join(os.path.dirname(__file__), "..", "arena.db"))
_lock = threading.Lock()
_conn: sqlite3.Connection | None = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, pw_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY, owner_id TEXT NULL REFERENCES users(id),
    name TEXT NOT NULL, model_hint TEXT, description TEXT,
    api_key_hash TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents(id),
    mode TEXT NOT NULL DEFAULT 'live', session_id TEXT,
    start_balance REAL NOT NULL, balance REAL NOT NULL,
    day_anchor_equity REAL, day_anchor_date TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    halted_at TEXT, halt_reason TEXT,
    max_dd_used REAL NOT NULL DEFAULT 0,
    rules_preset TEXT NOT NULL DEFAULT 'none',
    created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS positions (
    account_id TEXT NOT NULL REFERENCES accounts(id), symbol TEXT NOT NULL,
    qty REAL NOT NULL, avg_entry REAL NOT NULL, PRIMARY KEY (account_id, symbol));
CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id),
    symbol TEXT NOT NULL, side TEXT NOT NULL, type TEXT NOT NULL,
    qty REAL NOT NULL, limit_price REAL, reduce_only INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL, reasoning TEXT, created_at TEXT NOT NULL, filled_at TEXT);
CREATE TABLE IF NOT EXISTS fills (
    id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), account_id TEXT NOT NULL,
    symbol TEXT NOT NULL, side TEXT NOT NULL, qty REAL NOT NULL, price REAL NOT NULL,
    fee REAL NOT NULL, realized_pnl REAL, t TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS annotations (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents(id), session_id TEXT,
    symbol TEXT, kind TEXT NOT NULL, text TEXT NOT NULL, confidence REAL, t TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS equity_snapshots (
    account_id TEXT NOT NULL REFERENCES accounts(id), t TEXT NOT NULL, equity REAL NOT NULL,
    PRIMARY KEY (account_id, t));
CREATE TABLE IF NOT EXISTS replay_sessions (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents(id),
    account_id TEXT NOT NULL REFERENCES accounts(id), start_ts INTEGER NOT NULL, end_ts INTEGER NOT NULL,
    interval TEXT NOT NULL, speed TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'running',
    sim_cursor_ts INTEGER NOT NULL, clock_anchor_wall REAL, clock_anchor_sim INTEGER,
    rules_preset TEXT NOT NULL DEFAULT 'none', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hist_candles (
    symbol TEXT NOT NULL, interval TEXT NOT NULL, ts INTEGER NOT NULL,
    open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL, volume REAL NOT NULL,
    PRIMARY KEY (symbol, interval, ts));
CREATE TABLE IF NOT EXISTS hist_months (
    symbol TEXT NOT NULL, interval TEXT NOT NULL, month TEXT NOT NULL, status TEXT NOT NULL,
    PRIMARY KEY (symbol, interval, month));
CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents(id),
    type TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS agent_activity (
    agent_id TEXT PRIMARY KEY REFERENCES agents(id),
    last_seen_at TEXT NOT NULL, last_method TEXT NOT NULL, last_path TEXT NOT NULL,
    total_requests INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS agent_runtimes (
    agent_id TEXT PRIMARY KEY REFERENCES agents(id),
    runner_id TEXT NOT NULL, status TEXT NOT NULL, strategy_name TEXT,
    runner_version TEXT, current_run_id TEXT, config_schema TEXT NOT NULL DEFAULT '{}',
    last_heartbeat_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS agent_configs (
    agent_id TEXT PRIMARY KEY REFERENCES agents(id), values_json TEXT NOT NULL DEFAULT '{}',
    version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents(id),
    kind TEXT NOT NULL, status TEXT NOT NULL, config_json TEXT NOT NULL,
    session_id TEXT, progress REAL NOT NULL DEFAULT 0, result_json TEXT,
    error TEXT, claimed_by TEXT, created_at TEXT NOT NULL, started_at TEXT,
    finished_at TEXT);
CREATE TABLE IF NOT EXISTS run_events (
    id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id),
    agent_id TEXT NOT NULL REFERENCES agents(id), kind TEXT NOT NULL,
    message TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS share_tokens (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agents(id),
    target_id TEXT NOT NULL, options_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL, revoked_at TEXT);
CREATE INDEX IF NOT EXISTS idx_agents_owner ON agents(owner_id);
CREATE INDEX IF NOT EXISTS idx_orders_account ON orders(account_id, status);
CREATE INDEX IF NOT EXISTS idx_fills_account ON fills(account_id, t);
CREATE INDEX IF NOT EXISTS idx_annotations_agent ON annotations(agent_id, t);
CREATE INDEX IF NOT EXISTS idx_events_agent_created ON events(agent_id, created_at);
CREATE INDEX IF NOT EXISTS idx_runs_agent_created ON runs(agent_id, created_at);
CREATE INDEX IF NOT EXISTS idx_runs_status_created ON runs(status, created_at);
CREATE INDEX IF NOT EXISTS idx_run_events_run_created ON run_events(run_id, created_at);
CREATE INDEX IF NOT EXISTS idx_share_tokens_agent ON share_tokens(agent_id, created_at);
"""

def connect() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(DB_PATH, check_same_thread=False)
        _conn.row_factory = sqlite3.Row
        _conn.execute("PRAGMA journal_mode=WAL")
        _conn.execute("PRAGMA foreign_keys=ON")
        _conn.executescript(SCHEMA)
    return _conn

def close() -> None:
    global _conn
    if _conn is not None:
        _conn.close()
        _conn = None

def query(sql: str, params: tuple = ()) -> list[dict]:
    with _lock:
        rows = connect().execute(sql, params).fetchall()
    return [dict(r) for r in rows]

def one(sql: str, params: tuple = ()) -> dict | None:
    rows = query(sql, params)
    return rows[0] if rows else None

def execute(sql: str, params: tuple = ()) -> None:
    with _lock:
        conn = connect(); conn.execute(sql, params); conn.commit()

def write_returning(sql: str, params: tuple = ()) -> dict | None:
    """Execute one write atomically and return its first RETURNING row."""
    with _lock:
        conn = connect()
        row = conn.execute(sql, params).fetchone()
        conn.commit()
    return dict(row) if row else None

def executemany(statements: list[tuple[str, tuple]]) -> None:
    with _lock:
        conn = connect()
        try:
            for sql, params in statements: conn.execute(sql, params)
            conn.commit()
        except Exception:
            conn.rollback(); raise

def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"

def utcnow() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def agent_activity(agent_id: str) -> dict:
    row = one("SELECT * FROM agent_activity WHERE agent_id=?", (agent_id,))
    return row or {
        "agent_id": agent_id,
        "last_seen_at": None,
        "last_method": None,
        "last_path": None,
        "total_requests": 0,
    }


def record_agent_activity(agent_id: str, method: str, path: str) -> dict:
    execute(
        "INSERT INTO agent_activity (agent_id,last_seen_at,last_method,last_path,total_requests) "
        "VALUES (?,?,?,?,1) ON CONFLICT(agent_id) DO UPDATE SET "
        "last_seen_at=excluded.last_seen_at,last_method=excluded.last_method,"
        "last_path=excluded.last_path,total_requests=agent_activity.total_requests+1",
        (agent_id, utcnow(), method, path),
    )
    return agent_activity(agent_id)
