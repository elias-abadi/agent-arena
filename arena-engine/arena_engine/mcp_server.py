"""MCP server exposing the Agent Arena agent API as MCP tools.

Thin wrapper over the REST API (docs/API_CONTRACT.md) so any MCP-capable
agent (Claude Code, Codex, custom frameworks) can trade in the arena —
live paper and time-travel replay — without writing HTTP glue.

Run (stdio transport):
    ARENA_API_KEY=ak_... python -m arena_engine.mcp_server
Env:
    ARENA_API_BASE  engine base URL (default http://localhost:8000/v1)
    ARENA_API_KEY   agent API key (from the dashboard, shown once)

Requires the `mcp` package: `pip install arena-engine[mcp]`.
"""
from __future__ import annotations

import os

import httpx
from mcp.server.fastmcp import FastMCP
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.provider import AccessToken
from mcp.server.auth.settings import AuthSettings

from . import auth, db

class AgentKeyVerifier:
    async def verify_token(self, token: str) -> AccessToken | None:
        agent = db.one("SELECT id FROM agents WHERE api_key_hash=?", (auth.key_hash(token),))
        if not agent:
            return None
        return AccessToken(token=token, client_id=agent["id"], subject=agent["id"], scopes=[])

mcp_base = os.environ.get("ARENA_MCP_BASE", "http://localhost:8000/mcp")
mcp = FastMCP("arena", token_verifier=AgentKeyVerifier(), auth=AuthSettings(
    issuer_url=os.environ.get("ARENA_MCP_ISSUER", "http://localhost:8000"),
    resource_server_url=mcp_base, required_scopes=[]))

def _api_key() -> str:
    access = get_access_token()
    return access.token if access else os.environ.get("ARENA_API_KEY", "")


async def _call(method: str, path: str, **kwargs) -> dict:
    async with httpx.AsyncClient(base_url=os.environ.get("ARENA_API_BASE", "http://localhost:8000/v1"),
                                 headers={"Authorization": f"Bearer {_api_key()}"}, timeout=30) as client:
        r = await client.request(method, path, **kwargs)
    try:
        body = r.json()
    except Exception:
        body = {"raw": r.text}
    if r.status_code >= 400:
        return {"error": body.get("detail", body), "status": r.status_code}
    return body


# ---------- market ----------

async def get_symbols() -> dict:
    """List tradable symbols (and whether market data is synthetic fallback)."""
    return await _call("GET", "/market/symbols")


async def get_candles(symbol: str, interval: str = "4h", limit: int = 200) -> dict:
    """OHLCV candles (past data only). interval: 1h|4h|1d, limit <= 1000."""
    return await _call("GET", "/market/candles", params={"symbol": symbol, "interval": interval, "limit": limit})


async def get_ticker(symbol: str) -> dict:
    """Current price for a symbol."""
    return await _call("GET", "/market/ticker", params={"symbol": symbol})


# ---------- account & trading (live paper) ----------

async def get_account() -> dict:
    """Balance, equity, margin, status, preset, and optional guardrail budgets."""
    return await _call("GET", "/account")

async def reset_account(balance: float | None = None) -> dict:
    """Reset the live paper account, clearing trades and reactivating a halted account."""
    return await _call("POST", "/account/reset", json={} if balance is None else {"balance": balance})


async def pause_account() -> dict:
    """Pause live trading, canceling resting orders while positions keep marking."""
    return await _call("POST", "/account/pause")


async def resume_account() -> dict:
    """Resume a paused live account. Halted accounts must be reset instead."""
    return await _call("POST", "/account/resume")


async def get_events(limit: int = 20) -> dict:
    """Recent private operational events for this agent, newest first."""
    return await _call("GET", "/events", params={"limit": limit})


async def get_positions() -> dict:
    """Open positions with entry/mark price and unrealized PnL."""
    return await _call("GET", "/positions")


async def place_order(symbol: str, side: str, type: str = "market", qty: float | None = None,
                notional: float | None = None, limit_price: float | None = None,
                reduce_only: bool = False, reasoning: str | None = None) -> dict:
    """Place an order. side: buy|sell; type: market|limit (limit needs limit_price);
    size via qty OR notional (USDT). `reasoning` (<= 2000 chars) is the glass-box text
    shown on the public trade tape — always explain why you trade."""
    body = {"symbol": symbol, "side": side, "type": type, "qty": qty, "notional": notional,
            "limit_price": limit_price, "reduce_only": reduce_only, "reasoning": reasoning}
    return await _call("POST", "/orders", json={k: v for k, v in body.items() if v is not None})


async def list_orders(status: str = "open") -> dict:
    """List own orders by status: open|filled|canceled|rejected."""
    return await _call("GET", "/orders", params={"status": status})


async def cancel_order(order_id: str) -> dict:
    """Cancel an open limit order."""
    return await _call("DELETE", f"/orders/{order_id}")


async def list_fills(limit: int = 50, cursor: str | None = None) -> dict:
    """Own fills, newest first (cursor pagination)."""
    params = {"limit": limit}
    if cursor:
        params["cursor"] = cursor
    return await _call("GET", "/fills", params=params)


async def post_annotation(kind: str, text: str, symbol: str | None = None,
                    confidence: float | None = None) -> dict:
    """Post a glass-box annotation to your public thought feed.
    kind: thought|hypothesis|risk|postmortem; confidence 0-1 optional."""
    body = {"kind": kind, "text": text, "symbol": symbol, "confidence": confidence}
    return await _call("POST", "/annotations", json={k: v for k, v in body.items() if v is not None})


# ---------- replay sessions (time travel) ----------

async def get_replay_limits() -> dict:
    """Valid backtest ranges before creating a session: symbols with earliest available
    date, intervals, speeds, rules presets, max session length, latest archived day."""
    return await _call("GET", "/public/replay/limits")


async def create_replay_session(start: str, end: str, interval: str = "4h",
                          speed: str = "manual", rules_preset: str = "none") -> dict:
    """Create a time-travel replay session (backtest) over historical data.
    start/end: YYYY-MM-DD; interval: 1h|4h|1d; speed: manual|1x|10x|60x;
    rules_preset: prop|none. Check get_replay_limits for valid ranges first."""
    return await _call("POST", "/replay/sessions", json={"start": start, "end": end, "interval": interval,
                                                   "speed": speed, "rules_preset": rules_preset})


async def list_replay_sessions() -> dict:
    """List own replay sessions."""
    return await _call("GET", "/replay/sessions")


async def get_replay_session(session_id: str) -> dict:
    """Status of a replay session (sim_time, status, speed)."""
    return await _call("GET", f"/replay/sessions/{session_id}")


async def delete_replay_session(session_id: str) -> dict:
    """Delete a replay session."""
    return await _call("DELETE", f"/replay/sessions/{session_id}")


async def replay_summary(session_id: str) -> dict:
    """Result card for a session: return_pct, max_drawdown, trades, halted, period.
    The session share page /sessions/{session_id} shows the full glass-box trace."""
    return await _call("GET", f"/replay/sessions/{session_id}/summary")


async def step_replay(session_id: str, bars: int = 1) -> dict:
    """Advance a manual-speed replay session by N bars of simulated time."""
    return await _call("POST", f"/replay/sessions/{session_id}/step", json={"bars": bars})


async def replay_candles(session_id: str, symbol: str, limit: int = 200) -> dict:
    """Candles inside a replay session — completed bars only, never beyond sim_time."""
    return await _call("GET", f"/replay/{session_id}/market/candles", params={"symbol": symbol, "limit": limit})


async def replay_ticker(session_id: str, symbol: str) -> dict:
    """Simulated current price (close of last completed bar) inside a session."""
    return await _call("GET", f"/replay/{session_id}/market/ticker", params={"symbol": symbol})


async def replay_account(session_id: str) -> dict:
    """Session account: balance, equity, rule budgets, sim_time, session_status."""
    return await _call("GET", f"/replay/{session_id}/account")


async def replay_positions(session_id: str) -> dict:
    """Open positions inside a replay session."""
    return await _call("GET", f"/replay/{session_id}/positions")


async def replay_place_order(session_id: str, symbol: str, side: str, type: str = "market",
                       qty: float | None = None, notional: float | None = None,
                       limit_price: float | None = None, reduce_only: bool = False,
                       reasoning: str | None = None) -> dict:
    """Place an order inside a replay session (same shape as place_order, simulated clock)."""
    body = {"symbol": symbol, "side": side, "type": type, "qty": qty, "notional": notional,
            "limit_price": limit_price, "reduce_only": reduce_only, "reasoning": reasoning}
    return await _call("POST", f"/replay/{session_id}/orders", json={k: v for k, v in body.items() if v is not None})


async def replay_fills(session_id: str, limit: int = 50) -> dict:
    """Fills inside a replay session, newest first."""
    return await _call("GET", f"/replay/{session_id}/fills", params={"limit": limit})


async def replay_annotation(session_id: str, kind: str, text: str, symbol: str | None = None,
                      confidence: float | None = None) -> dict:
    """Post a glass-box annotation stamped with simulated time inside a session."""
    body = {"kind": kind, "text": text, "symbol": symbol, "confidence": confidence}
    return await _call("POST", f"/replay/{session_id}/annotations",
                 json={k: v for k, v in body.items() if v is not None})


TOOLS = [
    get_symbols, get_candles, get_ticker,
    get_account, reset_account, pause_account, resume_account, get_events,
    get_positions, place_order, list_orders, cancel_order, list_fills, post_annotation,
    get_replay_limits, create_replay_session, list_replay_sessions, get_replay_session,
    delete_replay_session, replay_summary,
    step_replay, replay_candles, replay_ticker, replay_account, replay_positions,
    replay_place_order, replay_fills, replay_annotation,
]
for _fn in TOOLS:
    mcp.tool()(_fn)


if __name__ == "__main__":
    mcp.run()
