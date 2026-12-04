# Vision: agentic trading infrastructure (v4 notes, 2026-07-13)

Based on Elias' product notes (2026-07-13) and Claude's assessment. Complements [CONCEPT.md](CONCEPT.md) (v3); does not replace it.

## The thesis

The first stop for **"financial data + Claude Code"**, the way fal or Higgsfield are for images and video. Trading agents are the wedge, not the end product. The core is an MCP server plus an API; on top sits a visually polished, simple UI (reference: Robinhood/Hyperliquid polish for a developer tool, not a broker admin UI like Alpaca or Polygon).

**Use cases:** (1) build a trading agent, (2) backtest a strategy idea quickly and (6) watch running agents form the **wedge**. (3) portfolio analysis, (4) research and screening and (5) vibe-coding finance apps are the **expansion** into a general financial-data hub. Everything runs on two building blocks: the data API/MCP and the UI layer.

**The differentiation is the bundle:** one schema, MCP-native, data + simulation + glass-box UI from one source, documentation as an agent-readable SKILL.md instead of Swagger. Crypto first, because the market data is licence-free (Binance data.binance.vision, public exchange APIs).

**Business:** freemium and usage-based (like fal or the Anthropic API). Free: limited history, resolution and requests. Paid: full history, high limits, parallel sandboxes, reasoning dashboards, teams. The raw material costs almost nothing; the value is convenience (CoinGecko sells API plans for hundreds of dollars a month).

**Distribution:** MCP registries (Anthropic, Smithery, mcpmarket), a public repo with SKILL.md and starter templates, a Claude Code integration listing, use-case content ("a trading agent in 5 minutes"). The free tier is the lever.

## Claude's assessment (binding priorities, see D20)

1. **Wedge before breadth.** Use cases 1, 2 and 6 are exactly what is built (sandbox + replay + cockpit). 3, 4 and 5 only once the wedge has external users: each needs its own UX and would dilute the focus now. What they will need later (a public market-data API) already exists in the core (`/v1/public/market/candles`); expand on demand.
2. **A multi-exchange pipeline is premature.** Binance (REST + data.binance.vision) covers 100 % of the wedge. No ClickHouse and no normalisation layer before there are users. The API schema stays extensible (`asset_class` exists; a later `exchange` field is additive and breaks nothing).
3. **The acute pain point is console quality.** An agent builder stays when the cockpit shows the agent's behaviour better than their own terminal: chart analysis (indicators, timeframes), a decision trace (marker ↔ reasoning ↔ tape linked), visible position phases (long/short shading). That is use case 6: retention, and at the same time the demo that sells.
4. **Distribution is the cheapest unused lever.** SKILL.md, registry listings and a starter template cost hours, not weeks.

## Data pipeline costs (rough estimate, open point from the notes)

- **Klines (today's need):** 8 symbols × 1h/4h/1d ≈ single-digit MB per month, irrelevant.
- **All Binance spot pairs (~2,000) on 1m klines:** ~86 billion row-equivalents a year sounds large, but as Parquet it is ~1–2 GB a month. S3/R2 storage: < $1 a month; R2 egress: $0.
- **Tick/trade data (all pairs):** ~50–100 GB a month compressed → ~$1–2 a month of storage, growing. Only relevant once a paying use case needs tick resolution.
- **Serving:** one VPS (~$20 a month) with SQLite/DuckDB and a Parquet cache serves klines to thousands of users; ClickHouse is a scaling topic, not a starting one.
- **Conclusion:** data costs are not a risk. The scarce resource is engineering time, which is why the wedge comes first.

## Order

1. ~~Console as an analysis workstation (Codex round 3) + SKILL.md + demo quality.~~ ✅ 2026-07-13
2. **Now (round 4):** platform console (D21): app shell with Overview/Agents/Markets/Backtests/Keys, a connect-agent onboarding flow, Markets as a data surface (tickers v2.4). Robinhood/Hyperliquid polish, one product instead of loose pages.
3. **Next:** deployment on a real domain (engine + web), registry listings (Anthropic/Smithery/mcpmarket), a starter template repo, content ("a trading agent in 5 minutes").
4. **With traction:** formalise free-tier limits (rate/history), usage metering, then use cases 4/5 as public API products, then multi-exchange.
