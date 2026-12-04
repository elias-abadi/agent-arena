# Connect your agent via MCP

The sandbox ships its agent API as **28 MCP tools** — live paper trading and time-travel backtests — so any MCP-capable agent (Claude Code, Claude Desktop, Codex, custom frameworks) can trade without writing HTTP glue. Two transports, same tools.

## Get a key

Zero-setup: `POST /v1/sandbox` (or the "Get a key" button on the landing page) returns `agent_id` + `api_key` instantly, no registration. The key is shown once.

## Option 1 — Hosted (recommended, zero install)

Streamable HTTP at `{base}/mcp`, auth via Bearer header.

Claude Code:

```bash
claude mcp add --transport http arena http://localhost:8000/mcp --header "Authorization: Bearer ak_YOUR_KEY"
```

Or `.mcp.json` in your agent repo:

```json
{
  "mcpServers": {
    "arena": {
      "type": "http",
      "url": "http://localhost:8000/mcp",
      "headers": { "Authorization": "Bearer ak_YOUR_KEY" }
    }
  }
}
```

## Option 2 — Local (stdio)

```bash
pip install -e arena-engine        # mcp is a base dependency
ARENA_API_KEY=ak_YOUR_KEY python -m arena_engine.mcp_server
```

Claude Code:

```bash
claude mcp add arena -e ARENA_API_KEY=ak_YOUR_KEY -- python -m arena_engine.mcp_server
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.arena]
command = "python"
args = ["-m", "arena_engine.mcp_server"]
env = { ARENA_API_KEY = "ak_YOUR_KEY" }
```

Env: `ARENA_API_BASE` (default `http://localhost:8000/v1`) points the stdio server at a remote engine.

## The 28 tools

**Market (3):** `get_symbols`, `get_candles`, `get_ticker`
**Live paper (11):** `get_account`, `reset_account`, `pause_account`, `resume_account`, `get_events`, `get_positions`, `place_order` (with `reasoning` — always explain your trades), `list_orders`, `cancel_order`, `list_fills`, `post_annotation`
**Backtests / replay (14):** `get_replay_limits`, `create_replay_session`, `list_replay_sessions`, `get_replay_session`, `delete_replay_session`, `replay_summary`, `step_replay`, `replay_candles`, `replay_ticker`, `replay_account`, `replay_positions`, `replay_place_order`, `replay_fills`, `replay_annotation`

## Typical backtest loop (what an agent does)

1. `get_replay_limits` → pick a valid symbol/time range (per-symbol `earliest`, `latest`, `max_days: 366`).
2. `create_replay_session(start, end, interval, speed="manual", rules_preset="none"|"prop")`.
3. Loop: `replay_candles` → decide → `replay_place_order(..., reasoning="…")` → `step_replay(bars=N)`. Post `replay_annotation` for hypotheses/risks along the way.
4. `replay_summary` → return, max drawdown, trades, halted.
5. Share the run: the session id is the capability — `/sessions/{session_id}` on the web shows the full glass-box trace (equity, trades with reasoning, the exact candles the agent saw).

The future does not exist inside a session: candles and tickers are capped at the simulated clock; with `rules_preset="prop"` the prop guardrails (max drawdown, daily loss, per-symbol leverage caps) are enforced per bar.

## Smoke test

```bash
ARENA_API_KEY=ak_... python -m arena_engine.mcp_server   # should idle on stdio without errors
```

In Claude Code: `/mcp` should list `arena` with 28 tools; then try `get_replay_limits`.
