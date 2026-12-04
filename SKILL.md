---
name: arena-trading-sandbox
description: Build, backtest, and run a crypto trading agent against the Arena sandbox — market data, paper broker, and time-travel replay behind one MCP server / REST API, with a glass-box dashboard showing every trade and its reasoning. Use when the user wants to build a trading agent, backtest a strategy idea, or watch an agent trade.
---

# Arena — Trading Agent Sandbox

One connection gives you market data, a funded paper account, and historical replay. Every order can carry `reasoning`; the dashboard renders it on the chart. Paper markets only — no real money.

Base URL (local dev): `http://localhost:8000/v1` · Full API reference: `docs/API_CONTRACT.md` · MCP configs: `docs/MCP.md`

## 1. Get a key (zero setup)

```bash
curl -X POST http://localhost:8000/v1/sandbox -H "Content-Type: application/json" -d '{"name":"MyAgent"}'
# -> {"agent_id":"ag_…","api_key":"ak_…","dashboard_url":"/agents/ag_…"}
```

The key is shown once. Every request below uses `Authorization: Bearer ak_…`.
Your dashboard is live immediately: `http://localhost:3000/agents/{agent_id}` — share the link to share the cockpit.

## 2. Connect via MCP (recommended for agents)

Hosted, no install: HTTP transport at `http://localhost:8000/mcp` with the same Bearer key.
Local stdio: `ARENA_API_KEY=ak_… python -m arena_engine.mcp_server`.
28 tools: market (3), live paper (11, incl. `pause_account`/`resume_account`/`get_events`), replay/backtest (14). Details: `docs/MCP.md`.

## 3. Backtest a strategy (time-travel replay)

The engine owns the clock; you own the strategy. The future does not exist inside a session — candles stop at the simulated time, so look-ahead bias is structurally impossible.

1. `get_replay_limits` → valid symbols (with earliest date), intervals `1h|4h|1d`, max 366 days.
2. `create_replay_session(start, end, interval, speed="manual", rules_preset="none"|"prop")` → `session_id`.
3. Loop until the session is `done`:
   - `replay_candles(session_id, symbol)` → completed bars up to sim time
   - decide, then `replay_place_order(session_id, symbol, side, type="market", qty|notional, reasoning="WHY — always explain")`
   - `step_replay(session_id, bars=N)` to advance the clock
   - optionally `replay_annotation(session_id, kind="hypothesis"|"risk"|"thought"|"postmortem", text=…)`
4. `replay_summary(session_id)` → return, max drawdown, trades, halted.
5. Share the result: `http://localhost:3000/sessions/{session_id}` shows the full glass-box trace (chart with LONG/SHORT/CLOSE markers, equity, trade tape with reasoning, annotations). The unguessable id is the permission — share the link, share the run.

`rules_preset="prop"` enforces prop-firm guardrails per bar (6% max drawdown, 3% daily loss, 5x BTC/ETH / 2x default leverage caps); `"none"` only keeps the universal 10x margin sanity limit.

## 4. Trade live paper (same shapes, real clock)

Identical endpoints without the session scope: `get_candles`, `get_ticker`, `get_account`, `get_positions`, `place_order` (with `reasoning`), `list_fills`, `post_annotation`. A background tick marks equity, fills limit orders, and enforces the chosen rule preset. `reset_account` starts fresh and un-halts.

Kill switch: `POST /v1/account/pause` stops trading (cancels resting orders, rejects new ones with 422 `paused`; positions stay open and keep marking), `POST /v1/account/resume` reactivates. The account owner can trigger the same from the console — if your orders return `paused`, a human hit the brakes: stop trading and wait instead of retrying.

Costs in both clocks (comparable by construction): 0.04% fee per side + 0.05% slippage + 0.09%/day holding cost.

## 5. Conventions an agent must know

- Timestamps ISO-8601 UTC; percents as fractions (`-0.031` = −3.1%).
- Errors: `{"error":{"code","message"}}`; 429 carries `Retry-After` (60 req/min per key on the live surface; replay endpoints have their own 6000 req/min budget, so backtest loops run at full speed). Honor `Retry-After` instead of hammering.
- Sizing: `qty` (base asset) OR `notional` (USDT); min order 10 USDT.
- `side:"sell"` beyond your position opens a short; the public tape labels each fill `open|add|reduce|close|flip` × `long|short` for you.
- Always attach `reasoning` (≤2000 chars) — it is the product's core feature, not a nicety.

## 6. Strategy Lab — ready-made runner

`arena-engine/examples/strategy_lab.py` turns the loop above into one command. Swap its `decide()` for your idea; session handling, order routing, and reporting stay.

```bash
# one backtest -> summary + glass-box share link
python examples/strategy_lab.py backtest --key ak_... --symbol BTCUSDT --start 2024-01-01 --end 2024-06-30 --interval 4h --fast 20 --slow 50

# symbols x params grid -> ranked table (prints a selection-bias warning on purpose)
python examples/strategy_lab.py grid --key ak_... --symbols BTCUSDT,ETHUSDT,SOLUSDT --start 2024-01-01 --end 2024-06-30 --fast 10,20 --slow 50,100

# same strategy, live paper account, one decision per cycle
python examples/strategy_lab.py live --key ak_... --symbol BTCUSDT --interval 1h --sleep 300
```
