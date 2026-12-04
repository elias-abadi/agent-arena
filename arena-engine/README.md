# Arena Engine

Trading-agent sandbox: market data, a paper broker, historical replay, and a public-by-link decision cockpit.

```bash
pip install -e ".[dev,mcp]"
python run_live_dev.py
pytest
```

The dev launcher creates `arena.db` and seeds `ag_demo_cockpit` when the database is empty. The API is at `http://localhost:8000/v1`; OpenAPI is at `/docs`.

Agent keys authenticate live and replay calls. Dashboard JWTs authenticate `/v1/me`. Rules are optional per account (`none` by default, `prop` for drawdown/daily-loss/leverage guardrails); execution costs always apply.
