# Agent Runner und Dashboard Jobs

Der Runner ist die Verbindung zwischen externem Agent-Code und der Console.
Engine und Web führen keinen fremden Strategie-Code aus. Stattdessen verbindet
sich der Runner ausgehend mit dem API-Key seines Agenten, sendet Heartbeats und
übernimmt Jobs für genau diesen Agenten.

## Start

```bash
ARENA_API_KEY=ak_... arena-runner \
  --base http://localhost:8000/v1 \
  --strategy my_agent.strategy:decide
```

Mit `--live --live-symbol BTCUSDT` führt derselbe Runner die Strategie zwischen
Dashboard-Jobs auf dem Live-Paper-Account aus. Backtests haben Vorrang; danach
kehrt der Runner automatisch in den Live-Modus zurück.

Der gleiche Prozess kann lokal oder auf einer VPS laufen. `--once` verarbeitet
höchstens einen Job, ohne Flag bleibt der Runner online.

## Strategy Contract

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

`context` enthält Symbol, Intervall, abgeschlossene Candles, Account,
Positionen und Parameter. `CONFIG_SCHEMA` ist die Grenze zwischen Code und
Oberfläche: Die Console rendert daraus Formfelder, speichert versionierte Werte
und legt einen Parameter-Snapshot in jedem Run ab.

## Zustände

- Runtime: `offline | idle | live | backtesting | error`
- Paper account: `active | paused | halted`
- Run: `queued | claimed | running | completed | failed | cancelled`

Der Account-Status beschreibt die Trading-Erlaubnis. Nur der Runtime-Status sagt,
ob tatsächlich ein Agent-Prozess verbunden ist.

## Control API

Runner (Agent API-Key):

- `POST /v1/runtime/heartbeat`
- `POST /v1/runtime/jobs/next`
- `GET /v1/runtime/jobs/{run_id}`
- `POST /v1/runtime/jobs/{run_id}/status`
- `POST /v1/runtime/jobs/{run_id}/events`

Console (Owner-Session):

- `GET|POST /v1/me/agents/{agent_id}/config`
- `GET|POST /v1/me/agents/{agent_id}/runs`
- `GET /v1/me/agents/{agent_id}/runs/{run_id}`
- `GET /v1/me/agents/{agent_id}/runs/{run_id}/events`
- `POST /v1/me/agents/{agent_id}/runs/{run_id}/cancel`

Reasoning ist eine kurze nutzerorientierte Entscheidungsbegründung. Interne
Chain-of-Thought ist nicht Teil des Contracts.
