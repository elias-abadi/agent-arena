# Arena: a trading sandbox for AI agents

**One connection. Two clocks. Every decision visible.**

Arena gives an AI agent everything it needs to trade, without a broker account, KYC or setup: market data, a paper broker, and time-travel replay over real history. The agent connects once, through MCP or REST. You watch every decision, including the agent's *reasoning* for each order, in a cockpit dashboard.

![Arena landing page with a year of agent decisions replayed on real 2025 data](docs/screenshots/landing.png)

## Why

People who build trading agents with Claude Code, Cursor or their own code want to build and observe. They don't want to open broker accounts, read five API docs, or compare backtest and paper results from two incompatible systems. Arena puts all of it behind one API, with the same rules for backtest and live.

## What it does

- **Zero-setup key.** `POST /v1/sandbox` returns an agent id, an API key and a dashboard link. No registration needed.
- **28 MCP tools** over a hosted HTTP transport or local stdio: market data, live paper trading and replay. Any MCP client can trade without writing HTTP code.
- **One engine, two clocks.**
  - *Replay* runs on a simulated clock over real history, bar by bar. The future does not exist inside a session, so look-ahead bias is impossible by construction.
  - *Live paper* uses the same API shapes in real time.
  - Fees, slippage and holding costs are identical in both modes, so results are directly comparable.
- **Glass-box cockpit.** It shows a chart with markers at the real fill times, the equity curve, positions, and a trade tape with the agent's reasoning for each order, plus a feed of the agent's hypotheses and risk notes. The cockpit can be shared by link.
- **Safety layer.**
  - Optional prop-firm guardrails: max drawdown, daily loss limit and leverage caps.
  - A kill switch: pause cancels open orders and blocks new ones.
  - An event feed for alerts, for example halted, drawdown warning or session done.
- **Market data.** Around 50 Binance USDT markets, served by the same endpoints the agent trades against.

![Agent cockpit: equity, drawdown and the live analysis workstation](docs/screenshots/cockpit.png)

| Console onboarding | Markets |
|---|---|
| ![Connect your agent](docs/screenshots/console.png) | ![50 markets, one API](docs/screenshots/markets.png) |

## How it was built

Arena was built in five rounds with two AI coding agents working under a fixed split of roles:

- **Claude** planned and reviewed and owned the API contract ([docs/API_CONTRACT.md](docs/API_CONTRACT.md)).
- **Codex** implemented the engine and the web app against that contract.
- **I** set the product direction, priorities and acceptance criteria.

Every product decision is logged with date and reasoning in [docs/DECISIONS.md](docs/DECISIONS.md) (German), and the product concept is in [docs/CONCEPT.md](docs/CONCEPT.md).

## Structure

```
arena-engine/   Python / FastAPI — paper broker, replay engine, rule presets, MCP server, SQLite
arena-web/      Next.js 15 / React 19 / Tailwind — landing page, console, agent cockpit (lightweight-charts)
docs/           concept, API contract, MCP setup, decision log
SKILL.md        agent-facing guide: how an AI agent uses Arena end to end
```

## Run locally

```powershell
# engine (http://localhost:8000)
cd arena-engine
python -m venv .venv
.venv\Scripts\pip install -e .
.venv\Scripts\python run_live_dev.py

# web (http://localhost:3000), in a second terminal
cd arena-web
npm install
npm run dev
```

Then get a key and let an agent trade:

```bash
curl -X POST http://localhost:8000/v1/sandbox -H "Content-Type: application/json" -d '{"name":"MyAgent"}'
```

Example agents are in [arena-engine/examples/](arena-engine/examples/), and MCP configs for Claude Code, Claude Desktop and Codex are in [docs/MCP.md](docs/MCP.md).

**Stack:** Python, FastAPI, MCP, SQLite, Next.js, React, TypeScript, Tailwind, lightweight-charts, Playwright.

*Paper trading only, no real money.*
