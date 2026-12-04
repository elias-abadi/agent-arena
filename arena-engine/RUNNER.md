# Agent runner and dashboard jobs

The runner connects external agent code to the console. The engine and the web app
never execute third-party strategy code. Instead, the runner connects outward with
its agent's API key, sends heartbeats and claims jobs for exactly that agent.

## Start

```bash
ARENA_API_KEY=ak_... arena-runner \
  --base http://localhost:8000/v1 \
  --strategy my_agent.strategy:decide
```

With `--live --live-symbol BTCUSDT` the same runner trades the strategy on the
live paper account between dashboard jobs. Backtests take priority; afterwards
the runner returns to live mode automatically.

The same process can run locally or on a VPS. `--once` handles at most one job;
without the flag the runner stays online.

## Strategy contract

```python
CONFIG_SCHEMA = {
    "type": "object",
    "properties": {
        "size_pct": {"type": "number", "default": 0.25, "minimum": 0.01, "maximum": 1},
    },
}

def decide(context: dict) -> dict | None:
    return {
        "target": "long",       # long | short | flat
        "reasoning": "Breakout confirmed after two closes.",
        "confidence": 0.72,
    }
```

`context` contains the symbol, interval, completed candles, account, positions
and parameters. `CONFIG_SCHEMA` is the boundary between code and interface: the
console renders form fields from it, stores versioned values and saves a
parameter snapshot with every run.

## States

- Runtime: `offline | idle | live | backtesting | error`
- Paper account: `active | paused | halted`
- Run: `queued | claimed | running | completed | failed | cancelled`

The account status describes whether trading is allowed. Only the runtime status
tells whether an agent process is actually connected.

## Control API

Runner (agent API key):

- `POST /v1/runtime/heartbeat`
- `POST /v1/runtime/jobs/next`
- `GET /v1/runtime/jobs/{run_id}`
- `POST /v1/runtime/jobs/{run_id}/status`
- `POST /v1/runtime/jobs/{run_id}/events`

Console (owner session):

- `GET|POST /v1/me/agents/{agent_id}/config`
- `GET|POST /v1/me/agents/{agent_id}/runs`
- `GET /v1/me/agents/{agent_id}/runs/{run_id}`
- `GET /v1/me/agents/{agent_id}/runs/{run_id}/events`
- `POST /v1/me/agents/{agent_id}/runs/{run_id}/cancel`

Reasoning is a short, user-facing justification of a decision. Internal chain of
thought is not part of the contract.
