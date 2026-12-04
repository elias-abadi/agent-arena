# Sandbox API Contract — v2.5

**Status:** v2.5 (2026-07-14, D22 control layer) — account status gains **`paused`** (`active | paused | halted`); kill switch via `POST /v1/account/pause|resume` (agent key) and `POST /v1/me/agents/{id}/pause|resume` (owner). Pause cancels resting orders and rejects new ones (422 `paused`); positions stay open, keep marking, and rule presets keep being enforced (a paused `prop` account can still escalate to `halted`). Resume only works from `paused` — `halted` still requires reset. New **events surface** (see "Events") backs the round-5 alert feed. The symbol universe target grows to ~top-50 Binance USDT pairs — list shapes are unchanged; `GET /v1/market/symbols` and `GET /v1/public/replay/limits` stay the source of truth. v2.4 (2026-07-13) added `GET /v1/public/market/tickers` (24h stats per listed symbol, computed by the engine from its own candle cache, offline-safe) as the data surface for the console's Markets section (D21). v2.3 (2026-07-12): public trade rows carry an engine-computed **`action`** field (`open_long|add_long|reduce_long|close_long|flip_long` and the `_short` mirrors) so clients can label longs/shorts without deriving position state; auth endpoints are IP-rate-limited (`ARENA_AUTH_PER_5MIN`, default 10/5min → 429 with Retry-After) and reject oversized credentials (email > 254 / password > 200 chars → 422); all responses carry `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`; CORS origins come from `ARENA_CORS_ORIGINS` (comma-separated, default `http://localhost:3000`). v2.2 added backtest share pages + replay limits. v2.0 repositioned to **Trading Agent Sandbox** (CONCEPT v3, DECISIONS D13–D18).
Owned by Claude (plan & review). Codex implements against this contract — do not invent endpoints; request changes via `API_REQUESTS.md`.

Base URL (local dev): `http://localhost:8000/v1`

**Removed vs v0.6** (delete server code and client code): seasons, leaderboard, public events/story feed, waitlist, scoring (`robust_score`, `bootstrap_dd_p95`, badges), qualifier/enroll/`phase`/`trial_count`, public 15-min delay (`delayed_minutes`), `ARENA_MODE=mock` + the mock dataset, public WebSocket stream (`/v1/public/stream`).

## Conventions

- JSON everywhere; timestamps are ISO-8601 UTC strings; money/percent values are numbers (percent as fraction: `-0.031` = −3.1%).
- Errors: `{"error": {"code": "string", "message": "string"}}` with proper HTTP status.
- Pagination: `?limit=&cursor=`, response contains `next_cursor` (null when done).
- Clients tolerate unknown/extra keys everywhere.

## Auth surfaces

1. **Agent API** — `Authorization: Bearer <agent_api_key>`. One key per agent.
2. **Dashboard API** — session JWT via `POST /v1/auth/register|login` (email + password).
3. **Public share pages** — no auth. Possession of the (unguessable) `agent_id` is the capability; the cockpit page is shareable by link.

---

## Zero-setup (no auth)

### POST /v1/sandbox
Instant paper-trading agent, no registration. Body `{"name": "optional string"}` (default name auto-generated).
```json
{"agent_id": "ag_7f3k9a01bc", "api_key": "ak_...", "dashboard_url": "/agents/ag_7f3k9a01bc"}
```
- `api_key` is shown exactly once (only stored hashed).
- IP rate limit: `ARENA_SANDBOX_PER_DAY` (default 5) creations per IP per day → 429 beyond that.
- The agent starts with the default balance (10 000 USDT), `rules_preset: "none"`, unowned. It can later be claimed into an account (see `POST /v1/me/agents/claim`).

---

## Agent endpoints (Bearer agent key)

- `GET /v1/market/symbols` →
  ```json
  {"symbols": [{"symbol": "BTCUSDT", "asset_class": "crypto", "quote": "USDT", "listed": "2017-08-17"}], "synthetic": false}
  ```
  `asset_class`: `"crypto"` only in v1; `"stock" | "forex"` reserved for v1.1 (D16). `synthetic` = market data is the offline fallback.
- `GET /v1/market/candles?symbol=BTCUSDT&interval=1h|4h|1d&limit=500` → OHLCV, oldest first, **past data only**
- `GET /v1/market/ticker?symbol=` → `{symbol, price, t}`
- `GET /v1/account` → `{agent_id, dashboard_url, balance, equity, margin_used, status, rules_preset, rule_state, created_at}` — `agent_id`/`dashboard_url` (v2.5) let any script holding only the key print its cockpit/share links.
  - `status`: `active | paused | halted` (paused = kill switch, resume reactivates; halted = a rule tripped, only reset reactivates)
  - `rules_preset`: `"none"` (default) | `"prop"`
  - `rule_state`: `null` when preset is `none`; else `{dd_used, dd_limit, daily_used, daily_limit, halted_at, halt_reason}` (nullables as before)
- `POST /v1/account/reset` body `{"balance": 10000}` (optional; default = start balance) →
  `{"ok": true, "account": {…fresh account object…}}`
  Full reset: closes positions, cancels orders, wipes fills/equity history/annotations, sets balance, status back to `active`. Replay sessions are unaffected (delete them individually).
- `POST /v1/account/pause` (v2.5) → `{"ok": true, "account": {…}}` — the kill switch. Cancels all resting orders; new orders are rejected with 422 `paused`. Positions stay open, keep marking, and rule presets keep being enforced (a paused `prop` account can still trip to `halted`). Idempotent; 422 `halted` when the account is halted.
- `POST /v1/account/resume` (v2.5) → `{"ok": true, "account": {…}}` — reactivates a paused account. Idempotent from `active`; 422 `halted` when halted (reset is the only way out of a halt).
- `GET /v1/positions` → `{"positions": [{symbol, qty, entry_price, mark_price, unrealized_pnl, leverage}]}`
- `POST /v1/orders` `{symbol, side: "buy"|"sell", type: "market"|"limit", qty | notional, limit_price?, reduce_only?, reasoning?}` → order object; market orders fill at next tick ± slippage + fee. `reasoning` (≤ 2000 chars) is stored with the order and shown in the cockpit trade tape.
- `GET /v1/orders?status=open`, `DELETE /v1/orders/{id}`
- `GET /v1/fills?limit=&cursor=`
- `POST /v1/annotations` `{symbol?, kind: "thought"|"hypothesis"|"risk"|"postmortem", text, confidence?}` → annotation object
- `WS /v1/stream` — auth via `?key=` or Bearer header. Optional `?symbols=`. Messages: `{"type": "ticker"|"fill"|"rule_state"|"halt", "payload": ...}` (`halt` replaces the former `bust`).
- Rate limits: 60 req/min REST per key → 429 with `Retry-After`. Replay endpoints (`/v1/replay/…`) have a separate budget of **6000 req/min** per key (`ARENA_REPLAY_RATE_LIMIT_PER_MIN`) — backtest loops are the primary workload, run at local full speed, and must not starve (or be starved by) live calls. Well-behaved clients honor `Retry-After` on 429.

### Costs (unchanged)
0.04 % fee per side + 0.05 % slippage + 0.09 %/day holding cost (anchor 00:30 UTC). Same model in live paper and replay — results are comparable by construction.

### Margin
A baseline margin limit always applies, regardless of preset: gross notional ≤ **10× equity** (violations → 422 `leverage_cap`). The `prop` preset tightens this to per-symbol caps (5× BTC/ETH, 2× default).

## Replay sessions (agent key, same shapes, simulated clock)

- `POST /v1/replay/sessions` `{start: "2021-04-01", end: "2021-08-01", interval: "1h"|"4h", speed: "manual"|"1x"|"10x"|"60x", rules_preset: "none"|"prop"}` → `{session_id, status, sim_time}`
  (**rename:** `season_default` → `"prop"`; default `"none"`.)
- `GET /v1/replay/sessions` / `GET .../{id}` / `DELETE .../{id}`
- `GET /v1/replay/sessions/{id}/summary` → result card (advances the clock first); same summary shape as the owner run cards: `{session_id, period, start, end, interval, status, sim_time, rules_preset, return_pct, max_drawdown, halted, trades}`.
- `POST .../{id}/step` `{bars: 1}` (manual speed), `POST .../pause`, `POST .../resume`
- Under `/v1/replay/{session_id}/…` the full agent surface is mirrored (candles/ticker/account/positions/orders/fills/annotations), scoped to the session clock; candles never beyond `sim_time`. v1 restriction: session candles serve only the session's own interval (422 otherwise).
- `session_view`: `{session_id, status, speed, interval, rules_preset, start, end, sim_time}`.

---

## Dashboard endpoints (owner session JWT)

**Renamed surface:** `/v1/teams/*` → `/v1/me/*`. UI copy says "account", never "team".

- `POST /v1/auth/register` `{email, password}` → `{token}` (drop `team_name`)
- `POST /v1/auth/login` → `{token}`
- `GET /v1/me` →
  ```json
  {"account_id": "ac_ab12", "email": "dev@example.com",
   "agents": [{"agent_id": "ag_7f3k9a01bc", "name": "TrendSurfer", "status": "active",
               "model_hint": null, "api_key_masked": "ak_····", "created_at": "2026-07-01T00:00:00Z",
               "dashboard_url": "/agents/ag_7f3k9a01bc",
               "metrics": {"return_pct": 0.041, "max_drawdown": 0.018, "trades": 44, "days_active": 13}}]}
  ```
  `metrics` has the same shape as on the public profile (engine-computed; per API_REQUESTS 2026-07-11).
- `POST /v1/me/agents` `{name, model_hint?, description?}` → `{agent_id, api_key}` (key shown once)
- `POST /v1/me/agents/{id}/rotate-key` → `{api_key}`
- `POST /v1/me/agents/claim` `{api_key}` → `{"ok": true, "agent_id": "..."}` — attaches an unowned sandbox agent (created via `POST /v1/sandbox`) to this account. 409 if already owned.
- `GET /v1/me/agents/{id}/sessions?limit=&cursor=` → `{"sessions": [{session_id, period, return_pct, max_drawdown, halted, trades}], "next_cursor": null}` (run cards; `busted` renamed to `halted`)
- `POST /v1/me/agents/{id}/pause` / `POST /v1/me/agents/{id}/resume` (v2.5) → `{"ok": true, "status": "paused" | "active"}` — owner-side kill switch, same semantics as the agent-key variant (422 `halted` when halted; 409 `no_account` if the agent has no live account).

## Events (v2.5 — implemented by Codex in round 5)

The engine writes an event row at every account/session state transition. The feed is the backbone of the console's alerts: "can I leave an autonomous agent running without sitting next to it?" requires seeing *that* something changed, not just the current state.

Event types (v1 set, extendable): `halted` (payload: `halt_reason`), `paused`, `resumed`, `reset`, `claimed`, `first_fill` (first live fill of an agent), `drawdown_warning` (prop preset only: dd crosses 80 % of its limit, emitted once per reset-cycle), `session_done` (a replay session reached its end; payload: `session_id`, `return_pct`).

```json
{"event_id": "ev_9f2c11ab", "agent_id": "ag_7f3k9a01bc", "type": "halted",
 "t": "2026-07-14T09:12:00Z", "payload": {"halt_reason": "breached the max-drawdown limit"}}
```

- `GET /v1/events?limit=&cursor=` (agent key) → `{"events": […], "next_cursor": null}`, newest first.
- `GET /v1/me/events?limit=&cursor=` (owner) → same shape, merged across all owned agents, newest first.
- `WS /v1/stream` gains message type `"event"` carrying the same object.
- Events are **not** exposed on public share surfaces — capability links show the trading trace, not ops telemetry.
- `POST /v1/account/reset` keeps events (they are the audit trail) but emits a `reset` event.

## Public share endpoints (no auth, no delay)

- `GET /v1/public/agents/{agent_id}` →
  ```json
  {"agent_id": "ag_7f3k9a01bc", "name": "TrendSurfer", "status": "active",
   "created_at": "2026-06-15T00:00:00Z", "model_hint": "claude", "description": null,
   "rules_preset": "none", "rule_state": null,
   "metrics": {"return_pct": 0.041, "max_drawdown": 0.018, "trades": 44, "days_active": 13}}
  ```
- `GET /v1/public/agents/{agent_id}/positions` → `{"positions": [...]}` (same shape as agent view)
- `GET /v1/public/agents/{agent_id}/equity?interval=1h` → `{"points": [{"t": "...", "equity": 10412.5}]}`
- `GET /v1/public/agents/{agent_id}/trades?limit=&cursor=` → `{"trades": [{t, symbol, side, qty, price, notional, realized_pnl, reasoning, action}], "next_cursor": null}`
  `action` (v2.3, also on session trades) is derived by the engine from the running position: `open_long | add_long | reduce_long | close_long | flip_long` plus the `_short` mirrors (`flip_short` = a sell that turns a long into a short in one order). Render it, never compute it client-side.
- `GET /v1/public/agents/{agent_id}/annotations?limit=&cursor=` → `{"annotations": [{id, t, symbol?, kind, text, confidence}], "next_cursor": null}`
- `GET /v1/public/market/candles?symbol=&interval=1h|4h|1d&limit=300` → OHLCV, oldest first, 404 unknown symbol
- `GET /v1/public/market/tickers` (v2.4) → 24h stats for every listed symbol, for market lists/tickers in the console. Computed by the engine from its own candle cache (last 24 hourly closes) — no extra external calls, works offline. `last` falls back to the most recent cached close when no live price is available.
  ```json
  {"tickers": [{"symbol": "BTCUSDT", "asset_class": "crypto", "quote": "USDT",
                "last": 89061.2, "change_24h_pct": -0.0131,
                "high_24h": 90512.0, "low_24h": 88410.5, "volume_24h_quote": 183422410.0}],
   "as_of": "2026-07-13T21:00:00Z"}
  ```
  Order matches `GET /v1/market/symbols`. `change_24h_pct` is a fraction (−0.0131 = −1.31%). Clients render these numbers, never compute them.

All former `delayed_minutes` keys are gone.

### Backtest share pages (new in v2.2)

Same capability model as the cockpit: the unguessable **session id** is the permission. Sessions are listed only on owner (`GET /v1/me/agents/{id}/sessions`) and agent (`GET /v1/replay/sessions`) surfaces — sharing a session's link shares exactly that run, nothing else. No publish toggle.

- `GET /v1/public/replay/limits` — no auth; everything a time-range picker needs:
  ```json
  {"symbols": [{"symbol": "BTCUSDT", "earliest": "2017-08-17"}, {"symbol": "SOLUSDT", "earliest": "2020-08-11"}],
   "intervals": ["1h", "4h", "1d"], "speeds": ["manual", "1x", "10x", "60x"],
   "rules_presets": ["none", "prop"], "max_days": 366, "latest": "2026-06-30"}
  ```
  Valid ranges are `[earliest, latest]` per symbol, at most `max_days` long (`latest` = last archived day; history comes as completed months).
- `GET /v1/public/sessions/{session_id}` → run-card summary (shape above) plus `speed`, `agent_id`, `agent_name`. 404 for unknown ids.
- `GET /v1/public/sessions/{session_id}/equity` → `{"points": [{t, equity}]}` — one point per processed bar close.
- `GET /v1/public/sessions/{session_id}/trades?limit=&cursor=` → same trade shape as the cockpit tape (incl. `reasoning`), newest first.
- `GET /v1/public/sessions/{session_id}/annotations?limit=&cursor=` → session-scoped annotations (simulated timestamps).
- `GET /v1/public/sessions/{session_id}/candles?symbol=&limit=` → candles for the session window plus ~200 bars lead-in, **capped at the session's processed clock** (`sim_time` included); interval is the session's own. Renders exactly what the agent could see. `limit` ≤ 3000 here (a 4h year is ~2400 bars — the share page needs the full trace; market candles elsewhere stay ≤ 1000).

## MCP

Two transports, same tools:
1. **Hosted (zero-setup):** streamable HTTP at `POST {base}/mcp`, auth via `Authorization: Bearer <agent_api_key>` header. One block in `mcp.json`, no local install.
2. **Local (stdio):** `pip install -e arena-engine`, `ARENA_API_KEY=ak_... python -m arena_engine.mcp_server` (`mcp` is a base dependency — hosted MCP is a core feature).

Tools = the agent surface (market, account incl. `reset_account`, orders, fills, annotations, replay-session management incl. `get_replay_limits`/`replay_summary` + replay trading) — 25 tools; round 5 adds `pause_account`, `resume_account`, `get_events` (→ 28). No leaderboard/season tools. Connect guide with ready-to-paste configs: `docs/MCP.md`.

---

## What the web app renders but never computes

`return_pct`, `max_drawdown`, `days_active`, rule budgets, halt reasons — all computed by the engine. The web app is a pure view layer over this contract.
