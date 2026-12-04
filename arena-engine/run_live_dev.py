"""Run the local engine; the app seeds one useful demo agent when the DB is empty."""

import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from arena_engine import auth, db, paper


def seed_demo():
    if db.one("SELECT id FROM agents LIMIT 1"):
        return
    key, kh = auth.new_api_key()
    aid = "ag_demo_cockpit"
    now = db.utcnow()
    db.execute(
        "INSERT INTO agents (id,owner_id,name,model_hint,description,api_key_hash,created_at) VALUES (?,?,?,?,?,?,?)",
        (
            aid,
            None,
            "Signal Glass",
            "demo",
            "A live paper agent demonstrating decisions, fills, and risk notes.",
            kh,
            now,
        ),
    )
    acc = paper.create_account(aid)
    ideas = [
        (
            "buy",
            "BTCUSDT",
            2500,
            "Momentum reclaimed the hourly range; entering small while volatility is contained.",
        ),
        (
            "buy",
            "ETHUSDT",
            1800,
            "ETH strength confirms the broad risk-on move; position remains below portfolio concentration limits.",
        ),
        (
            "sell",
            "BTCUSDT",
            900,
            "Reducing exposure as momentum stalls near resistance; preserving optionality matters more than forcing the trend.",
        ),
    ]
    for side, symbol, notional, reason in ideas:
        paper.place_order(
            db.one("SELECT * FROM accounts WHERE id=?", (acc["id"],)),
            symbol=symbol,
            side=side,
            type_="market",
            qty=None,
            notional=notional,
            limit_price=None,
            reduce_only=False,
            reasoning=reason,
        )
    for kind, symbol, text, confidence in [
        (
            "hypothesis",
            "BTCUSDT",
            "Breakout quality improves if volume remains elevated for two closes.",
            0.67,
        ),
        (
            "risk",
            None,
            "Crypto beta is correlated; treat BTC and ETH exposure as one risk bucket.",
            0.82,
        ),
        (
            "thought",
            "ETHUSDT",
            "Watching relative strength before adding, not predicting the next candle.",
            0.58,
        ),
    ]:
        db.execute(
            "INSERT INTO annotations (id,agent_id,session_id,symbol,kind,text,confidence,t) VALUES (?,?,?,?,?,?,?,?)",
            (db.new_id("an"), aid, None, symbol, kind, text, confidence, db.utcnow()),
        )
    print(f"Demo cockpit: http://localhost:3000/agents/{aid}")


if __name__ == "__main__":
    db.connect()
    seed_demo()
    from arena_engine import demo

    demo.seed_all()
    import uvicorn

    uvicorn.run("arena_engine.app:app", host="127.0.0.1", port=8000)
