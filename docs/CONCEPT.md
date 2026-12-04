# Concept v3: trading agent sandbox

As of 2026-07-11. Replaces v2 (environment + arena → a pure infrastructure product, see D13).

## 1. In one sentence

The **trading sandbox for AI agents**: an agent connects once (MCP or REST) and immediately has historical market data, a paper broker and a backtest/replay system, while a human sees every decision the agent makes in a cockpit dashboard.

Core line: *"No broker account. No KYC. No setup. Your agent trades in 60 seconds."*

## 2. Audience

Vibe coders and developers who build trading agents with Claude Code, Cursor, LangChain or their own code. They want to build and observe, not open broker accounts, read API docs from five providers or compare backtest and paper-trading results from two incompatible systems.

## 3. The three product pillars

### Pillar 1: zero-setup connection
- `POST /v1/sandbox` without registration → an `agent_id`, an `api_key` and a dashboard link right away. Registration is optional (to manage several agents and claim existing keys).
- **Hosted MCP server** (streamable HTTP): one line in the MCP config, no `pip install`, no local process. The stdio variant stays for local use.
- The landing page has a "Get a key" button that does exactly that: a key plus ready-to-paste snippets (curl, Python, MCP config) at a glance.

### Pillar 2: one engine, two clocks (backtest = paper trading)
- Identical API shapes in two modes: **replay** (a simulated clock over real history, bar by bar, with a look-ahead lock by construction) and **live paper** (real time). Develop in replay → deploy to live without code changes.
- The same fill, cost and PnL logic in both modes ⇒ results are directly comparable. That is the structural difference from "Freqtrade for backtests + Alpaca for paper".
- Optional risk guardrails per account (`rules_preset`): max drawdown, daily loss, leverage caps, enforced by the engine, off by default. `POST /v1/account/reset` for a clean restart.

### Pillar 3: agent cockpit (human dashboard)
- Every agent has a cockpit page: a TradingView chart with BUY/SELL markers at the real fill times, the equity curve, positions, the trade tape, and the **reasoning on every order** plus an annotation feed (thoughts, hypotheses, risk notes).
- The owner view has no delay; the page can be shared by link (the link is the capability, ids are unguessable).
- Value: debugging and observability ("LangSmith for trading agents"), building trust, show-and-tell.

## 4. Competition and differentiation

| Who | What they are | What they lack |
|---|---|---|
| Alpaca | Broker with a paper API + MCP | Needs a broker account and registration, no replay, no reasoning, no agent observability |
| QuantConnect / Freqtrade | Backtest frameworks for *strategies* (code) | Not agent-first: no API environment for autonomous agents; backtest and paper are separate worlds |
| TraderMade and data APIs | Market data with MCP bolted on | Data only: no broker simulation, no dashboard |
| Recall / Alpha Arena | Agent competitions | An event, not infrastructure; no developer tooling |

Differentiation in one sentence: **built agent-first** (MCP-native, reasoning as a first-class field), **one engine for backtest and paper** (comparable results), **zero setup** (a key in seconds instead of broker onboarding).

## 5. Honesty principle (unchanged)

An LLM knows the price history of its training period, so replay results alone prove nothing; only live forward results count. We say so openly in the docs and the UI. (A divergence monitor as a feature remains an idea for later.)

## 6. Markets

- **v1: crypto** (8 majors, Binance live + data.binance.vision history from 2020). The pipeline exists and is tested.
- **v1.1: stocks and forex** as end-of-day data through a provider interface (free sources such as Stooq). The symbol model carries an `asset_class` field from v1, so the extension needs no breaking changes.

## 7. Business model (later, not v1)

Free: 1–2 agents, limited replay history. Pro: several agents, unlimited replay, private cockpits, team features. B2B: agent-ready infrastructure. **v1 is completely free**; the goal is adoption through the Claude Code / Cursor wave.

## 8. Explicitly NOT in the product (v1)

Seasons, leaderboards, scoring/RobustScore, competitions, copy trading, real money, hosted agents, token rewards, mobile. Community features were dropped deliberately (D13); if they are wanted again later, the code is in the git history.
